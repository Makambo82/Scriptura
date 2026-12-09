// ═══════════════════════════════════════════════════════════
//  /api/tendances, Analyse de tendances TikTok par niche (mode "Tendances")
//
//  Inspiré de Vervox : scanner ~50 vidéos qui cartonnent dans une niche
//  (recherche par mot-clé, pas un compte précis), en tirer un benchmark
//  (vues/likes médians, engagement, momentum), un classement des créateurs,
//  le registre de langage et les patterns de rétention observés. Réservé au
//  plan Pro, 1 analyse par mois (voir api/_lib/acces.js), comme Vervox
//  lui-même limite son propre benchmark.
//
//  Trop lourd pour une seule requête serverless (télécharger + transcrire
//  ~50 vidéos dépasse largement les 60-300s dont dispose une fonction
//  Vercel) : le job avance PAR ÉTAPES, jamais de job en arrière-plan séparé.
//    - POST {action:'lancer', niche, code_acces} : cherche les vidéos
//      candidates (fetch_general_search, TikHub, pagination), les
//      enregistre dans Supabase (pas encore transcrites), renvoie l'id.
//    - POST {action:'avancer', id, code_acces} : traite un LOT borné de
//      vidéos (téléchargement + transcription ElevenLabs), à rappeler en
//      boucle par le navigateur jusqu'à ce que statut='termine'. Le dernier
//      lot déclenche la synthèse finale (chiffres calculés par le code,
//      lecture qualitative par l'IA sur les transcripts réels).
//
//  Confirmé en prod (3 tours de sonde, voir historique git) : l'endpoint
//  TikHub fetch_general_search{keyword,count,cursor} renvoie de vraies
//  vidéos avec id/desc/createTime/author/authorStats/stats/challenges et
//  pagination cursor/has_more.
//
//  ?debug=1&mot=NICHE&code_acces=CODE (GET, admin uniquement) : sonde de
//  diagnostic conservée pour du dépannage futur (endpoints TikHub candidats).
// ═══════════════════════════════════════════════════════════

import { resoudreDroits, verifierQuota, verifierLimiteGenerique, codeAccesRefuse } from './_lib/acces.js';
import { urlsVideo, telechargerMedia, detailTikHub, extraireAuteurUsername, extraireAuteurAvatar } from './_lib/tiktok-media.js';

const TIKHUB_BASE = 'https://api.tikhub.io';
const ELEVEN_STT = 'https://api.elevenlabs.io/v1/speech-to-text';
const VIDEOS_CIBLE = 50;          // nombre de vidéos candidates visées
const VIDEOS_CIBLE_TEST = 5;      // mode test (admin), pour vérifier un correctif sans payer 50 vidéos
// Fraîcheur : élargie de 90 à 180j (retour propriétaire, suite au diagnostic
// de la sonde ?debug=1 sur "cuisine" : sur ~400 vidéos brutes scannées en 20
// pages, 89 étaient rejetées pour péremption (>90j) et 153 étaient des
// doublons de pagination TikHub, ne laissant que 15 vidéos utilisables très
// en dessous de la cible de 50. Le levier doublons coûte des appels TikHub
// supplémentaires (pages), celui-ci est gratuit : il ne change que le filtre
// appliqué aux vidéos déjà récupérées, sans appel réseau en plus.
const FENETRE_JOURS = 180;
const PAGES_MAX_RECHERCHE = 20;   // garde-fou anti-boucle infinie (cf. réserve élargie ci-dessous)
// fetch_general_search (TikHub) ne trie PAS par performance, juste par
// pertinence du mot-clé : un 1er test réel a montré des médianes basses
// (vues/likes) parce qu'on gardait les 50 premières vidéos rencontrées,
// carton ou pas. On cherche donc une réserve plus large (cible × ce
// multiplicateur, ou toutes les pages dispo si la niche en a moins), puis
// on NE GARDE QUE les mieux vues (voir tri dans lancer()) : c'est ce
// tri-là, pas la recherche elle-même, qui fait "ce qui cartonne". Relevé de
// 3 à 5 (retour du propriétaire : les résultats ne semblaient toujours pas
// assez "explosés") : plus la réserve avant tri est large, plus la chance
// d'y trouver les vraies vidéos à forte vue augmente. Ça reste un plafond
// statistique, pas une garantie : la recherche reste triée par pertinence,
// pas par popularité, donc une niche pauvre en gros cartons sur les 90
// derniers jours (FENETRE_JOURS) restera limitée par ce qui existe
// vraiment, quelle que soit la taille de la réserve.
const RESERVE_MULTIPLICATEUR = 5;

// Zone géographique (retour du propriétaire) : TikHub n'expose aucun vrai
// filtre pays/région sur fetch_general_search (rien de tel confirmé lors
// des sondes précédentes sur sort_type, voir historique git). Le seul
// levier honnête disponible est donc le même que pour la niche : l'ajouter
// au MOT-CLÉ de recherche ("cuisine Côte d'Ivoire" plutôt que juste
// "cuisine"), les créateurs mentionnant souvent leur pays/région dans leur
// légende ou leurs hashtags. "Monde entier" (et équivalents) veut dire
// explicitement AUCUN filtre : on ne l'ajoute jamais au mot-clé, exactement
// comme un "&" littéral aurait abîmé la pertinence de la recherche (même
// bug déjà corrigé pour la niche).
// Variantes de niche (retour propriétaire, "refaire le code sur les 50" :
// vu que Tendances ne se relance qu'1 fois/mois en Pro (LIMITES_MOIS), mieux
// vaut payer une 2e recherche TikHub que plafonner artificiellement
// l'échantillon d'une analyse aussi rare). Diagnostic sur 4 niches (voir
// construireReserve ci-dessous) : payer PLUS DE PAGES sur le MÊME mot-clé
// n'aide plus après ~15-24 vidéos (TikHub reboucle, stagnation_doublons),
// mais un DEUXIÈME mot-clé apparenté cherche dans une zone différente de
// leur index. Les couples ne sont jamais inventés : ce sont les moitiés du
// libellé du menu déroulant (index.html, tendancesSelect) que la valeur
// envoyée au serveur laissait tomber ("Finance & Argent" n'envoyait que
// "finance", jamais "argent"). Absent pour une niche tapée librement
// (aucun synonyme à deviner) : recherche sur le seul mot tapé, comme avant.
const SYNONYMES_NICHE = {
  'art': 'créativité', 'beauté': 'mode', 'business': 'entrepreneuriat',
  'célébrités': 'people', 'société': 'culture', 'cuisine': 'food',
  'faits divers': 'crime', 'finance': 'argent', 'actualité': 'géopolitique',
  'immobilier': 'investissement', 'motivation': 'mindset', 'paranormal': 'mystères',
  'parentalité': 'famille', 'relation amoureuse': 'amour', 'religion': 'foi',
  'bien-être': 'santé', 'spiritualité': 'philosophie', 'fitness': 'sport',
  'technologie': 'ia', 'voyage': 'découverte'
};
function variantesNiche(niche) {
  const n = String(niche || '').trim();
  const synonyme = SYNONYMES_NICHE[n.toLowerCase()];
  return synonyme ? [n, synonyme] : [n];
}

const ZONE_MONDIALE_RE = /^(monde entier|monde|global|mondial|worldwide|international)$/i;
function motRechercheAvecZone(niche, zone) {
  const n = String(niche || '').trim();
  const z = String(zone || '').trim();
  if (!z || ZONE_MONDIALE_RE.test(z)) return n;
  return n + ' ' + z;
}
const LOT_PAR_AVANCEE = 3;        // vidéos traitées par appel "avancer", en parallèle
const MODEL_SYNTHESE = 'claude-haiku-4-5-20251001';
const MAX_TRANSCRIPT = 2000;      // par vidéo, la synthèse porte sur l'ensemble de l'échantillon

// LOT 4A, audit ID 1 (Gate Phase 2) : action=avancer ne vérifiait ni la
// propriété du job, ni aucun rate-limit, ni aucune protection contre deux
// requêtes concurrentes traitant le même lot en double (voir avancer() plus
// bas pour le détail). Plafond généreux, réutilise le filet générique déjà
// en place pour A13 (verifierLimiteGenerique, api/_lib/acces.js), jamais un
// 2e système de crédits : le flux légitime (js/tendances.js, aucun délai
// entre deux appels) a besoin d'au plus ceil(VIDEOS_CIBLE/LOT_PAR_AVANCEE)
// = ceil(50/3) = 17 appels par job, ce plafond reste très largement au-dessus.
const PLAFOND_AVANCEE_JOUR = 60;
// Durée max d'un verrou avant expiration automatique (voir
// supabaseAcquerirVerrou).
//
// BUG RÉEL corrigé ici (retour terrain, 27/09 : une analyse restait figée
// à "0/22" pendant exactement 3 minutes, sans aucune erreur affichée) : le
// PIRE cas réel d'une vidéo, dans transcrireVideo(), n'est pas "un seul
// essai borné à 45s" comme le disait ce commentaire avant correction, mais
// jusqu'à 3 URLs candidates tentées À LA SUITE, chacune avec detailTikHub
// (12s) + telechargerMedia (15s) + transcrireEleven (45s) = jusqu'à
// 12 + 3×(15+45) = 192s pour UNE SEULE vidéo (les 3 vidéos du lot tournent
// en parallèle, le lot entier hérite donc de ce même pire cas). Avec
// maxDuration=90s (api/tendances.js, vercel.json) sur cette fonction,
// Vercel TUAIT la requête bien avant que ce pire cas ait une chance de se
// terminer normalement - un kill brutal du processus n'exécute JAMAIS le
// `finally` qui libère le verrou plus bas, qui restait donc bloqué
// jusqu'à SA PROPRE expiration (ces 3 minutes observées). Pendant ce
// temps, le navigateur (js/tendances.js) rappelait avancer en boucle,
// recevait "dejaEnCours" à chaque fois (verrou toujours tenu), donc AUCUNE
// erreur ne remontait jamais à l'écran - juste une barre de progression
// figée.
//
// Corrigé à la racine : maxDuration relevé à 300s (largement au-dessus des
// 192s), pour que la fonction ait enfin le temps de vraiment se terminer
// et libérer le verrou elle-même dans l'immense majorité des cas. Ce
// verrou-ci reste un DERNIER FILET pour un vrai crash imprévu (jamais le
// chemin normal), remonté à 6 minutes pour rester toujours au-dessus de
// maxDuration, jamais en-dessous.
const TIMEOUT_VERROU_MS = 6 * 60 * 1000;

// ── Supabase (service_role, jamais exposé au client) ──
function supabaseConfig() {
  // Slash final retiré (voir api/data.js, même correctif).
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}
function supabaseHeaders(key) {
  return { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
}
async function supabaseInsert(cfg, table, ligne) {
  const r = await fetch(cfg.url + '/rest/v1/' + table, {
    method: 'POST',
    headers: { ...supabaseHeaders(cfg.key), Prefer: 'return=representation' },
    body: JSON.stringify(ligne)
  });
  if (!r.ok) return { ok: false, detail: await r.text().catch(() => '') };
  const data = await r.json().catch(() => null);
  return { ok: true, id: data && data[0] && data[0].id };
}
async function supabaseGetById(cfg, table, id) {
  const r = await fetch(cfg.url + '/rest/v1/' + table + '?id=eq.' + encodeURIComponent(id) + '&select=*', { headers: supabaseHeaders(cfg.key) });
  if (!r.ok) return null;
  const data = await r.json().catch(() => null);
  return (data && data[0]) || null;
}
async function supabaseUpdate(cfg, table, id, patch) {
  const r = await fetch(cfg.url + '/rest/v1/' + table + '?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH', headers: { ...supabaseHeaders(cfg.key), Prefer: 'return=minimal' }, body: JSON.stringify(patch)
  });
  return { ok: r.ok };
}

// Verrou optimiste (retour audit) : deux appels concurrents (ex. deux
// onglets) sur le même job traiteraient deux fois le même lot, la dernière
// écriture écraserait silencieusement les transcriptions de l'autre. Le
// PATCH n'a désormais d'effet QUE si `colonneCondition` vaut encore
// `valeurAttendue` (relue par cette même requête juste avant), sinon 0 ligne
// n'est modifiée et `appliquee` revient à false pour que l'appelant le sache.
async function supabaseUpdateSiInchange(cfg, table, id, colonneCondition, valeurAttendue, patch) {
  const url = cfg.url + '/rest/v1/' + table
    + '?id=eq.' + encodeURIComponent(id)
    + '&' + colonneCondition + '=eq.' + encodeURIComponent(valeurAttendue);
  const r = await fetch(url, {
    method: 'PATCH', headers: { ...supabaseHeaders(cfg.key), Prefer: 'return=representation' }, body: JSON.stringify(patch)
  });
  if (!r.ok) return { ok: false, appliquee: false };
  const rows = await r.json().catch(() => []);
  return { ok: true, appliquee: Array.isArray(rows) && rows.length > 0 };
}

// LOT 4A, audit ID 1 : verrou ATOMIQUE côté Postgres (voir
// supabase/tendances_niche_verrou.sql), acquis AVANT tout appel payant
// (TikHub/ElevenLabs) - contrairement à supabaseUpdateSiInchange ci-dessus,
// qui ne protège que l'écriture FINALE, après que le travail a déjà été
// fait. Le PATCH ne s'applique QUE si `verrou_expire_le` est encore NULL ou
// déjà expiré (filtre PostgREST `or=`) : Postgres sérialise ces écritures
// concurrentes lui-même (MVCC), une seule requête peut donc voir son PATCH
// matcher la ligne. `Prefer: return=representation` ne renvoie une ligne que
// si le filtre a matché, ce qui permet de distinguer verrou acquis / déjà
// pris par quelqu'un d'autre, sans lecture séparée.
async function supabaseAcquerirVerrou(cfg, table, id, dureeMs) {
  const maintenantIso = new Date().toISOString();
  const expirationIso = new Date(Date.now() + dureeMs).toISOString();
  const url = cfg.url + '/rest/v1/' + table
    + '?id=eq.' + encodeURIComponent(id)
    + '&or=(verrou_expire_le.is.null,verrou_expire_le.lt.' + encodeURIComponent(maintenantIso) + ')';
  const r = await fetch(url, {
    method: 'PATCH', headers: { ...supabaseHeaders(cfg.key), Prefer: 'return=representation' },
    body: JSON.stringify({ verrou_expire_le: expirationIso })
  });
  if (!r.ok) return false;
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows.length > 0;
}

// ── Recherche TikHub (fetch_general_search, confirmé en prod) ──
// Un appel, sans réessai : renvoie { items, cursor, hasMore } ou, en cas
// d'échec, { echec: true, statut, detail } (statut HTTP, ou 'reseau').
async function rechercherVideosUneFois(mot, cursor, tikhubKey) {
  const url = TIKHUB_BASE + '/api/v1/tiktok/web/fetch_general_search?' +
    new URLSearchParams({ keyword: mot, count: 20, cursor: String(cursor || 0) }).toString();
  const ctrl = new AbortController();
  const minuteur = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + tikhubKey }, signal: ctrl.signal });
    if (!r.ok) {
      // Les mots de TikHub eux-mêmes (« Request failed », « solde
      // insuffisant »...) : sans eux, un 400 ne dit pas ce qu'il faut corriger.
      let detail = '';
      try { detail = (await r.text()).replace(/\s+/g, ' ').slice(0, 300); } catch (e2) { /* corps illisible */ }
      return { echec: true, statut: r.status, detail };
    }
    const data = await r.json();
    const inner = data && data.data;
    const arr = inner && Array.isArray(inner.data) ? inner.data : [];
    const items = arr.map(x => x && x.item).filter(Boolean);
    return { items, cursor: inner ? inner.cursor : cursor, hasMore: !!(inner && inner.has_more) };
  } catch (e) {
    return { echec: true, statut: 'reseau', detail: (e && e.name) || '' };
  }
  finally { clearTimeout(minuteur); }
}

// Pause entre deux essais (réglable : les tests la mettent à 0).
const PAUSE_REESSAI_RECHERCHE_MS = process.env.TENDANCES_PAUSE_REESSAI_MS != null ? Number(process.env.TENDANCES_PAUSE_REESSAI_MS) : 1500;
// Échecs qui peuvent passer au second essai : l'API de TikHub, qui relaie
// TikTok, répond parfois « Request failed. Please retry » (HTTP 400, non
// facturé, retour du 9 décembre) comme 429/5xx/réseau. Pas 401/402/403 : clé
// ou crédit, un second essai n'y change rien.
const STATUTS_A_REESSAYER = new Set([400, 408, 425, 429, 500, 502, 503, 504, 'reseau']);

async function rechercherVideos(mot, cursor, tikhubKey, diag) {
  let rep = await rechercherVideosUneFois(mot, cursor, tikhubKey);
  for (let essai = 1; rep.echec && STATUTS_A_REESSAYER.has(rep.statut) && essai <= 2; essai++) {
    await new Promise(resolve => setTimeout(resolve, PAUSE_REESSAI_RECHERCHE_MS * essai));
    rep = await rechercherVideosUneFois(mot, cursor, tikhubKey);
  }
  if (!rep.echec) return rep;
  // Le statut HTTP disait pourquoi (clé refusée, crédit épuisé, requête
  // rejetée...) et on le jetait : le créateur lisait « pas assez de vidéos
  // pour cette niche » alors que la recherche n'avait jamais eu lieu (voir
  // lancer, raison recherche_indisponible).
  if (diag) { diag.echecsRecherche++; diag.dernierStatutRecherche = rep.statut; diag.dernierDetailRecherche = rep.detail; }
  console.warn('[tendances] recherche TikHub refusée, ' + rep.statut + ' pour « ' + mot + ' » : ' + rep.detail);
  return null;
}

// Ne garde QUE les champs utiles (la réponse brute de TikHub est massive :
// bitrateInfo, zoomCover, MVMAF… inutiles une fois l'URL de téléchargement
// extraite), pour garder la ligne Supabase légère.
function allegerItem(item) {
  const stats = item.stats || {};
  const author = item.author || {};
  const authorStats = item.authorStats || {};
  return {
    id: item.id,
    desc: String(item.desc || '').slice(0, 500),
    createTime: typeof item.createTime === 'number' ? item.createTime : null,
    auteur: {
      id: author.id || null,
      uniqueId: author.uniqueId || null,
      nickname: author.nickname || null,
      followerCount: typeof authorStats.followerCount === 'number' ? authorStats.followerCount : null,
      avatarUrl: extraireAuteurAvatar(author)
    },
    stats: {
      vues: Number(stats.playCount) || 0,
      likes: Number(stats.diggCount) || 0,
      commentaires: Number(stats.commentCount) || 0,
      partages: Number(stats.shareCount) || 0
    },
    hashtags: Array.isArray(item.challenges) ? item.challenges.slice(0, 8).map(c => c && c.title).filter(Boolean) : [],
    // Réutilise le scanner générique déjà éprouvé par l'analyse vidéo unitaire
    // (api/tiktok-video.js) : les champs playAddr/downloadAddr de TikHub sont
    // identiques ici, aucune logique d'extraction à réécrire.
    urlsCandidates: urlsVideo(item).slice(0, 3),
    transcript: null,
    transcriptEchec: false
  };
}

// ── Transcription (même mécanisme qu'api/tiktok-video.js, dupliqué ici pour
// ne pas toucher à un endpoint déjà en production et testé) ──
async function transcrireEleven(buf, contentType, key) {
  const form = new FormData();
  const type = /audio|video/.test(contentType) ? contentType : 'video/mp4';
  form.append('file', new Blob([buf], { type }), 'video.mp4');
  form.append('model_id', 'scribe_v1');
  const ctrl = new AbortController();
  const minuteur = setTimeout(() => ctrl.abort(), 45000);
  try {
    const r = await fetch(ELEVEN_STT, { method: 'POST', headers: { 'xi-api-key': key }, body: form, signal: ctrl.signal });
    const txt = await r.text();
    let data = null; try { data = JSON.parse(txt); } catch (e) {}
    if (!r.ok) return { ok: false, reason: 'stt http ' + r.status + (data && data.detail ? ' : ' + JSON.stringify(data.detail).slice(0, 120) : '') };
    return { ok: true, text: (data && data.text) || '' };
  } catch (e) { return { ok: false, reason: 'stt ' + (e.name === 'AbortError' ? 'timeout' : e.message) }; }
  finally { clearTimeout(minuteur); }
}

// 2 tours de test réel en prod : diagnostic confirmé, quasi tous les échecs
// sont "http 403" (voir echecDetail, historique git). Les URLs playAddr/
// downloadAddr capturées à `lancer` sont des liens signés à durée de vie
// courte, périmés le temps que `avancer` les atteigne. api/tiktok-video.js
// (mode vidéo unique, en prod, fiable) ne les utilise jamais tels quels :
// il résout une URL FRAÎCHE juste avant de télécharger via fetch_post_detail
// (voir resoudreVideoTikTok, _lib/tiktok-media.js). Même principe ici :
// on retente une résolution fraîche par TikHub avant le téléchargement, et
// on ne retombe sur les URLs de la recherche (potentiellement périmées) que
// si cette résolution fraîche échoue (panne TikHub, id introuvable...).
async function transcrireVideo(v, tikhubKey, elevenKey) {
  const raisons = [];
  let urls = v.urlsCandidates || [];
  if (tikhubKey) {
    const detail = await detailTikHub(v.id, tikhubKey);
    const fraiches = detail ? urlsVideo(detail).slice(0, 3) : [];
    if (fraiches.length) urls = fraiches;
    // L'item de RECHERCHE (fetch_general_search) ne porte pas toujours le
    // uniqueId de l'auteur, surtout pour les niches aux correspondances plus
    // rares (retour du propriétaire : aucun lien "voir cette vidéo" sur des
    // niches comme "finance" ou "géopolitique") : sans lui, impossible de
    // construire le lien TikTok vers la vidéo (voir meilleureVideo,
    // synthetiser()). Le détail complet du post, déjà appelé ci-dessus pour
    // l'URL fraîche, le contient presque toujours, sans appel TikHub
    // supplémentaire.
    if (detail && (!v.auteur || !v.auteur.uniqueId)) {
      const uniqueId = extraireAuteurUsername(detail);
      if (uniqueId) v.auteur = { ...(v.auteur || {}), uniqueId };
    }
    // Même repli pour la photo de profil (retour du propriétaire : une
    // vraie photo plutôt qu'une initiale) : l'item de recherche ne la porte
    // pas toujours non plus.
    if (detail && (!v.auteur || !v.auteur.avatarUrl)) {
      const avatarUrl = extraireAuteurAvatar(detail);
      if (avatarUrl) v.auteur = { ...(v.auteur || {}), avatarUrl };
    }
  }
  for (const u of urls) {
    const media = await telechargerMedia(u);
    if (!media.ok) { raisons.push(media.reason || 'échec inconnu'); continue; }
    const stt = await transcrireEleven(media.buf, media.contentType, elevenKey);
    if (stt.ok && stt.text && stt.text.trim().length > 10) {
      v.transcript = stt.text.trim().slice(0, MAX_TRANSCRIPT);
      return;
    }
    raisons.push(stt.reason || (stt.ok ? 'transcript vide/trop court' : 'échec stt inconnu'));
  }
  v.transcriptEchec = true;
  v.echecDetail = raisons;
}

// ── Appel Claude direct (même mécanisme qu'api/generate.js), hors quota :
// le quota "tendances" a déjà été consommé au lancement (action=lancer),
// cette synthèse finale n'en consomme pas un 2e. ──
async function appelClaudeDirect(prompt, maxTokens) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: MODEL_SYNTHESE, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] })
  });
  const data = await r.json();
  const text = data && data.content && data.content[0] && data.content[0].text;
  if (!text) throw new Error('Réponse IA vide ou invalide');
  return text;
}

function mediane(arrTrie) {
  if (!arrTrie.length) return null;
  const n = arrTrie.length;
  return n % 2 ? arrTrie[(n - 1) / 2] : Math.round((arrTrie[n / 2 - 1] + arrTrie[n / 2]) / 2);
}

// Chiffres calculés PAR LE CODE (déterministe, jamais recalculés par l'IA,
// même principe que le reste de Scriptura) + synthèse qualitative de l'IA
// sur les transcripts réellement récupérés (registre, patterns de rétention).
async function synthetiser(niche, videos, zone) {
  const avecStats = videos.filter(v => v.stats && v.stats.vues > 0);
  const vuesTrie = avecStats.map(v => v.stats.vues).sort((a, b) => a - b);
  const likesTrie = avecStats.map(v => v.stats.likes).sort((a, b) => a - b);
  const vuesMedianes = mediane(vuesTrie);
  const likesMedianes = mediane(likesTrie);
  const engagementMoyen = avecStats.length
    ? Math.round((avecStats.reduce((s, v) => s + ((v.stats.likes + v.stats.commentaires + v.stats.partages) / v.stats.vues), 0) / avecStats.length) * 1000) / 10
    : null;

  // Momentum : vues moyennes des vidéos récentes (0-30j) vs plus anciennes
  // (30-180j, voir FENETRE_JOURS) de l'échantillon, un signe de tendance qui
  // MONTE ou qui S'ESSOUFFLE.
  const maintenant = Math.floor(Date.now() / 1000);
  const recentes = avecStats.filter(v => v.createTime && (maintenant - v.createTime) <= 30 * 86400);
  const anciennes = avecStats.filter(v => v.createTime && (maintenant - v.createTime) > 30 * 86400);
  const moyenne = arr => arr.length ? arr.reduce((s, v) => s + v.stats.vues, 0) / arr.length : null;
  const moyRecent = moyenne(recentes), moyAncien = moyenne(anciennes);
  const momentum = (moyRecent != null && moyAncien) ? Math.round((moyRecent / moyAncien) * 100) / 100 : null;

  // Classement des créateurs par vues cumulées SUR CET ÉCHANTILLON (pas leur
  // compte entier, honnête sur ce qui est réellement mesuré ici). Chaque
  // créateur porte aussi sa photo de profil (avatarUrl) et sa MEILLEURE
  // vidéo de l'échantillon (id/desc/lien/stats détaillées) : retour du
  // propriétaire, le rapport donnait le nom d'un créateur sans jamais dire
  // QUELLE vidéo regarder. On parcourt les vidéos déjà classées par
  // performance (classerParPerformance, vues ET engagement) : la première
  // vidéo rencontrée pour un créateur est donc sa plus performante, pas
  // juste la première de la liste brute.
  //
  // Le lien doit TOUJOURS exister, même sans uniqueId (constaté en prod sur
  // des niches comme "finance"/"actualité" : ni l'item de recherche ni le
  // détail du post ne le fournissent pour une partie des auteurs, malgré la
  // résolution déjà tentée dans transcrireVideo). TikTok route une page
  // /@handle/video/{id} sur l'ID de la vidéo, pas sur le handle (confirmé
  // par les nombreux outils tiers qui génèrent ce type de lien à partir du
  // seul ID) : un handle générique en repli donne donc quand même un lien
  // fonctionnel, jamais un lien mort faute de handle exact.
  const parAuteur = new Map();
  let videosAvecHandle = 0, videosSansHandle = 0;
  classerParPerformance(avecStats).forEach(v => {
    const a = v.auteur || {};
    const cle = a.uniqueId || a.id;
    if (!cle) return;
    if (a.uniqueId) videosAvecHandle++; else videosSansHandle++;
    if (!parAuteur.has(cle)) {
      parAuteur.set(cle, {
        uniqueId: a.uniqueId, nickname: a.nickname, followerCount: a.followerCount, avatarUrl: a.avatarUrl || null,
        vuesCumulees: 0, nbVideos: 0,
        meilleureVideo: {
          id: v.id,
          desc: v.desc || '',
          vues: v.stats.vues,
          likes: v.stats.likes,
          commentaires: v.stats.commentaires,
          partages: v.stats.partages,
          lien: `https://www.tiktok.com/@${a.uniqueId || 'video'}/video/${v.id}`
        }
      });
    }
    const e = parAuteur.get(cle);
    e.vuesCumulees += v.stats.vues; e.nbVideos++;
  });
  const topCreateurs = Array.from(parAuteur.values()).sort((a, b) => b.vuesCumulees - a.vuesCumulees).slice(0, 10);

  // Diagnostic temporaire (voir transcrireVideo) : pourquoi chaque échec de
  // téléchargement/transcription, à retirer une fois le taux de réussite
  // fiabilisé sur des tests réels.
  const echecs = videos.filter(v => v.transcriptEchec);
  const echecsDetail = echecs.slice(0, 20).map(v => ({ id: v.id, raisons: v.echecDetail || [] }));

  const stats = {
    echantillon: videos.length,
    transcrites: videos.filter(v => v.transcript).length,
    echecsTranscription: echecs.length,
    echecsDetail,
    // Diagnostic (voir commentaire sur meilleureVideo.lien ci-dessus) :
    // combien de vidéos de l'échantillon avaient un vrai handle vs un lien
    // de repli, pour savoir si ce cas reste marginal ou s'il faut aller
    // plus loin (ex. un 2e appel TikHub dédié à la résolution du handle).
    videosAvecHandle, videosSansHandle,
    vuesMedianes, likesMedianes, engagementMoyen, momentum, topCreateurs
  };

  const avecTranscript = videos.filter(v => v.transcript).slice(0, 40);
  let qualitatif = {};
  if (avecTranscript.length >= 3) {
    const corpus = avecTranscript
      .map((v, i) => `- Vidéo ${i + 1} (${v.stats.vues} vues${v.hashtags.length ? ', ' + v.hashtags.join(' ') : ''}) : « ${v.desc} » — transcript : ${v.transcript}`)
      .join('\n\n');
    const zoneTexte = zone && !ZONE_MONDIALE_RE.test(String(zone).trim()) ? String(zone).trim() : null;
    const prompt = `Tu es Scriptura, consultant TikTok pour créateurs francophones. Voici un échantillon de ${avecTranscript.length} vidéos qui cartonnent en ce moment dans la niche "${niche}" (mot-clé de recherche)${zoneTexte ? `, ciblée sur la zone géographique "${zoneTexte}"` : ''}, avec leur transcript réel.

${corpus.slice(0, 40000)}

FAITS DÉJÀ CALCULÉS PAR LE CODE (ne les recalcule jamais, base ta lecture dessus, ne les contredis pas) :
- Vues médianes de l'échantillon : ${vuesMedianes}
- Engagement moyen : ${engagementMoyen != null ? engagementMoyen + '%' : 'non mesurable'}
- Momentum (vues moyennes récentes 0-30j vs 30-180j) : ${momentum != null ? momentum + '×' : 'non mesurable, pas assez d\'historique dans l\'échantillon'}

TON TRAVAIL : à partir des TRANSCRIPTS ci-dessus UNIQUEMENT (jamais des chiffres, déjà connus, n'invente rien d'autre), identifie :
1. Le REGISTRE de langage dominant (ton, vocabulaire typique, expressions récurrentes de cette niche).
2. La DURÉE optimale observée (estimation à partir du contenu et du rythme, pas une donnée exacte).
3. Les PATTERNS DE RÉTENTION concrets qui reviennent d'une vidéo à l'autre (techniques de hook, structure, rythme, appels à l'action). 5 à 8 patterns précis, jamais génériques.

Réponds UNIQUEMENT avec un objet JSON valide, sans texte ni balises Markdown autour :
{"registre": "<description du ton/vocabulaire, 2-3 phrases>", "duree_optimale": "<estimation, ex. '45-90s'>", "patterns_retention": ["<pattern 1>", "<pattern 2>"]}`;

    try {
      const raw = await appelClaudeDirect(prompt, 2000);
      const nettoye = raw.replace(/^```json\s*|\s*```$/g, '').trim();
      qualitatif = JSON.parse(nettoye);
    } catch (e) {
      // Dégradation propre côté utilisateur (le rapport reste "termine" avec
      // les chiffres déterministes, la section registre/durée/patterns
      // disparaît simplement, voir js/tendances.js), mais cette panne était
      // jusqu'ici invisible, ni logs ni trace : au moins un log serveur pour
      // la repérer si elle devient fréquente (clé Anthropic, format de
      // réponse...).
      console.error('[tendances] synthèse qualitative dégradée', niche, e && e.message);
      qualitatif = {};
    }
  }

  return { niche, zone: zone ? String(zone).trim() : null, ...stats, ...qualitatif };
}

// Classe les vidéos par PERFORMANCE (vues ET engagement, jamais les vues
// seules) : un gros compte peut cumuler des vues sans que le contenu soit
// vraiment bon (juste sa base d'abonnés), alors qu'une vidéo à l'audience
// plus modeste mais au taux d'engagement élevé est souvent le signal le
// plus honnête de "ça cartonne vraiment" — exactement ce que ce mode
// promet de repérer (voir en-tête de fichier). Combine les deux par RANG
// (pas une formule à poids arbitraires) : chaque vidéo est classée une
// fois par vues, une fois par engagement, la somme des deux rangs
// départage (plus bas = mieux classée sur les deux plans à la fois), ce
// qui évite qu'une métrique à l'échelle bien plus grande (vues, en
// centaines de milliers) n'écrase l'autre (engagement, une fraction < 1)
// dans un simple score pondéré.
function classerParPerformance(videos) {
  const avecTaux = videos.map(v => {
    const s = v.stats || {};
    const vues = s.vues || 0;
    const engagement = vues > 0 ? ((s.likes || 0) + (s.commentaires || 0) + (s.partages || 0)) / vues : 0;
    return { v, vues, engagement };
  });
  // Départage explicite par l'AUTRE métrique en cas d'égalité (ex. données
  // d'engagement manquantes/nulles pour un lot de vidéos) : sans ce
  // départage, un simple tri stable retombe sur l'ordre d'arrivée, qui peut
  // par coïncidence s'opposer au rang vues et neutraliser tout le calcul
  // (rangCombine identique pour toutes les vidéos). Avec le départage, une
  // égalité d'engagement retombe proprement sur le classement par vues,
  // jamais sur un artefact d'ordre d'arrivée.
  const parVues = [...avecTaux].sort((a, b) => b.vues - a.vues || b.engagement - a.engagement);
  const parEngagement = [...avecTaux].sort((a, b) => b.engagement - a.engagement || b.vues - a.vues);
  const rangVues = new Map(parVues.map((x, i) => [x.v.id, i]));
  const rangEngagement = new Map(parEngagement.map((x, i) => [x.v.id, i]));
  return avecTaux
    .map(x => ({ v: x.v, rangCombine: rangVues.get(x.v.id) + rangEngagement.get(x.v.id) }))
    .sort((a, b) => a.rangCombine - b.rangCombine)
    .map(x => x.v);
}

// Construit la réserve de candidats (pagination TikHub + dédoublonnage +
// filtre de fraîcheur), AVANT tri par performance. Extrait de lancer() pour
// être réutilisable par la sonde de diagnostic (voir action GET ?debug=1
// ci-dessous) : retour du propriétaire, "on avait parlé de 50 vidéos,
// pourquoi ça plafonne à 15 ?" — sans ce diagnostic détaillé (pages
// parcourues, raison d'arrêt, doublons, vidéos trop anciennes écartées), la
// seule façon de répondre aurait été de deviner, ou de refaire tourner une
// analyse complète payante juste pour observer les chiffres internes.
//
// Arrêt anticipé sur stagnation (retour propriétaire, suite à ce même
// diagnostic sur "cuisine" après l'élargissement de FENETRE_JOURS à 180j :
// 231 doublons sur ~258 vidéos brutes scannées en 20 pages, soit 89% -
// TikHub reboucle sur les mêmes vidéos bien avant la 20e page pour une
// niche générique) : si PAGES_STAGNATION_MAX pages d'affilée n'apportent
// STRICTEMENT AUCUNE vidéo nouvelle à la réserve (que ce soit doublon ou
// trop ancienne, peu importe la raison), la suite ne fera que payer
// d'autres appels TikHub pour le même résultat déjà observé. Ne réduit
// jamais l'échantillon final obtenu (les pages arrêtées n'apportaient rien
// de toute façon), économise seulement des appels facturés inutiles.
const PAGES_STAGNATION_MAX = 3;

// Pagine UN mot-clé (une variante), mute directement `reserve`/compteurs
// PARTAGÉS entre variantes (voir construireReserve) : un doublon détecté
// entre deux mots-clés différents (ex. une vidéo qui ressort à la fois sur
// "finance" et "argent") compte bien comme doublon, jamais deux fois dans
// l'échantillon final.
async function paginerVariante(motRecherche, reserve, seuilDate, reserveCible, compteurs, tikhubKey) {
  let cursor = 0, page = 0, hasMore = true, pagesSansNouveaute = 0, raisonArret = null;
  while (reserve.size < reserveCible && hasMore && page < PAGES_MAX_RECHERCHE) {
    const tailleAvant = reserve.size;
    const lot = await rechercherVideos(motRecherche, cursor, tikhubKey, compteurs);
    page++;
    if (!lot) { raisonArret = 'recherche_tikhub_echouee'; break; }
    for (const item of lot.items) {
      if (!item || !item.id) continue;
      if (reserve.has(item.id)) { compteurs.doublons++; continue; }
      if (item.createTime && item.createTime < seuilDate) { compteurs.tropAnciennes++; continue; }
      reserve.set(item.id, allegerItem(item));
    }
    hasMore = lot.hasMore;
    cursor = lot.cursor;
    if (cursor == null) { raisonArret = 'cursor_absent'; break; }
    if (reserve.size === tailleAvant) {
      pagesSansNouveaute++;
      if (pagesSansNouveaute >= PAGES_STAGNATION_MAX) { raisonArret = 'stagnation_doublons'; break; }
    } else {
      pagesSansNouveaute = 0;
    }
  }
  if (!raisonArret) {
    raisonArret = reserve.size >= reserveCible ? 'reserve_cible_atteinte'
      : !hasMore ? 'plus_de_resultats_tikhub'
      : 'plafond_pages_atteint';
  }
  return { pages: page, raisonArret };
}

// Cherche sur PLUSIEURS mots-clés apparentés (voir variantesNiche) l'un
// après l'autre, dans la MÊME réserve partagée (dédoublonnage cross-mots-
// clés inclus) : passe au mot-clé suivant seulement si le précédent n'a pas
// suffi à atteindre la cible. S'arrête immédiatement dès que la cible est
// atteinte, jamais de recherche superflue sur un 2e mot-clé si le 1er a
// déjà rempli la réserve.
async function construireReserve(niche, zone, cible, tikhubKey) {
  const seuilDate = Math.floor(Date.now() / 1000) - FENETRE_JOURS * 86400;
  const reserveCible = cible * RESERVE_MULTIPLICATEUR;
  const reserve = new Map(); // id -> item allégé, PAS encore filtré par performance
  const compteurs = { doublons: 0, tropAnciennes: 0, echecsRecherche: 0, dernierStatutRecherche: null, dernierDetailRecherche: '' };
  const variantes = [];
  let pagesParcourues = 0, raisonArret = null;

  for (const mot of variantesNiche(niche)) {
    if (reserve.size >= reserveCible) break;
    const motRecherche = motRechercheAvecZone(mot, zone);
    const resultat = await paginerVariante(motRecherche, reserve, seuilDate, reserveCible, compteurs, tikhubKey);
    pagesParcourues += resultat.pages;
    raisonArret = resultat.raisonArret;
    variantes.push({ mot: motRecherche, pages: resultat.pages, raisonArret: resultat.raisonArret });
  }

  return {
    reserve, reserveCible, pagesParcourues, raisonArret,
    doublons: compteurs.doublons, tropAnciennes: compteurs.tropAnciennes, variantes,
    echecsRecherche: compteurs.echecsRecherche, dernierStatutRecherche: compteurs.dernierStatutRecherche,
    dernierDetailRecherche: compteurs.dernierDetailRecherche
  };
}

// ── action=lancer : cherche les vidéos candidates, crée le job ──
async function lancer(req, res, tikhubKey) {
  const { niche, code_acces, test, zone } = req.body || {};
  if (!niche || typeof niche !== 'string' || !niche.trim()) {
    return res.status(400).json({ error: { message: 'Niche manquante' } });
  }
  // Retour audit : niche/zone en texte libre étaient concaténées telles
  // quelles dans le prompt Claude et la requête TikHub, sans aucun plafond.
  if (niche.trim().length > 80) {
    return res.status(400).json({ error: { message: 'Niche trop longue (80 caractères maximum).' } });
  }
  if (zone != null && typeof zone === 'string' && zone.trim().length > 80) {
    return res.status(400).json({ error: { message: 'Zone géographique trop longue (80 caractères maximum).' } });
  }
  const droits = await resoudreDroits(code_acces);
  if (!droits.ok) return res.status(403).json({ error: { message: 'Accès refusé : ' + droits.raison, code: codeAccesRefuse(droits) } });

  // Mode test (admin uniquement) : échantillon réduit à VIDEOS_CIBLE_TEST au
  // lieu de VIDEOS_CIBLE, pour vérifier un correctif sans payer TikHub/
  // ElevenLabs sur 50 vidéos à chaque itération (voir debug-tendances.html).
  const cible = (test === true && droits.isAdmin) ? VIDEOS_CIBLE_TEST : VIDEOS_CIBLE;

  // Accès réservé Pro (jamais de jeton pour Tendances, voir LIMITES_MOIS) :
  // vérifié ICI SANS consommer le quota, pour ne jamais lancer la recherche
  // TikHub coûteuse pour un compte qui n'y a de toute façon pas accès. Le
  // quota réel n'est consommé que plus bas, une fois confirmé qu'assez de
  // vidéos ont été trouvées (bug corrigé, retour terrain : avant ce
  // correctif, un Pro qui tapait une niche trop pointue perdait son unique
  // analyse du mois pour un résultat vide, le quota était décompté AVANT le
  // travail réel, sans aucun moyen de le récupérer).
  if (!droits.isAdmin && !droits.illimite && droits.plan !== 'pro') {
    return res.status(403).json({ error: { message: 'Le mode Tendances est réservé au plan Pro.', code: 'ACCES_REFUSE' } });
  }

  const cfg = supabaseConfig();
  if (!cfg) return res.status(500).json({ error: { message: 'Mémoire indisponible (Supabase non configuré).' } });

  // Zone géographique (retour du propriétaire) : ajoutée au mot-clé de
  // recherche (voir motRechercheAvecZone en tête de fichier), TikHub
  // n'ayant aucun vrai filtre pays/région. "niche" seule reste stockée à
  // part pour l'affichage (jamais le mot-clé composite dans le rapport).
  // construireReserve cherche aussi un éventuel synonyme (voir
  // variantesNiche) avant de renoncer, la zone est ajoutée à chaque
  // variante individuellement.
  const { reserve, pagesParcourues, raisonArret, echecsRecherche, dernierStatutRecherche, dernierDetailRecherche } = await construireReserve(niche, zone, cible, tikhubKey);

  if (reserve.size < 5) {
    // Aucune vidéo ET la recherche TikHub a échoué : ce n'est PAS la niche qui
    // est trop pointue, c'est la recherche qui est en panne de notre côté
    // (crédit TikHub épuisé, clé refusée, service indisponible). Le quota
    // n'est pas touché (il ne l'est qu'après ce point), et le créateur ne
    // doit pas être renvoyé à « élargis ton mot-clé » pour rien.
    if (reserve.size === 0 && echecsRecherche > 0) {
      // Le détail de TikHub n'est montré qu'au propriétaire (page de test) :
      // un créateur n'en tire rien.
      return res.status(200).json({ ok: false, raison: 'recherche_indisponible', statut: dernierStatutRecherche, pagesParcourues, raisonArret, ...(droits.isAdmin ? { detail: dernierDetailRecherche } : {}) });
    }
    return res.status(200).json({ ok: false, raison: 'pas_assez_de_videos', trouvees: reserve.size, pagesParcourues, raisonArret, zone: (zone || '').trim() || null });
  }

  // Assez de vidéos trouvées : SEULEMENT MAINTENANT on consomme le quota
  // mensuel (atomique, voir verifierQuota/consommer_usage), jamais avant.
  const verdict = await verifierQuota(droits, 'tendances', code_acces);
  if (!verdict.ok) {
    return res.status(403).json({ error: { message: "Tu as déjà utilisé ton analyse de tendances ce mois-ci.", code: 'QUOTA_ATTEINT' } });
  }

  // On ne garde que les vidéos qui cartonnent VRAIMENT (vues ET engagement,
  // pas les vues seules, voir classerParPerformance) : c'est ce tri qui
  // fait de l'échantillon "ce qui cartonne dans la niche", pas la
  // recherche elle-même (voir RESERVE_MULTIPLICATEUR ci-dessus).
  const collectees = new Map(
    classerParPerformance(Array.from(reserve.values()))
      .slice(0, cible)
      .map(v => [v.id, v])
  );

  const insere = await supabaseInsert(cfg, 'tendances_niche', {
    code_acces: code_acces || null,
    niche: niche.trim(),
    zone: zone && typeof zone === 'string' && zone.trim() ? zone.trim() : null,
    statut: 'en_cours',
    videos: Array.from(collectees.values()),
    index_suivant: 0
  });
  if (!insere.ok) return res.status(500).json({ error: { message: 'Échec de la création de l\'analyse.' } });

  // raisonArret ('reserve_cible_atteinte'/'plus_de_resultats_tikhub'/
  // 'plafond_pages_atteint') explique honnêtement pourquoi l'échantillon
  // final peut être < VIDEOS_CIBLE (ex. "50" annoncé) sans jamais l'inventer :
  // certaines niches ont simplement moins de contenu récent et pertinent
  // disponible sur TikHub que d'autres.
  return res.status(200).json({ ok: true, id: insere.id, total: collectees.size, reserveTrouvee: reserve.size, pagesParcourues, raisonArret });
}

// ── action=avancer : traite un lot borné, en parallèle, jusqu'au bout ──
async function avancer(req, res, tikhubKey, elevenKey) {
  const { id, code_acces } = req.body || {};
  if (!id) return res.status(400).json({ error: { message: 'id manquant' } });
  const droits = await resoudreDroits(code_acces);
  if (!droits.ok) return res.status(403).json({ error: { message: 'Accès refusé : ' + droits.raison, code: codeAccesRefuse(droits) } });

  const cfg = supabaseConfig();
  if (!cfg) return res.status(500).json({ error: { message: 'Mémoire indisponible (Supabase non configuré).' } });
  const job = await supabaseGetById(cfg, 'tendances_niche', id);
  if (!job) return res.status(404).json({ error: { message: 'Analyse introuvable.' } });

  // LOT 4A, audit ID 1 (Gate Phase 2) : propriété du job vérifiée CÔTÉ
  // SERVEUR, jamais fiée au frontend. Sans ça, connaître/deviner un `id`
  // (uuid, donc pas trivial, mais transmis en clair au client par lancer(),
  // donc pas un secret non plus) suffisait à avancer - et lire - le job d'un
  // AUTRE créateur.
  const codeNormalise = String(code_acces || '').trim().toUpperCase();
  const codeJob = String(job.code_acces || '').trim().toUpperCase();
  if (!codeNormalise || codeNormalise !== codeJob) {
    return res.status(403).json({ error: { message: 'Cette analyse ne t\'appartient pas.', code: 'ACCES_REFUSE' } });
  }

  if (job.statut !== 'en_cours') {
    return res.status(200).json({ ok: true, statut: job.statut, traitees: job.index_suivant, total: (job.videos || []).length, resultat: job.resultat || null });
  }

  // LOT 4A, audit ID 1 : verrou atomique acquis AVANT tout appel payant (voir
  // supabaseAcquerirVerrou). Si un autre appel traite DÉJÀ ce job (verrou pas
  // encore expiré), on ne déclenche AUCUN appel TikHub/ElevenLabs : le
  // navigateur, qui rappelle avancer en boucle, verra la vraie progression
  // au prochain passage.
  //
  // Retour terrain (27/09) : ce verrou est vérifié AVANT le filet
  // anti-spam ci-dessous, jamais après - un appel qui rebondit sur ce
  // verrou ne fait STRICTEMENT rien (aucun travail, aucun coût), et ne
  // doit donc jamais consommer le plafond journalier prévu pour ~17 appels
  // RÉELS. Avec l'ordre inverse (testé en premier avant ce correctif), une
  // connexion mobile instable qui fait se chevaucher deux requêtes pour le
  // MÊME job (retransmission TCP, changement de réseau...) épuisait le
  // plafond en quelques secondes sur des appels qui n'avançaient rien du
  // tout, provoquant "Trop de tentatives" sur une utilisation pourtant
  // normale, en un seul lancement.
  const verrouAcquis = await supabaseAcquerirVerrou(cfg, 'tendances_niche', id, TIMEOUT_VERROU_MS);
  if (!verrouAcquis) {
    return res.status(200).json({ ok: true, statut: 'en_cours', traitees: job.index_suivant, total: (job.videos || []).length, dejaEnCours: true });
  }

  // LOT 4A, audit ID 1 : filet journalier générique déjà existant (A13),
  // réutilisé tel quel plutôt qu'un 2e système de crédits. Clé = l'id du
  // job, pas le code : c'est bien LE JOB (la ressource concrètement
  // avancée) qu'on protège contre le spam. Vérifié SEULEMENT une fois le
  // verrou obtenu (voir plus haut) : ne compte que les appels qui vont
  // réellement traiter un lot.
  const limite = await verifierLimiteGenerique(req, id, 'tendances-avancer', PLAFOND_AVANCEE_JOUR);
  if (!limite.ok) {
    await supabaseUpdate(cfg, 'tendances_niche', id, { verrou_expire_le: null }).catch(() => {});
    return res.status(403).json({ error: { message: 'Trop de tentatives sur cette analyse aujourd\'hui.', code: 'QUOTA_ATTEINT' } });
  }

  try {
    const videos = job.videos || [];
    const debut = job.index_suivant || 0;
    const lot = videos.slice(debut, debut + LOT_PAR_AVANCEE).filter(v => !v.transcript && !v.transcriptEchec);
    if (!elevenKey) {
      lot.forEach(v => { v.transcriptEchec = true; }); // dégradation propre : la synthèse continue sans transcript
    } else {
      await Promise.all(lot.map(v => transcrireVideo(v, tikhubKey, elevenKey)));
    }

    const nouvelIndex = Math.min(debut + LOT_PAR_AVANCEE, videos.length);
    let statut = 'en_cours', resultat = null;
    if (nouvelIndex >= videos.length) {
      try {
        resultat = await synthetiser(job.niche, videos, job.zone);
        statut = 'termine';
      } catch (e) {
        statut = 'echec';
        // Journalise la panne (jamais faite jusqu'ici : un échec de synthèse
        // était totalement invisible, ni logs serveur ni trace admin, alors
        // que le quota mensuel Pro (1/mois) est déjà consommé à ce stade).
        console.error('[tendances] synthèse échouée', job.niche, e && e.message);
        supabaseInsert(cfg, 'erreurs_generation', {
          mode: 'tendances',
          code_acces: code_acces || null,
          detail: ('synthèse (' + job.niche + ') : ' + (e && e.message || 'erreur inconnue')).slice(0, 300)
        }).catch(() => {});
      }
    }

    const maj = await supabaseUpdateSiInchange(cfg, 'tendances_niche', id, 'index_suivant', debut,
      { videos, index_suivant: nouvelIndex, statut, resultat, maj_le: new Date().toISOString() });
    if (maj.ok && !maj.appliquee) {
      // Un autre appel concurrent (même job, ex. deux onglets) a déjà avancé
      // ce job entre notre lecture et notre écriture : on abandonne NOTRE
      // écriture plutôt que d'écraser la sienne, et on relit l'état réel pour
      // que l'appelant reparte de la vérité actuelle, jamais d'une supposition.
      // Cas résiduel désormais rare (le verrou ci-dessus empêche déjà deux
      // traitements payants simultanés), conservé tel quel par sécurité.
      const jobActuel = await supabaseGetById(cfg, 'tendances_niche', id);
      if (jobActuel) {
        return res.status(200).json({ ok: true, statut: jobActuel.statut, traitees: jobActuel.index_suivant, total: (jobActuel.videos || []).length, resultat: jobActuel.resultat || null });
      }
    }
    return res.status(200).json({ ok: true, statut, traitees: nouvelIndex, total: videos.length, resultat });
  } finally {
    // LOT 4A, audit ID 1 : libéré dans TOUS les cas (succès, erreur de
    // synthèse déjà rattrapée ci-dessus, ou exception non prévue) - un
    // `finally` couvre aussi bien un retour normal qu'un throw. Ne PAS
    // attendre TIMEOUT_VERROU_MS pour libérer un job qui vient de finir son
    // lot : le navigateur rappelle avancer en boucle SANS délai (voir
    // js/tendances.js), un verrou relâché immédiatement évite une attente
    // inutile sur le prochain appel légitime.
    await supabaseUpdate(cfg, 'tendances_niche', id, { verrou_expire_le: null }).catch(() => {});
  }
}

// ── Sonde de diagnostic (admin), conservée pour du dépannage futur ──
// Retour du propriétaire : les vues médianes restent modestes même après la
// réserve élargie (RESERVE_MULTIPLICATEUR). fetch_general_search trie par
// PERTINENCE du mot-clé, jamais par popularité (voir en-tête de fichier) :
// une réserve plus large ne peut qu'augmenter les CHANCES de tomber sur de
// vrais cartons, elle ne change pas le tri de base. TikTok expose parfois un
// paramètre sort_type sur son endpoint de recherche web (0=pertinence,
// 1=plus aimées, 2=plus récentes) : ces candidats testent si TikHub le
// répercute, AVANT de le committer dans lancer() sans certitude (coûterait
// une analyse complète, payante, pour le découvrir). Sonde admin, gratuite
// (une poignée d'appels recherche, aucun téléchargement/transcription).
const CANDIDATS_RECHERCHE = [
  { nom: 'fetch_general_search (pertinence, tri actuel de lancer())', chemin: '/api/v1/tiktok/web/fetch_general_search', params: (mot) => ({ keyword: mot, count: 20 }) },
  { nom: 'fetch_general_search (sort_type=1, essai "plus aimées")', chemin: '/api/v1/tiktok/web/fetch_general_search', params: (mot) => ({ keyword: mot, count: 20, sort_type: 1 }) },
  // Ajoutés le 9 décembre : la recherche web répond « Request failed » (HTTP
  // 400). Variantes à comparer d'un coup pour savoir laquelle répond encore,
  // avant de toucher à lancer() : la même route sans count, avec offset, puis
  // les deux routes de recherche de l'API « app » de TikHub (sans cookie).
  { nom: 'web fetch_general_search (keyword seul)', chemin: '/api/v1/tiktok/web/fetch_general_search', params: (mot) => ({ keyword: mot }) },
  { nom: 'web fetch_general_search (keyword + offset)', chemin: '/api/v1/tiktok/web/fetch_general_search', params: (mot) => ({ keyword: mot, offset: 0 }) },
  { nom: 'app v3 fetch_general_search_result', chemin: '/api/v1/tiktok/app/v3/fetch_general_search_result', params: (mot) => ({ keyword: mot, offset: 0, sort_type: 0, publish_time: 0 }) },
  { nom: 'app v3 fetch_video_search_result', chemin: '/api/v1/tiktok/app/v3/fetch_video_search_result', params: (mot) => ({ keyword: mot, offset: 0, count: 20, sort_type: 0, publish_time: 0 }) }
];
function formeDonnees(v, profondeur) {
  if (profondeur > 9 || v == null) return v === null ? null : typeof v;
  if (Array.isArray(v)) return { type: 'array', longueur: v.length, premierElement: v.length ? formeDonnees(v[0], profondeur + 1) : null };
  if (typeof v === 'object') { const out = {}; for (const k of Object.keys(v)) out[k] = formeDonnees(v[k], profondeur + 1); return out; }
  if (typeof v === 'string') return v.length > 80 ? v.slice(0, 80) + '…' : v;
  return v;
}
async function testerCandidat(candidat, mot, tikhubKey) {
  const url = TIKHUB_BASE + candidat.chemin + '?' + new URLSearchParams(candidat.params(mot)).toString();
  const out = { nom: candidat.nom, chemin: candidat.chemin };
  try {
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + tikhubKey } });
    out.statut = r.status;
    let data = null;
    let texte = '';
    try { texte = await r.text(); data = JSON.parse(texte); } catch (e) { out.nonJson = true; }
    // Échec : les mots exacts de TikHub (la « forme » ci-dessous tronque les
    // phrases à 80 caractères).
    if (!r.ok) out.extrait = texte.replace(/\s+/g, ' ').slice(0, 400);
    if (data) {
      out.forme = formeDonnees(data, 0);
      // Vues brutes des 20 premiers résultats : le moyen le plus rapide de
      // voir si sort_type change vraiment quelque chose (comparer les 2
      // candidats d'un coup d'œil), sans avoir à décortiquer "forme".
      const arr = data && data.data && Array.isArray(data.data.data) ? data.data.data : [];
      out.vuesEchantillon = arr.map(x => x && x.item && x.item.stats && x.item.stats.playCount).filter(v => typeof v === 'number');
    }
  } catch (e) { out.erreur = e.message; }
  return out;
}

export default async function handler(req, res) {
  const tikhubKey = (process.env.TIKHUB_API_KEY || '').trim();
  const elevenKey = (process.env.ELEVENLABS_API_KEY || '').trim();

  if (req.method === 'GET') {
    const mot = ((req.query && (req.query.mot || req.query.q)) || '').toString().trim();
    const zoneDebug = ((req.query && req.query.zone) || '').toString().trim();
    const debug = req.query && (req.query.debug || req.query.d);
    if (!debug || !mot) return res.status(400).json({ error: { message: 'Debug : /api/tendances?mot=NICHE&debug=1&code_acces=CODE[&zone=ZONE]' } });
    const droits = await resoudreDroits((req.query && req.query.code_acces) || '');
    if (!droits.isAdmin) return res.status(403).json({ error: { message: 'Réservé aux comptes admin' } });
    if (!tikhubKey) return res.status(200).json({ _debug: { tikhubKeyPresent: false, raison: 'TIKHUB_API_KEY absente côté serveur' } });
    const motAvecZone = motRechercheAvecZone(mot, zoneDebug);
    const [resultats, diagnosticReserve] = await Promise.all([
      Promise.all(CANDIDATS_RECHERCHE.map(c => testerCandidat(c, motAvecZone, tikhubKey))),
      // Retour du propriétaire : "on avait parlé de 50 vidéos, pourquoi ça
      // plafonne à 15 ?" Rejoue exactement la phase de recherche d'un vrai
      // lancer() (mêmes constantes, cible=VIDEOS_CIBLE, zone et éventuel
      // synonyme de niche gérés comme lancer() le fait réellement), sans
      // créer de job ni consommer de quota/ElevenLabs : seul le coût des
      // appels recherche TikHub, pas de téléchargement ni de transcription.
      construireReserve(mot, zoneDebug, VIDEOS_CIBLE, tikhubKey)
    ]);
    return res.status(200).json({
      _debug: {
        mot, zone: zoneDebug || null, motRecherche: motAvecZone, tikhubKeyPresent: true, candidats: resultats,
        reserve: {
          trouvees: diagnosticReserve.reserve.size,
          cibleReserve: diagnosticReserve.reserveCible,
          pagesParcourues: diagnosticReserve.pagesParcourues,
          raisonArret: diagnosticReserve.raisonArret,
          doublons: diagnosticReserve.doublons,
          tropAnciennes: diagnosticReserve.tropAnciennes,
          variantes: diagnosticReserve.variantes
        }
      }
    });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée' } });
  if (!tikhubKey) return res.status(500).json({ error: { message: 'Clé API absente côté serveur (TIKHUB_API_KEY)' } });

  try {
    const action = (req.body && req.body.action) || '';
    if (action === 'lancer') return await lancer(req, res, tikhubKey);
    if (action === 'avancer') return await avancer(req, res, tikhubKey, elevenKey);
    return res.status(400).json({ error: { message: 'action inconnue (attendu : "lancer" ou "avancer")' } });
  } catch (e) {
    return res.status(500).json({ error: { message: 'Erreur serveur : ' + (e.message || 'inconnue') } });
  }
}
