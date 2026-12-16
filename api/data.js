// ═══════════════════════════════════════════════════════════
//  /api/data, REGROUPE 4 routes légères qui étaient chacune leur propre
//  fonction serverless (generations, series, profil-createur, admin-stats) :
//  le plan Vercel Hobby plafonne à 12 fonctions serverless par déploiement,
//  ce plafond a été dépassé silencieusement (chaque déploiement depuis a
//  échoué au build, la prod est restée figée sur un ancien commit sans que
//  personne ne le remarque). Consolidation mécanique, comportement de
//  chaque route inchangé : seul le point d'entrée devient commun, un champ
//  `resource` (query pour GET, corps JSON pour POST) sélectionne la route
//  d'origine. Voir api/montage-media.js et api/tiktok-video.js, même
//  logique appliquée aux autres groupes de routes.
//
//  resource=generations | series | profil | admin-stats | montages-video
// ═══════════════════════════════════════════════════════════

import { configSaspay, configSaspayUtilisable, lireTarifs, lirePays, lireDocumentation } from './_lib/saspay.js';
import { catalogueDePaiement, modeFrais } from './_lib/saspay-catalogue.js';
import { traiterWebhookSaspay } from './_lib/saspay-webhook.js';
import { creerPaiement, confirmerCodeSmsPaiement, verifierEtActiver } from './_lib/paiements.js';
import { resoudreDroits, lireUsageMontageImages, lireUsageImages, lireUsageAnonyme, verifierAccesMontage, verifierLimiteAnonyme, verifierLimiteGenerique, codeAccesRefuse } from './_lib/acces.js';
import { createHash } from 'node:crypto';

function config() {
  // Slash final retiré (incident vécu : une variable d'environnement
  // SUPABASE_URL collée avec un "/" en fin produisait un double slash sur
  // CHAQUE URL construite plus bas ("co//storage/..."), invisible partout
  // sauf là où render-service/server.js compare le pathname strictement
  // (urlAssetApprouvee) : le montage échouait avec "URL de média refusée"
  // sans que rien d'autre ne le laisse deviner.
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? { url, key } : null;
}
function entetes(key) {
  return { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
}

// ═══ GENERATIONS (voir l'ancien api/generations.js) ═══

async function ligneGenerationAppartientA(cfg, id, code) {
  const r = await fetch(
    cfg.url + '/rest/v1/generations?id=eq.' + encodeURIComponent(id) + '&select=code_acces,contenu',
    { headers: entetes(cfg.key) }
  );
  const rows = await r.json().catch(() => []);
  const row = Array.isArray(rows) && rows[0];
  if (!row || row.code_acces !== code) return null;
  return row;
}

const HIST_TAILLE_PAGE = 50;

// LOT 4B, audit ID 5 (Gate Phase 2B) : handleGenerations/handleSeries ne
// vérifiaient QUE « code non vide », jamais que l'appelant était réellement
// autorisé pour CE code précis - une lecture croisée (ou une écriture
// injectée dans l'historique d'un tiers via action=save) était possible dès
// que le code_acces d'un tiers était connu ou deviné (PRÉNOM + 4 caractères
// pour un abonné réel, voir genererCode plus bas ; format anon_<horodatage>_
// <aléa> pour un visiteur non-abonné, voir getUserRef, js/api.js).
//
// DEUX correctifs, tous deux des primitives déjà existantes réutilisées
// telles quelles, AUCUN NE FERME COMPLÈTEMENT LE RISQUE (voir le rapport de
// ce lot pour ce qui reste, honnêtement, hors de portée sans changer le
// modèle d'accès de Scriptura, qui n'a jamais de session séparée du code
// lui-même) :
//
//  1. droits.ok (resoudreDroits, même primitive que TOUTES les autres routes
//     payantes, ex. api/generate.js) : un compte désactivé ou dont
//     l'abonnement a expiré perd l'accès à SON PROPRE historique, exactement
//     comme il perd déjà l'accès à une génération ou au montage. VOLONTAIREMENT
//     PAS un rejet sur `codeInconnu` : un visiteur non-abonné utilise un
//     identifiant LOCAL (anon_...) qui n'existe JAMAIS dans `abonnes` par
//     construction - le rejeter casserait tout l'historique des générations
//     gratuites, le flux le plus utilisé par un nouveau visiteur.
//  2. Filet IP journalier (verifierLimiteAnonyme, même primitive que le
//     filet anonyme de génération, A13) appliqué ICI À TOUT LE MONDE, abonné
//     ou non, PAR IP plutôt que par code : verifierLimiteGenerique (A13,
//     déjà utilisé ailleurs dans ce fichier) donne un budget SÉPARÉ à
//     CHAQUE code essayé et ne freinerait donc en rien une IP qui essaierait
//     des centaines de codes différents. Ce filet-ci partage UN SEUL budget
//     par IP quel que soit le code demandé : généreux (couvre très large un
//     usage normal, même partagé sur une IP), mais rend un essai automatisé
//     de nombreux codes différents (67 600 combinaisons par prénom)
//     impraticable au lieu d'instantané.
//
// CE QUI RESTE RÉELLEMENT OUVERT, ASSUMÉ ET DOCUMENTÉ : un tiers qui connaît
// déjà (fuite, ingénierie sociale) un code_acces RÉEL ET ACTIF, ou un
// identifiant anon_... réel, garde un accès à l'historique associé - c'est
// le modèle d'accès de Scriptura lui-même (le code EST la seule preuve
// d'identité, aucune session séparée), pas une négligence de ce correctif.
// Le fermer demanderait une vraie session (mot de passe, cookie signé) :
// explicitement hors du périmètre de ce lot.
const PLAFOND_LECTURE_CROISEE_JOUR = 300;

async function verifierAppelantAutoriseGenerationsSeries(req, code) {
  const limiteIp = await verifierLimiteAnonyme(req, 'data-generations-series', PLAFOND_LECTURE_CROISEE_JOUR);
  if (!limiteIp.ok) {
    return { ok: false, status: 429, body: { ok: false, data: [], error: 'Trop de requêtes, réessaie plus tard.' } };
  }
  const droits = await resoudreDroits(code);
  if (!droits.ok) {
    return { ok: false, status: 403, body: { ok: false, data: [], error: { message: 'Accès refusé : ' + droits.raison, code: codeAccesRefuse(droits) } } };
  }
  return { ok: true };
}

async function handleGenerations(req, res, cfg, body) {
  if (req.method === 'GET') {
    const action = req.query && req.query.action;
    const code = (req.query && req.query.code) || '';
    if (!code) return res.status(200).json({ ok: false, data: [] });
    const verif = await verifierAppelantAutoriseGenerationsSeries(req, code);
    if (!verif.ok) return res.status(verif.status).json(verif.body);

    if (action === 'list') {
      const offset = Math.max(0, parseInt((req.query && req.query.offset) || '0', 10) || 0);
      const r = await fetch(
        cfg.url + '/rest/v1/generations?code_acces=eq.' + encodeURIComponent(code) +
        '&select=*&order=cree_le.desc&offset=' + offset + '&limit=' + HIST_TAILLE_PAGE,
        { headers: entetes(cfg.key) }
      );
      const data = await r.json().catch(() => []);
      return res.status(200).json({ ok: true, data: Array.isArray(data) ? data : [] });
    }

    if (action === 'count') {
      const type = (req.query && req.query.type) || '';
      let url = cfg.url + '/rest/v1/generations?code_acces=eq.' + encodeURIComponent(code) + '&select=id';
      if (type === 'audit' || type === 'diagnosticSommaire' || type === 'analyseVirale') {
        url += '&mode=eq.' + encodeURIComponent(type);
      } else if (type === 'creation') {
        url += '&mode=not.in.(audit,diagnosticSommaire,analyseVirale)';
      }
      if (req.query && req.query.depuis) url += '&cree_le=gte.' + encodeURIComponent(req.query.depuis);
      const r = await fetch(url, { headers: { ...entetes(cfg.key), Prefer: 'count=exact' }, method: 'HEAD' });
      const c = r.headers.get('content-range');
      const count = c ? (parseInt(c.split('/')[1], 10) || 0) : 0;
      return res.status(200).json({ ok: true, count });
    }

    if (action === 'last') {
      const mode = (req.query && req.query.mode) || '';
      const limit = Math.max(1, Math.min(50, parseInt((req.query && req.query.limit) || '1', 10) || 1));
      let url = cfg.url + '/rest/v1/generations?code_acces=eq.' + encodeURIComponent(code) + '&select=*&order=cree_le.desc&limit=' + limit;
      if (mode) url += '&mode=eq.' + encodeURIComponent(mode);
      const r = await fetch(url, { headers: entetes(cfg.key) });
      const rows = await r.json().catch(() => []);
      const arr = Array.isArray(rows) ? rows : [];
      return res.status(200).json({ ok: true, data: limit === 1 ? (arr[0] || null) : arr });
    }

    return res.status(400).json({ ok: false, error: 'action inconnue' });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée' } });

  const action = body.action;
  const code = body.code || '';
  if (!code) return res.status(400).json({ ok: false, error: 'code manquant' });
  const verifPost = await verifierAppelantAutoriseGenerationsSeries(req, code);
  if (!verifPost.ok) return res.status(verifPost.status).json(verifPost.body);

  if (action === 'save') {
    const r = await fetch(cfg.url + '/rest/v1/generations', {
      method: 'POST',
      headers: { ...entetes(cfg.key), Prefer: 'return=representation' },
      body: JSON.stringify({ code_acces: code, mode: body.mode, titre: body.titre || 'Sans titre', contenu: body.contenu })
    });
    const data = await r.json().catch(() => null);
    const row = Array.isArray(data) && data[0];
    return res.status(200).json({ ok: !!row, id: row ? row.id : null });
  }

  if (action === 'save-regen') {
    const ligne = await ligneGenerationAppartientA(cfg, body.id, code);
    if (!ligne) return res.status(200).json({ ok: false });
    await fetch(cfg.url + '/rest/v1/generations?id=eq.' + encodeURIComponent(body.id), {
      method: 'PATCH',
      headers: { ...entetes(cfg.key), Prefer: 'return=minimal' },
      body: JSON.stringify({ titre: body.titre || 'Sans titre', contenu: body.contenu })
    });
    return res.status(200).json({ ok: true });
  }

  if (action === 'patch') {
    const ligne = await ligneGenerationAppartientA(cfg, body.id, code);
    if (!ligne) return res.status(200).json({ ok: false });
    const nouveauContenu = Object.assign({}, ligne.contenu || {}, body.champs || {});
    await fetch(cfg.url + '/rest/v1/generations?id=eq.' + encodeURIComponent(body.id), {
      method: 'PATCH',
      headers: { ...entetes(cfg.key), Prefer: 'return=minimal' },
      body: JSON.stringify({ contenu: nouveauContenu })
    });
    return res.status(200).json({ ok: true });
  }

  if (action === 'favori') {
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (!ids.length) return res.status(200).json({ ok: true });
    const url = cfg.url + '/rest/v1/generations?code_acces=eq.' + encodeURIComponent(code) +
      '&id=in.(' + ids.map(encodeURIComponent).join(',') + ')';
    const r = await fetch(url, { method: 'PATCH', headers: { ...entetes(cfg.key), Prefer: 'return=minimal' }, body: JSON.stringify({ favori: !!body.valeur }) });
    return res.status(200).json({ ok: r.ok });
  }

  if (action === 'delete') {
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (!ids.length) return res.status(200).json({ ok: true });
    const url = cfg.url + '/rest/v1/generations?code_acces=eq.' + encodeURIComponent(code) +
      '&id=in.(' + ids.map(encodeURIComponent).join(',') + ')';
    const r = await fetch(url, { method: 'DELETE', headers: { ...entetes(cfg.key), Prefer: 'return=minimal' } });
    return res.status(200).json({ ok: r.ok });
  }

  return res.status(400).json({ ok: false, error: 'action inconnue' });
}

// ═══ MONTAGES-VIDEO (voir supabase/montages_video.sql) ═══
// Liste les vidéos montées encore récupérables pour « Mes générations »
// (retour propriétaire, 27/09) : sans ça, une vidéo rendue puis jamais
// téléchargée dans la même session était perdue. Lecture seulement ici :
// l'écriture se fait côté render (api/montage-render.js) et la suppression
// côté téléchargement/purge (api/montage-media.js, api/cron-nettoyage-montages.js),
// toutes deux avec la clé service_role, jamais depuis le navigateur.
async function handleMontagesVideo(req, res, cfg, body) {
  if (req.method !== 'GET') return res.status(405).json({ ok: false, data: [] });
  const code = (req.query && req.query.code) || '';
  if (!code) return res.status(200).json({ ok: true, data: [] });
  // Même garde anti-abus que generations/series (lecture croisée d'un code
  // qu'on ne possède pas) : un compte anonyme local ne matchera simplement
  // jamais de ligne, mais la limite protège quand même contre le sondage.
  const verif = await verifierAppelantAutoriseGenerationsSeries(req, code);
  if (!verif.ok) return res.status(verif.status).json(verif.body);

  const r = await fetch(
    cfg.url + '/rest/v1/montages_video?code_acces=eq.' + encodeURIComponent(code) +
    '&select=id,url,format,cree_le&order=cree_le.desc&limit=20',
    { headers: entetes(cfg.key) }
  );
  const data = await r.json().catch(() => []);
  return res.status(200).json({ ok: true, data: Array.isArray(data) ? data : [] });
}

// ═══ SERIES (voir l'ancien api/series.js) ═══

async function ligneSerieAppartientA(cfg, id, code) {
  const r = await fetch(cfg.url + '/rest/v1/series?id=eq.' + encodeURIComponent(id) + '&select=*', { headers: entetes(cfg.key) });
  const rows = await r.json().catch(() => []);
  const row = Array.isArray(rows) && rows[0];
  if (!row || row.code_acces !== code) return null;
  return row;
}

async function handleSeries(req, res, cfg, body) {
  if (req.method === 'GET') {
    const action = req.query && req.query.action;
    const code = (req.query && req.query.code) || '';
    if (!code) return res.status(200).json({ ok: false, data: [] });
    const verif = await verifierAppelantAutoriseGenerationsSeries(req, code);
    if (!verif.ok) return res.status(verif.status).json(verif.body);

    if (action === 'list') {
      const r = await fetch(cfg.url + '/rest/v1/series?code_acces=eq.' + encodeURIComponent(code) + '&select=*&order=cree_le.desc', { headers: entetes(cfg.key) });
      const data = await r.json().catch(() => []);
      return res.status(200).json({ ok: true, data: Array.isArray(data) ? data : [] });
    }

    if (action === 'get') {
      const serie = await ligneSerieAppartientA(cfg, req.query.id, code);
      return res.status(200).json({ ok: !!serie, data: serie || null });
    }

    return res.status(400).json({ ok: false, error: 'action inconnue' });
  }

  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée' } });

  const action = body.action;
  const code = body.code || '';
  if (!code) return res.status(400).json({ ok: false, error: 'code manquant' });
  const verifPost = await verifierAppelantAutoriseGenerationsSeries(req, code);
  if (!verifPost.ok) return res.status(verifPost.status).json(verifPost.body);

  if (action === 'save') {
    const r = await fetch(cfg.url + '/rest/v1/series', {
      method: 'POST',
      headers: { ...entetes(cfg.key), Prefer: 'return=representation' },
      body: JSON.stringify({
        code_acces: code, titre: body.titre, concept: body.concept, niche: body.niche, style: body.style,
        genre: body.genre, bible: body.bible, nb_episodes: body.nb_episodes, episode_courant: 0, episodes: []
      })
    });
    const data = await r.json().catch(() => null);
    const row = Array.isArray(data) && data[0];
    return res.status(200).json({ ok: !!row, data: row || null });
  }

  if (action === 'update') {
    const ligne = await ligneSerieAppartientA(cfg, body.id, code);
    if (!ligne) return res.status(200).json({ ok: false });
    const champsAutorises = ['episodes', 'episode_courant', 'statut'];
    const patch = {};
    for (const k of champsAutorises) if (body.patch && body.patch[k] !== undefined) patch[k] = body.patch[k];
    await fetch(cfg.url + '/rest/v1/series?id=eq.' + encodeURIComponent(body.id), {
      method: 'PATCH', headers: { ...entetes(cfg.key), Prefer: 'return=minimal' }, body: JSON.stringify(patch)
    });
    return res.status(200).json({ ok: true });
  }

  if (action === 'favori') {
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (!ids.length) return res.status(200).json({ ok: true });
    const url = cfg.url + '/rest/v1/series?code_acces=eq.' + encodeURIComponent(code) +
      '&id=in.(' + ids.map(encodeURIComponent).join(',') + ')';
    const r = await fetch(url, { method: 'PATCH', headers: { ...entetes(cfg.key), Prefer: 'return=minimal' }, body: JSON.stringify({ favori: !!body.valeur }) });
    return res.status(200).json({ ok: r.ok });
  }

  if (action === 'delete') {
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (!ids.length) return res.status(200).json({ ok: true });
    const url = cfg.url + '/rest/v1/series?code_acces=eq.' + encodeURIComponent(code) +
      '&id=in.(' + ids.map(encodeURIComponent).join(',') + ')';
    const r = await fetch(url, { method: 'DELETE', headers: { ...entetes(cfg.key), Prefer: 'return=minimal' } });
    return res.status(200).json({ ok: r.ok });
  }

  return res.status(400).json({ ok: false, error: 'action inconnue' });
}

// ═══ PROFIL CRÉATEUR (voir l'ancien api/profil-createur.js) ═══

async function handleProfil(req, res, cfg, body) {
  // LOT 4B, audit ID 5 (Gate Phase 2B) : même contournement que generations/
  // series (voir verifierAppelantAutoriseGenerationsSeries plus haut), signalé
  // par le Gate comme « ressource voisine » exposée au même risque - un
  // profil créateur (niche, style) est une donnée personnelle au même titre
  // qu'une génération. Même correctif, même primitive, même limite assumée.
  if (req.method === 'GET') {
    const code = (req.query && req.query.code) || '';
    if (!code) return res.status(200).json({ profil: {} });
    const verif = await verifierAppelantAutoriseGenerationsSeries(req, code);
    if (!verif.ok) return res.status(verif.status).json({ profil: {} });
    const r = await fetch(
      cfg.url + '/rest/v1/profils_createurs?code_acces=eq.' + encodeURIComponent(code) + '&select=profil',
      { headers: entetes(cfg.key) }
    );
    const rows = await r.json().catch(() => []);
    const profil = (Array.isArray(rows) && rows[0] && rows[0].profil) || {};
    return res.status(200).json({ profil });
  }

  if (req.method === 'POST') {
    const code = (body && body.code) || '';
    const profil = (body && body.profil) || {};
    if (!code) return res.status(400).json({ error: { message: 'code manquant' } });
    const verifPost = await verifierAppelantAutoriseGenerationsSeries(req, code);
    if (!verifPost.ok) return res.status(verifPost.status).json({ ok: false });
    const r = await fetch(cfg.url + '/rest/v1/profils_createurs', {
      method: 'POST',
      headers: { ...entetes(cfg.key), Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ code_acces: code, profil, maj_le: new Date().toISOString() })
    });
    if (!r.ok) return res.status(200).json({ ok: false });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json({ error: { message: 'Méthode non autorisée' } });
}

// ═══ ERREURS DE GÉNÉRATION (journal, voir callAI, js/api.js) ═══
// Écrit un échec définitif (toutes les tentatives épuisées côté client)
// dans erreurs_generation (voir supabase/erreurs_generation.sql). Appel
// fire-and-forget côté client : la réponse n'est jamais attendue par
// l'utilisateur, donc on dégrade toujours en 200 plutôt que de renvoyer
// une erreur qui n'intéresse personne.
async function handleErreur(req, res, cfg, body) {
  try {
    const mode = typeof body?.mode === 'string' && body.mode ? body.mode.slice(0, 60) : 'inconnu';
    const code = typeof body?.code === 'string' && body.code ? body.code.slice(0, 60) : null;
    const detail = typeof body?.detail === 'string' ? body.detail.slice(0, 300) : '';
    await fetch(cfg.url + '/rest/v1/erreurs_generation', {
      method: 'POST',
      headers: { ...entetes(cfg.key), Prefer: 'return=minimal' },
      body: JSON.stringify({ mode, code_acces: code, detail })
    });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(200).json({ ok: false });
  }
}

// ═══ PASSES DE GÉNÉRATION (mesure, voir passes_generation.sql) ═══
// Une ligne par génération réussie, pour savoir si la boucle de correction de
// durée et la boucle qualité (Critique + Réviseur) gagnent vraiment leur coût.
// Aucune donnée de contenu : uniquement des compteurs. Appel fire-and-forget
// côté client, donc on dégrade toujours en 200 plutôt que de renvoyer une
// erreur que personne n'attend.
async function handlePasses(req, res, cfg, body) {
  try {
    const entier = (v, max) => {
      const n = parseInt(v, 10);
      if (!Number.isFinite(n) || n < 0) return 0;
      return Math.min(n, max);
    };
    const ligne = {
      mode: typeof body?.mode === 'string' && body.mode ? body.mode.slice(0, 40) : 'inconnu',
      code_acces: typeof body?.code === 'string' && body.code ? body.code.slice(0, 60) : null,
      duree_cible: typeof body?.duree_cible === 'string' ? body.duree_cible.slice(0, 40) : '',
      mots_final: entier(body?.mots_final, 100000),
      dans_cible: !!body?.dans_cible,
      corrections_duree: entier(body?.corrections_duree, 20),
      critiques: entier(body?.critiques, 20),
      revisions: entier(body?.revisions, 20),
      second_brouillon: !!body?.second_brouillon
    };

    // ── CE QUE LA GÉNÉRATION A RÉELLEMENT COÛTÉ, ET CE QUE LE CRITIQUE A DIT ──
    // Colonnes ajoutées par supabase/mesure_jetons.sql. Tant que le
    // propriétaire ne l'a pas lancé, elles n'existent pas et PostgREST refuse
    // toute la ligne : on réessaie donc SANS elles, pour ne pas perdre aussi
    // la mesure des passes qui, elle, fonctionne depuis des semaines.
    const extras = {
      jetons_entree: entier(body?.entree, 5000000),
      jetons_sortie: entier(body?.sortie, 5000000),
      jetons_cache_lu: entier(body?.cache_lu, 5000000),
      jetons_cache_ecrit: entier(body?.cache_ecrit, 5000000),
      appels_ia: entier(body?.appels, 200),
      critique_verdict: typeof body?.verdict === 'string' ? body.verdict.slice(0, 20) : '',
      critique_ia_generique: body?.ia_generique === true,
      critique_raisons_scroll: entier(body?.raisons_scroll, 50),
      critique_viralite: typeof body?.viralite_moyenne === 'number' && isFinite(body.viralite_moyenne)
        ? Math.max(0, Math.min(20, Math.round(body.viralite_moyenne * 10) / 10))
        : null
    };

    const envoyer = (corps) => fetch(cfg.url + '/rest/v1/passes_generation', {
      method: 'POST',
      headers: { ...entetes(cfg.key), Prefer: 'return=minimal' },
      body: JSON.stringify(corps)
    });

    const rep = await envoyer({ ...ligne, ...extras });
    if (!rep.ok) await envoyer(ligne);
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(200).json({ ok: false });
  }
}

// ═══ NETTOYAGE PONCTUEL DU STOCKAGE MONTAGES (retour propriétaire, 27/09) ═══
//
// Le bucket `montages` (voir supabase/montage_storage.sql) n'avait AUCUN
// nettoyage avant ce lot : chaque montage crée un dossier `<id>/` avec ses
// images, sa voix off et sa musique, jamais supprimé une fois le rendu
// produit. render-service/server.js les supprime désormais automatiquement
// (nettoyerAssetsIntermediaires), mais seulement pour les montages rendus
// APRÈS ce correctif - tout ce qui s'est accumulé avant reste en place.
// Ces deux actions (état, purge) permettent de vider ce passif en une fois
// depuis le Tableau de bord (voir js/admin.js), jamais automatiquement :
// une purge en masse reste une décision du fondateur, jamais silencieuse.
const MONTAGE_STORAGE_DOSSIER_CONSERVE = 'rendus'; // vidéos finales, jamais touchées ici

// Retrait groupé d'objets Storage, avec repli (retour terrain, 27/09) :
// POST .../object/remove/{bucket} a renvoyé "Bucket not found" sur le
// projet réel, alors que le bucket existe bel et bien (list réussit, et une
// suppression manuelle depuis le dashboard Supabase aussi) - une différence
// de version d'API Storage entre projets, pas un bucket manquant. DELETE
// .../object/{bucket} (forme documentée par le SDK JS officiel) est tentée
// en premier, l'ancienne forme POST en repli seulement si elle échoue.
// Jamais un échec silencieux : si les deux ratent, les DEUX réponses sont
// rapportées, pour ne plus jamais avoir à deviner depuis un écran de
// téléphone sans accès aux logs serveur.
async function retirerObjetsStorage(cfg, bucket, chemins) {
  const entetesReq = entetes(cfg.key);
  const corps = JSON.stringify({ prefixes: chemins });
  let r = await fetch(cfg.url + '/storage/v1/object/' + bucket, { method: 'DELETE', headers: entetesReq, body: corps });
  if (r.ok) return { ok: true };
  const texteDelete = (await r.text().catch(() => '')).slice(0, 150);
  const statutDelete = r.status;
  r = await fetch(cfg.url + '/storage/v1/object/remove/' + bucket, { method: 'POST', headers: entetesReq, body: corps });
  if (r.ok) return { ok: true };
  const texteRemove = (await r.text().catch(() => '')).slice(0, 150);
  return {
    ok: false,
    erreur: 'DELETE /object/' + bucket + ' (HTTP ' + statutDelete + ') : ' + texteDelete
      + ' | POST /object/remove/' + bucket + ' (HTTP ' + r.status + ') : ' + texteRemove
  };
}

// Liste tous les dossiers de premier niveau du bucket (un par montage),
// en excluant `rendus/`. Un dossier n'existe pas vraiment pour Supabase
// Storage (pas de vrai système de fichiers) : il apparaît dans le listage
// de la racine comme une entrée sans métadonnées (id null).
async function listerDossiersMontages(cfg) {
  const dossiers = [];
  let offset = 0;
  const LIMITE = 1000;
  for (;;) {
    const r = await fetch(cfg.url + '/storage/v1/object/list/montages', {
      method: 'POST',
      headers: entetes(cfg.key),
      body: JSON.stringify({ prefix: '', limit: LIMITE, offset, sortBy: { column: 'name', order: 'asc' } })
    });
    const page = await r.json().catch(() => null);
    // Une erreur Supabase (mauvaise clé, panne, etc.) renvoie un objet, pas
    // un tableau : sans cette distinction, l'échec se lisait comme "aucun
    // dossier", une fausse annonce "rien à nettoyer" au lieu de l'erreur
    // réelle - c'est ce qui a fait chercher un bug côté client pour rien.
    if (!r.ok && !Array.isArray(page)) {
      throw new Error('Storage list a échoué (HTTP ' + r.status + ') : ' + JSON.stringify(page).slice(0, 200));
    }
    if (!Array.isArray(page) || !page.length) break;
    for (const item of page) {
      if (item && item.name && item.id === null && item.name !== MONTAGE_STORAGE_DOSSIER_CONSERVE) {
        dossiers.push(item.name);
      }
    }
    if (page.length < LIMITE) break;
    offset += LIMITE;
  }
  return dossiers;
}

async function listerFichiersDossier(cfg, dossier) {
  const fichiers = [];
  let offset = 0;
  const LIMITE = 1000;
  for (;;) {
    const r = await fetch(cfg.url + '/storage/v1/object/list/montages', {
      method: 'POST',
      headers: entetes(cfg.key),
      body: JSON.stringify({ prefix: dossier + '/', limit: LIMITE, offset })
    });
    const page = await r.json().catch(() => null);
    if (!r.ok && !Array.isArray(page)) {
      throw new Error('Storage list (' + dossier + ') a échoué (HTTP ' + r.status + ') : ' + JSON.stringify(page).slice(0, 200));
    }
    if (!Array.isArray(page) || !page.length) break;
    for (const item of page) { if (item && item.name) fichiers.push(dossier + '/' + item.name); }
    if (page.length < LIMITE) break;
    offset += LIMITE;
  }
  return fichiers;
}

// Lecture seule : juste le nombre de dossiers à purger, pour afficher un
// chiffre avant de proposer le bouton destructeur (voir js/admin.js).
async function nettoyageStockageEtat(res, cfg) {
  try {
    const dossiers = await listerDossiersMontages(cfg);
    return res.status(200).json({ ok: true, dossiers: dossiers.length });
  } catch (e) {
    return res.status(502).json({ ok: false, error: { message: e.message || 'inconnue' } });
  }
}

// Purge réelle. Rejouable sans risque : un dossier déjà supprimé
// n'apparaît simplement plus au listage suivant, donc un second appel (si
// le premier a manqué de temps) reprend exactement là où le précédent
// s'est arrêté, jamais de double traitement.
async function nettoyageStockagePurger(res, cfg) {
  try {
    const dossiers = await listerDossiersMontages(cfg);
    let fichiersSupprimes = 0;
    // Diagnostic (retour terrain : un premier passage a rendu "0 fichier
    // supprimé dans 79 dossiers" sans aucune erreur visible) : distingue
    // "le dossier listé est réellement vide" de "le retrait a échoué en
    // silence", pour ne plus jamais avoir à deviner depuis un écran de
    // téléphone sans accès aux logs serveur.
    let dossiersVides = 0;
    let premiereErreur = null;
    const CONCURRENCE = 6;
    let curseur = 0;
    async function travailleur() {
      while (curseur < dossiers.length) {
        const dossier = dossiers[curseur++];
        const fichiers = await listerFichiersDossier(cfg, dossier);
        if (!fichiers.length) { dossiersVides++; continue; }
        // Lots de 200 : large marge sous les limites habituelles de l'API
        // Storage pour un retrait groupé, sans démultiplier les
        // allers-retours pour un dossier de quelques fichiers seulement.
        for (let i = 0; i < fichiers.length; i += 200) {
          const lot = fichiers.slice(i, i + 200);
          const resultat = await retirerObjetsStorage(cfg, 'montages', lot);
          if (resultat.ok) {
            fichiersSupprimes += lot.length;
          } else if (!premiereErreur) {
            premiereErreur = resultat.erreur;
          }
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCE }, travailleur));
    return res.status(200).json({
      ok: true, dossiers: dossiers.length, fichiers: fichiersSupprimes, dossiersVides,
      erreur: premiereErreur || undefined
    });
  } catch (e) {
    return res.status(502).json({ ok: false, error: { message: e.message || 'inconnue' } });
  }
}

// Lecture seule : nombre de vidéos finales (`rendus/`) actuellement dans le
// Storage, pour afficher un chiffre avant de proposer le bouton destructeur.
async function nettoyageRendusEtat(res, cfg) {
  try {
    const fichiers = await listerFichiersDossier(cfg, MONTAGE_STORAGE_DOSSIER_CONSERVE);
    return res.status(200).json({ ok: true, fichiers: fichiers.length });
  } catch (e) {
    return res.status(502).json({ ok: false, error: { message: e.message || 'inconnue' } });
  }
}

// Purge des VIDÉOS FINALES elles-mêmes (retour propriétaire, 27/09 : demandé
// explicitement après le nettoyage des assets sources, pour vider le passif
// en une fois pendant la crise de quota). Contrairement à
// nettoyageStockagePurger ci-dessus, qui épargne toujours `rendus/`, cette
// action-ci supprime SANS EXCEPTION - y compris une vidéo qu'un abonné n'a
// pas encore téléchargée. C'est pour ça que c'est une action séparée,
// jamais mélangée avec la précédente, avec sa propre confirmation explicite
// côté client (voir js/admin.js) : ce n'est PAS la même gravité.
//
// Vide aussi `montages_video` en entier : chaque ligne de cette table pointe
// exactement vers un fichier de `rendus/` (voir supabase/montages_video.sql),
// donc une fois `rendus/` vidé, toutes ses lignes sont mortes - les laisser
// ferait apparaître des liens cassés dans Mes générations.
async function nettoyageRendusPurger(res, cfg) {
  try {
    const fichiers = await listerFichiersDossier(cfg, MONTAGE_STORAGE_DOSSIER_CONSERVE);
    let fichiersSupprimes = 0;
    let erreur;
    for (let i = 0; i < fichiers.length; i += 200) {
      const lot = fichiers.slice(i, i + 200);
      const resultat = await retirerObjetsStorage(cfg, 'montages', lot);
      if (resultat.ok) fichiersSupprimes += lot.length;
      else if (!erreur) erreur = resultat.erreur;
    }
    // Best-effort, jamais bloquant pour la réponse : une ligne orpheline qui
    // survivrait à un échec réseau ici sera simplement retirée plus tard par
    // le cron de purge à 3 jours (api/cron-nettoyage-montages.js).
    fetch(cfg.url + '/rest/v1/montages_video?id=gt.0', {
      method: 'DELETE', headers: { ...entetes(cfg.key), Prefer: 'return=minimal' }
    }).catch(() => {});
    return res.status(200).json({ ok: true, fichiers: fichiersSupprimes, erreur });
  } catch (e) {
    return res.status(502).json({ ok: false, error: { message: e.message || 'inconnue' } });
  }
}

// ═══ ADMIN STATS (voir l'ancien api/admin-stats.js) ═══

async function handleAdminStats(req, res, cfg, body) {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'Méthode non autorisée' } });

  const droits = await resoudreDroits(body?.code_acces);
  if (!droits.isAdmin) {
    return res.status(403).json({ error: { message: 'Réservé au fondateur', code: 'ACCES_REFUSE' } });
  }

  // Nettoyage ponctuel du stockage (retour propriétaire, 27/09 : quota
  // Supabase dépassé, 134% du plan gratuit). Purge les assets SOURCES d'un
  // montage (images, voix off, musique - un dossier par montage,
  // `<id>/<fichier>`) accumulés avant que le nettoyage automatique
  // (render-service/server.js, nettoyerAssetsIntermediaires) n'existe.
  // Ne touche JAMAIS le dossier `rendus/` (vidéos finales, régies par leur
  // propre règle - téléchargement ou 3 jours, voir
  // api/cron-nettoyage-montages.js) : demandé explicitement pour les seuls
  // assets sources, jamais pour les vidéos.
  if (body?.action === 'stockage-montages-etat') return await nettoyageStockageEtat(res, cfg);
  if (body?.action === 'stockage-montages-purger') return await nettoyageStockagePurger(res, cfg);
  if (body?.action === 'stockage-rendus-etat') return await nettoyageRendusEtat(res, cfg);
  if (body?.action === 'stockage-rendus-purger') return await nettoyageRendusPurger(res, cfg);

  // Paiement en ligne SasPay, TEST FONDATEUR (carte « Paiement SasPay » du
  // Tableau de bord, js/admin-paiement.js). Réservé à l'admin comme tout
  // handleAdminStats : rien n'est encore ouvert aux créateurs. Dans cette
  // fonction-ci et non dans un nouveau fichier : Vercel Hobby plafonne à 12.
  // La clé SasPay (SASPAY_SECRET_KEY) ne quitte jamais le serveur.
  if (body?.action === 'paiement-etat') {
    const sp = configSaspay();
    const mode = !sp ? null : (sp.test ? 'test' : 'live');
    return res.status(200).json({ ok: true, configure: !!sp, mode, desactive: configSaspayUtilisable().erreur === 'paiement_desactive' });
  }
  // Réseaux et frais du compte SasPay (GET /pricing/my-rates/), tels que
  // SasPay les renvoie, bornés en taille. Lecture seule, aucune clé renvoyée.
  if (body?.action === 'paiement-reseaux') {
    // Une lecture à la fois (partie = pays | tarifs | doc), appelées séparément
    // par la carte : une réponse lente ou en échec n'empêche jamais les autres
    // de s'afficher, et aucune ne peut dépasser le délai de la fonction.
    try {
      const utilisable = configSaspayUtilisable();
      if (utilisable.erreur) return res.status(200).json({ ok: false, erreur: utilisable.erreur });
      const partie = String(body.partie || '');
      let titre, rep, extraire;
      if (partie === 'pays') { titre = 'Pays et réseaux pris en charge (GET /countries/)'; rep = await lirePays(utilisable.cfg); extraire = r => r.data; }
      else if (partie === 'tarifs') { titre = 'Réseaux, frais et codes OTP de ton compte (GET /pricing/my-rates/)'; rep = await lireTarifs(utilisable.cfg); extraire = r => r.data; }
      else if (partie === 'doc') { titre = 'Champs du paiement direct et du code SMS (documentation officielle)'; rep = await lireDocumentation(); extraire = r => ({ paiement_direct: r.softpay, reponse_a_la_creation: r.reponseCreation, reponse_a_la_verification: r.reponseVerification, confirmation_du_code_sms: r.confirmerOtp, forme_pays: r.pays, forme_tarifs: r.tarifs }); }
      else return res.status(400).json({ ok: false, erreur: 'partie_inconnue' });
      const texte = rep.ok ? JSON.stringify(extraire(rep), null, 1) : 'Indisponible : ' + (rep.erreur || 'inconnu');
      return res.status(200).json({ ok: true, section: { titre, texte: texte.slice(0, 30000), tronque: texte.length > 30000 } });
    } catch (e) {
      return res.status(200).json({ ok: false, erreur: 'indisponible', detail: String((e && e.message) || e).slice(0, 160) });
    }
  }
  if (body?.action === 'paiement-creer' || body?.action === 'paiement-statut') {
    const utilisable = configSaspayUtilisable();
    if (utilisable.erreur) return res.status(200).json({ ok: false, erreur: utilisable.erreur });
    const sp = utilisable.cfg;
    try {
      let rep;
      if (body.action === 'paiement-creer') {
        const catalogue = await catalogueDePaiement(sp);
        rep = catalogue ? await creerPaiement(cfg, sp, { ...body, catalogue }) : { ok: false, erreur: 'paiement_indisponible' };
      } else {
        rep = await verifierEtActiver(cfg, sp, body.id);
      }
      return res.status(200).json(rep);
    } catch (e) {
      return res.status(200).json({ ok: false, erreur: 'indisponible' });
    }
  }

  // Bascule actif/inactif d'un code depuis le tableau de bord (interrupteur
  // par ligne, voir toggleActifAbonneAdmin, js/admin.js). Jamais pour le
  // fondateur/VIP : ces codes ne vivent pas dans cette table.
  if (body?.action === 'toggle-actif') {
    // ilike (et non eq) : certains codes en base ne sont pas stockés en
    // majuscules (ex. codes créés à la main dans Supabase avant l'ajout du
    // générateur automatique, comme "Tiktok-F18"). Un eq.MAJUSCULE sur un
    // code réellement mixte-casse ne matche aucune ligne, échoue en
    // silence (Prefer: return=minimal renvoie 200 même sur 0 ligne
    // affectée) et laisse l'UI mentir sur l'état réel de l'abonné.
    const cible = String(body?.code || '').trim();
    if (!cible) return res.status(400).json({ error: { message: 'Code manquant' } });
    try {
      const r = await fetch(
        cfg.url + '/rest/v1/abonnes?code=ilike.' + encodeURIComponent(cible),
        { method: 'PATCH', headers: { ...entetes(cfg.key), Prefer: 'return=minimal' }, body: JSON.stringify({ actif: !!body?.actif }) }
      );
      if (!r.ok) throw new Error('maj échouée (' + r.status + ')');
      return res.status(200).json({ ok: true, code: cible, actif: !!body?.actif });
    } catch (e) {
      return res.status(200).json({ indisponible: true });
    }
  }

  // Suppression DÉFINITIVE d'un code désactivé (retour propriétaire : "je
  // dois le faire moi-même dans Supabase ?", voir supprimerAbonneAdmin,
  // js/admin.js). Garde-fou volontaire : la clause &actif=eq.false dans la
  // requête elle-même fait qu'un code encore actif ne peut JAMAIS être
  // supprimé par cette route, même appelée directement sans passer par le
  // bouton (qui ne l'affiche que pour les codes déjà désactivés) ; 0 ligne
  // supprimée dans ce cas, jamais une erreur qui laisserait croire à une
  // suppression partielle.
  // ── RENOUVELLEMENT D'UN ABONNEMENT ──
  // Tant que le paiement passe par WhatsApp et Mobile Money, le fondateur
  // encaisse à la main : il lui restait à rouvrir Supabase pour repousser la
  // date, ce qui veut dire quitter l'app, chercher la bonne ligne, et taper
  // une date au bon format. Sur un téléphone, personne ne le fait deux fois.
  //
  // À PARTIR DE QUELLE DATE, et c'est LA question de ce bloc :
  //   * abonnement encore valide → on repart de SA date de fin. Renouveler
  //     trois jours avant l'échéance ne doit pas faire perdre ces trois jours
  //     déjà payés.
  //   * abonnement déjà expiré → on repart d'AUJOURD'HUI. Repartir d'une date
  //     passée offrirait un mois déjà écoulé, donc quelques jours seulement.
  // Autrement dit : max(aujourd'hui, expire_le) + 30 jours.
  //
  // RÉACTIVE le code au passage : renouveler un abonné désactivé sans le
  // réactiver donnerait une date valide sur un compte qui refuse encore
  // l'accès, et le fondateur ne comprendrait pas pourquoi son abonné à jour
  // reste bloqué.
  //
  // JAMAIS SUR UN CODE JETON : un jeton n'est pas un abonnement, il n'a pas
  // de date de fin (expire_le null à la création). Repousser une date sur lui
  // n'aurait aucun effet et laisserait croire qu'un renouvellement a eu lieu.
  if (body?.action === 'renouveler-abonne') {
    const cible = String(body?.code || '').trim();
    if (!cible) return res.status(400).json({ error: { message: 'Code manquant' } });
    const mois = Math.min(Math.max(parseInt(body?.mois, 10) || 1, 1), 12);
    try {
      // ilike, même raison que toggle-actif : un code stocké en casse mixte
      // ne matche jamais un eq.MAJUSCULE et la mise à jour échouerait en
      // silence, en laissant l'écran annoncer un renouvellement fantôme.
      const rLire = await fetch(
        cfg.url + '/rest/v1/abonnes?code=ilike.' + encodeURIComponent(cible) + '&select=code,plan,expire_le',
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rows = await rLire.json().catch(() => []);
      const ligne = Array.isArray(rows) ? rows[0] : null;
      if (!ligne) return res.status(200).json({ ok: false, erreur: 'code_introuvable' });
      if (String(ligne.plan || '').toLowerCase() === 'jeton') {
        return res.status(200).json({ ok: false, erreur: 'plan_jeton' });
      }

      const auj = new Date(); auj.setHours(0, 0, 0, 0);
      const finActuelle = ligne.expire_le ? new Date(ligne.expire_le + 'T00:00:00') : null;
      const depart = (finActuelle && !isNaN(finActuelle.getTime()) && finActuelle > auj) ? finActuelle : auj;
      const nouvelle = new Date(depart.getTime() + mois * 30 * 24 * 3600 * 1000);
      const expireLe = nouvelle.toISOString().split('T')[0];

      const rMaj = await fetch(cfg.url + '/rest/v1/abonnes?code=ilike.' + encodeURIComponent(cible), {
        method: 'PATCH',
        headers: { ...entetes(cfg.key), Prefer: 'return=minimal' },
        body: JSON.stringify({ expire_le: expireLe, actif: true })
      });
      if (!rMaj.ok) throw new Error('maj échouée (' + rMaj.status + ')');
      return res.status(200).json({ ok: true, code: ligne.code, expireLe, mois, plan: ligne.plan });
    } catch (e) {
      return res.status(200).json({ indisponible: true });
    }
  }

  if (body?.action === 'supprimer-abonne') {
    // ilike, même raison que toggle-actif ci-dessus : un code stocké en
    // casse mixte (ex. "Tiktok-F18") ne matche jamais un eq.MAJUSCULE, donc
    // la suppression échoue toujours avec "rien_a_supprimer" pour ces codes.
    const cible = String(body?.code || '').trim();
    if (!cible) return res.status(400).json({ error: { message: 'Code manquant' } });
    try {
      const r = await fetch(
        cfg.url + '/rest/v1/abonnes?code=ilike.' + encodeURIComponent(cible) + '&actif=eq.false',
        { method: 'DELETE', headers: { ...entetes(cfg.key), Prefer: 'return=representation' } }
      );
      if (!r.ok) throw new Error('suppression échouée (' + r.status + ')');
      const supprimees = await r.json().catch(() => []);
      if (!Array.isArray(supprimees) || !supprimees.length) {
        return res.status(200).json({ ok: false, erreur: 'rien_a_supprimer' });
      }
      return res.status(200).json({ ok: true, code: cible });
    } catch (e) {
      return res.status(200).json({ indisponible: true });
    }
  }

  // Détail des générations par mode POUR UN CODE PRÉCIS (clic sur un code
  // dans la liste, voir toggleGenerationsParCode, js/admin.js). Toutes
  // périodes confondues (contrairement à la carte globale "Générations par
  // mode", limitée à 30 jours) : pour un seul abonné, le total depuis
  // toujours est plus parlant qu'une fenêtre glissante.
  if (body?.action === 'generations-par-code') {
    // ilike, même raison que toggle-actif/supprimer-abonne : un code en
    // casse mixte ne doit pas se voir afficher "0 génération" juste parce
    // que le filtre force une casse différente de celle stockée.
    const cible = String(body?.code || '').trim();
    if (!cible) return res.status(400).json({ error: { message: 'Code manquant' } });
    try {
      const r = await fetch(
        cfg.url + '/rest/v1/generations?select=mode&code_acces=ilike.' + encodeURIComponent(cible),
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rows = await r.json().catch(() => []);
      const parMode = {};
      (Array.isArray(rows) ? rows : []).forEach(row => { const m = row.mode || 'autre'; parMode[m] = (parMode[m] || 0) + 1; });
      return res.status(200).json({ parMode });
    } catch (e) {
      return res.status(200).json({ indisponible: true });
    }
  }

  // Création d'un nouvel abonné Creator/Pro, OU vente de jetons à l'unité
  // (nouveau code ou ajout sur un code existant), depuis le tableau de bord
  // (voir creerAbonneAdmin, js/admin.js). Format du code identique à celui
  // créé à la main aujourd'hui : PRÉNOM + 4 caractères (lettre, chiffre,
  // lettre, chiffre, ex. A3M8, voir prenomDepuisCode, js/recommandations.js,
  // qui s'appuie sur cette convention pour retrouver le prénom à l'affichage).
  // Creator/Pro expire dans 30 jours par défaut (abonnement mensuel), modifiable
  // ensuite dans Supabase si besoin.
  if (body?.action === 'creer-abonne') {
    const plan = String(body?.plan || '').trim().toLowerCase();
    if (plan !== 'creator' && plan !== 'pro' && plan !== 'jeton') return res.status(400).json({ error: { message: 'Plan invalide' } });
    // Même alphabet que LETTRES dans prenomDepuisCode (js/recommandations.js) :
    // lettres accentuées comprises, tout le reste filtré.
    const genererCode = (prenomBrut) => {
      const prenom = String(prenomBrut || '').trim().toUpperCase().replace(/[^A-ZÀÂÄÉÈÊËÏÎÔÖÙÛÜŸÇ]/g, '');
      if (!prenom) return null;
      const LETTRES_SUFFIXE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      const CHIFFRES_SUFFIXE = '0123456789';
      const lettreAlea = () => LETTRES_SUFFIXE[Math.floor(Math.random() * LETTRES_SUFFIXE.length)];
      const chiffreAlea = () => CHIFFRES_SUFFIXE[Math.floor(Math.random() * CHIFFRES_SUFFIXE.length)];
      return prenom + lettreAlea() + chiffreAlea() + lettreAlea() + chiffreAlea();
    };

    if (plan === 'jeton') {
      // Achat de jetons à l'unité (voir PACKS_AUDIT, js/abonnement.js : 1/2/3
      // jetons, réglé manuellement par le fondateur après paiement WhatsApp).
      // Plafonné large (50) : simple garde-fou contre une saisie erronée,
      // pas une vraie limite métier.
      const qte = Math.min(50, Math.max(1, parseInt(body?.qte, 10) || 1));
      const codeExistant = String(body?.codeExistant || '').trim().toUpperCase();

      if (codeExistant) {
        // Abonné Creator/Pro (ou déjà jeton) qui achète des jetons en plus :
        // ADDITIONNÉS sur SA MÊME ligne, jamais une seconde ligne "jeton"
        // séparée pour ce code. Une deuxième ligne rendrait le solde
        // silencieusement invisible : resoudreDroits/verify-code.js lisent
        // `abonnes?code=eq....` SANS tri explicite et ne gardent que la
        // première ligne renvoyée (rows[0]) ; si la ligne Creator/Pro (jetons
        // à 0) sortait en premier, le jeton acheté ne serait jamais vu. Une
        // seule ligne par code élimine ce risque à la racine.
        try {
          // ilike : le fondateur tape ce code à la main, casse au clavier
          // non garantie, et un code stocké en casse mixte (ex.
          // "Tiktok-F18") ne doit pas ressortir "code_introuvable" pour ça.
          const rLire = await fetch(
            cfg.url + '/rest/v1/abonnes?code=ilike.' + encodeURIComponent(codeExistant) + '&select=jetons_audit',
            { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
          );
          const rows = await rLire.json().catch(() => []);
          if (!Array.isArray(rows) || !rows.length) return res.status(200).json({ ok: false, erreur: 'code_introuvable' });
          const total = (parseInt(rows[0].jetons_audit, 10) || 0) + qte;
          const rMaj = await fetch(cfg.url + '/rest/v1/abonnes?code=ilike.' + encodeURIComponent(codeExistant), {
            method: 'PATCH',
            headers: { ...entetes(cfg.key), Prefer: 'return=minimal' },
            body: JSON.stringify({ jetons_audit: total })
          });
          if (!rMaj.ok) throw new Error('mise à jour échouée (' + rMaj.status + ')');
          return res.status(200).json({ ok: true, code: codeExistant, plan: 'jeton', jetons: total, existant: true });
        } catch (e) {
          return res.status(200).json({ indisponible: true });
        }
      }

      // Nouveau code jeton (visiteur non-abonné) : SANS expire_le, un jeton
      // se consomme à l'usage, il n'expire jamais par la date (voir
      // verify-code.js/resoudreDroits, qui refuseraient sinon l'accès à un
      // jeton payé mais pas encore utilisé après 30 jours).
      const code = genererCode(body?.prenom);
      if (!code) return res.status(400).json({ error: { message: 'Prénom invalide' } });
      try {
        const r = await fetch(cfg.url + '/rest/v1/abonnes', {
          method: 'POST',
          headers: { ...entetes(cfg.key), Prefer: 'return=minimal' },
          body: JSON.stringify({ code, plan: 'jeton', actif: true, expire_le: null, jetons_audit: qte })
        });
        if (!r.ok) throw new Error('création échouée (' + r.status + ')');
        return res.status(200).json({ ok: true, code, plan: 'jeton', jetons: qte });
      } catch (e) {
        return res.status(200).json({ indisponible: true });
      }
    }

    // plan === 'creator' | 'pro' (comportement inchangé) : expire dans 30
    // jours par défaut (abonnement mensuel), modifiable ensuite dans
    // Supabase si besoin. Format du code : PRÉNOM + 4 caractères (lettre,
    // chiffre, lettre, chiffre, ex. A3M8, voir prenomDepuisCode,
    // js/recommandations.js, qui s'appuie sur cette convention).
    const code = genererCode(body?.prenom);
    if (!code) return res.status(400).json({ error: { message: 'Prénom invalide' } });
    const expireLe = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0];
    try {
      const r = await fetch(cfg.url + '/rest/v1/abonnes', {
        method: 'POST',
        headers: { ...entetes(cfg.key), Prefer: 'return=minimal' },
        body: JSON.stringify({ code, plan, actif: true, expire_le: expireLe, jetons_audit: 0 })
      });
      if (!r.ok) throw new Error('création échouée (' + r.status + ')');
      return res.status(200).json({ ok: true, code, plan, expireLe });
    } catch (e) {
      return res.status(200).json({ indisponible: true });
    }
  }

  try {
    // Le fondateur ne devrait normalement jamais avoir de ligne dans
    // `abonnes` (voir commentaire plus bas), mais un compte fondateur créé
    // avant la mise en place de CODE_ADMIN peut très bien en avoir gardé
    // une, ce que l'UI sait déjà afficher à part (ligne "Fondateur"
    // verrouillée, voir estFondateur, js/admin.js). Cette ligne reste dans
    // `listeCodes`/`codes` pour cet affichage, mais est exclue des
    // COMPTAGES ci-dessous (ilike, insensible à la casse, même raison que
    // toggle-actif/supprimer-abonne plus haut) : sinon "Abonnés actifs" et
    // la répartition par plan comptent le fondateur comme un abonné, même
    // quand il n'y a encore aucun vrai abonné.
    const codeFondateur = (process.env.CODE_ADMIN || '').trim().toUpperCase();
    const filtreSansFondateur = codeFondateur ? '&code=not.ilike.' + encodeURIComponent(codeFondateur) : '';
    const entetesCompte = { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key, Prefer: 'count=exact' };
    const compter = async (filtre) => {
      const r = await fetch(cfg.url + '/rest/v1/abonnes?select=code' + filtre + filtreSansFondateur, { method: 'HEAD', headers: entetesCompte });
      const c = r.headers.get('content-range');
      return c ? parseInt(c.split('/')[1], 10) || 0 : 0;
    };
    // Liste détaillée des codes (pour le détail dépliable de la carte
    // "Abonnés actifs", voir chargerCarteAbonnes/toggleListeAbonnesAdmin,
    // js/admin.js) : ne contient jamais le fondateur/VIP, ces codes vivent
    // en variables d'environnement (CODE_ADMIN/CODES_ILLIMITES/
    // CODES_SECOURS, voir api/verify-code.js), jamais dans cette table.
    // PAS filtrée sur le fondateur (contrairement aux comptages ci-dessus) :
    // si une ligne fondateur existe quand même, l'UI a besoin de la voir
    // pour l'afficher à part (estFondateur), jamais pour la compter.
    const listeCodes = fetch(
      cfg.url + '/rest/v1/abonnes?select=code,plan,actif,expire_le&order=code.asc',
      { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
    ).then(r => r.json()).catch(() => []);

    const [total, actifs, creator, pro, codes] = await Promise.all([
      compter(''), compter('&actif=eq.true'), compter('&actif=eq.true&plan=eq.creator'), compter('&actif=eq.true&plan=eq.pro'), listeCodes
    ]);

    // parModePlan : mêmes générations, scindées par plan (Fondateur/Pro/
    // Creator/Non-abonné) pour repérer ce qui pousse réellement à l'upgrade
    // (voir carteModesAdmin, js/admin.js). `code_acces` recroisé avec la
    // liste `codes` déjà chargée ci-dessus (même Promise.all), pas de
    // requête supplémentaire pour ça. Fondateur identifié via CODE_ADMIN
    // (jamais dans la table `abonnes`, voir verify-code.js). Jeton/VIP (un
    // code EXISTE mais ne correspond à aucun plan Pro/Creator reconnu, ex.
    // code désactivé/expiré) ne rentrent dans aucun des quatre compteurs,
    // hors du périmètre de cette comparaison.
    //
    // Retour propriétaire (bug réel : une analyse sommaire faite sans code
    // n'apparaissait dans AUCUNE colonne, pas même Non-abonné) : un
    // non-abonné n'envoie JAMAIS un code_acces vide. getUserRef() (js/api.js)
    // renvoie toujours anon_<horodatage>_<aléa> pour quiconque n'a pas de
    // code, y compris les non-abonnés (voir aussi handlePresence, plus haut
    // dans ce fichier, même identifiant). Un code_acces vide ne se produit
    // donc jamais en pratique ; en le testant seul, ces générations
    // tombaient dans le `planParCode[...]` non trouvé juste en dessous,
    // c'est-à-dire nulle part.
    let parMode = {};
    // "autre" ajouté après un bug signalé par le propriétaire : une génération
    // faite avec un compte Creator n'apparaissait dans AUCUNE colonne. Toute
    // ligne non attribuée tombait jusque-là dans le vide, en silence, et le
    // tableau prétendait quand même répertorier tout le monde. Elle a
    // désormais une colonne, donc la somme des colonnes vaut toujours le
    // total (verrouillé par un test).
    let parModePlan = { fondateur: {}, pro: {}, creator: {}, nonAbonne: {}, autre: {} };
    const derniereGenParCode = {};
    try {
      const depuis30 = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
      const rModes = await fetch(
        cfg.url + '/rest/v1/generations?select=mode,code_acces,cree_le&cree_le=gte.' + encodeURIComponent(depuis30),
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rows = await rModes.json().catch(() => []);
      // Clé en MAJUSCULES des deux côtés (retour propriétaire, même famille
      // de bug que Non-abonné ci-dessous) : un code d'abonné stocké en casse
      // mixte dans `abonnes` (ex. "Tiktok-F18", cas déjà connu, voir
      // toggle-actif/supprimer-abonne/generations-par-code plus haut, tous
      // en ilike pour cette raison) ne matchait jamais r.code_acces, TOUJOURS
      // en majuscules côté client (voir auth.js, .toUpperCase() avant
      // d'enregistrer scriptura_code). Sans normaliser ici aussi, ces
      // générations disparaissaient silencieusement du tableau, ni Creator/
      // Pro ni Non-abonné.
      // NORMALISATION DES DEUX CÔTÉS, code ET plan.
      //
      // BUG SIGNALÉ PAR LE PROPRIÉTAIRE : « je viens de faire une génération
      // avec un compte creator et ça n'est pas marqué dans creator ». Le code
      // était déjà normalisé (correctif précédent, casse mixte dans
      // `abonnes`), mais PAS LE PLAN : il était recopié brut, puis comparé
      // strictement à 'creator'/'pro' plus bas. Un plan enregistré "Creator",
      // "CREATOR" ou "creator " (espace en trop, ligne créée à la main dans
      // Supabase) ne matchait donc rien, et toutes les générations de cet
      // abonné disparaissaient du tableau. api/verify-code.js normalise déjà
      // ce même champ avec .trim().toLowerCase() pour cette raison exacte :
      // c'est ici qu'on avait oublié de le faire.
      //
      // Le trim est ajouté aussi sur le CODE, des deux côtés : un espace
      // final invisible dans `abonnes` produirait exactement le même
      // effacement silencieux.
      const cleCode = (v) => String(v == null ? '' : v).trim().toUpperCase();
      const clePlan = (v) => String(v == null ? '' : v).trim().toLowerCase();
      const planParCode = {};
      (Array.isArray(codes) ? codes : []).forEach(c => { planParCode[cleCode(c.code)] = clePlan(c.plan); });
      (Array.isArray(rows) ? rows : []).forEach(r => {
        const m = r.mode || 'autre';
        parMode[m] = (parMode[m] || 0) + 1;
        // Dernière génération par code, tirée de CETTE requête, sans appel
        // supplémentaire : sert à dire depuis COMBIEN de temps un abonné est
        // inactif, au lieu du "14 j" écrit en dur qui mentait pour tout le
        // monde (voir carteInactifsAdmin, js/admin.js).
        const cle = cleCode(r.code_acces);
        if (cle && r.cree_le && (!derniereGenParCode[cle] || r.cree_le > derniereGenParCode[cle])) {
          derniereGenParCode[cle] = r.cree_le;
        }
        if (codeFondateur && cle === codeFondateur) {
          parModePlan.fondateur[m] = (parModePlan.fondateur[m] || 0) + 1;
          return;
        }
        if (!r.code_acces || /^anon_/i.test(String(r.code_acces).trim())) {
          parModePlan.nonAbonne[m] = (parModePlan.nonAbonne[m] || 0) + 1;
          return;
        }
        const plan = planParCode[cle];
        if (plan === 'creator' || plan === 'pro') {
          parModePlan[plan][m] = (parModePlan[plan][m] || 0) + 1;
          return;
        }
        // Tout le reste : jeton, code désactivé ou expiré, code introuvable
        // dans `abonnes`. Ces lignes existent, elles ont été générées par
        // quelqu'un, elles doivent donc se VOIR. Les laisser tomber dans le
        // vide, c'est ce qui a fait croire au propriétaire que le tableau ne
        // comptait pas ses abonnés.
        parModePlan.autre[m] = (parModePlan.autre[m] || 0) + 1;
      });
    } catch (e) { /* section optionnelle, ne bloque pas le reste des stats */ }

    // Codes ayant généré quelque chose dans les 14 derniers jours (voir
    // carteInactifsAdmin, js/admin.js) : sert à repérer les abonnés qui ont
    // arrêté d'utiliser l'app sans se désabonner.
    let codesActifsRecents = [];
    try {
      const depuis14 = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
      const rActifs = await fetch(
        cfg.url + '/rest/v1/generations?select=code_acces&cree_le=gte.' + encodeURIComponent(depuis14),
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rowsActifs = await rActifs.json().catch(() => []);
      const set = new Set();
      (Array.isArray(rowsActifs) ? rowsActifs : []).forEach(r => { if (r.code_acces) set.add(r.code_acces); });
      codesActifsRecents = Array.from(set);
    } catch (e) { /* section optionnelle, ne bloque pas le reste des stats */ }

    // DERNIÈRE ACTIVITÉ RÉELLE DE CHAQUE ABONNÉ.
    //
    // Bug signalé par le propriétaire, capture à l'appui : un abonné
    // CONNECTÉ à cet instant était affiché « Inactif depuis 14 j ». Deux
    // causes, toutes les deux corrigées ici et dans carteInactifsAdmin :
    //  1. « inactif » ne regardait QUE les générations. Ouvrir l'app, la
    //     parcourir, lire ses anciennes générations : rien de tout ça ne
    //     comptait. Or la table `presence` sait exactement quand chacun
    //     était là pour la dernière fois (voir handlePresence plus bas).
    //  2. la durée « 14 j » était écrite en dur dans le libellé, la même
    //     pour tout le monde, y compris un abonné inscrit la veille.
    //
    // On croise donc les deux sources et on renvoie une VRAIE date par code.
    // Lue avec le service_role (voir cfg, déjà résolu par l'appelant) depuis
    // l'audit A19 : la RLS anon de `presence` est désormais fermée (voir
    // supabase/presence_rls.sql), cette route reste protégée en amont par
    // droits.isAdmin (vérifié plus haut dans cette même fonction).
    const derniereActiviteParCode = Object.assign({}, derniereGenParCode);
    try {
      const rPresence = await fetch(
        cfg.url + '/rest/v1/presence?select=ref,derniere_activite&abonne=eq.true',
        { headers: entetes(cfg.key) }
      );
      const rowsPresence = await rPresence.json().catch(() => []);
      (Array.isArray(rowsPresence) ? rowsPresence : []).forEach(r => {
        const cle = String(r.ref || '').toUpperCase();
        if (!cle || !r.derniere_activite) return;
        if (!derniereActiviteParCode[cle] || r.derniere_activite > derniereActiviteParCode[cle]) {
          derniereActiviteParCode[cle] = r.derniere_activite;
        }
      });
    } catch (e) { /* la présence est un confort, jamais un bloquant */ }

    // Échecs de génération des 7 derniers jours (voir carteErreursAdmin,
    // js/admin.js, et le journal côté client dans callAI, js/api.js).
    // Table optionnelle (supabase/erreurs_generation.sql, à exécuter par le
    // propriétaire) : reste à 0 tant qu'elle n'existe pas, dégradation
    // silencieuse comme le reste de cette route.
    //
    // mode=neq.quota-degrade : retour propriétaire, ce mode (panne RPC
    // consommer_usage/decrementer_jeton, voir journaliserPanneRpc dans
    // api/_lib/acces.js) noyait la carte pendant l'incident. L'ÉCRITURE de
    // l'alerte reste intacte (elle sert de trace côté base si besoin de
    // creuser plus tard) : seul l'AFFICHAGE ici est filtré, pas la
    // détection. Retirer ce filtre suffira à la faire réapparaître le jour
    // où on voudra la surveiller à nouveau.
    let erreursParMode = {};
    let erreursTotal = 0;
    try {
      const depuis7 = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
      const rErr = await fetch(
        cfg.url + '/rest/v1/erreurs_generation?select=mode&cree_le=gte.' + encodeURIComponent(depuis7) + '&mode=neq.quota-degrade',
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rowsErr = await rErr.json().catch(() => []);
      (Array.isArray(rowsErr) ? rowsErr : []).forEach(r => { const m = r.mode || 'autre'; erreursParMode[m] = (erreursParMode[m] || 0) + 1; erreursTotal++; });
    } catch (e) { /* section optionnelle, ne bloque pas le reste des stats */ }

    // Détail brut de chaque échec (voir toggleDetailErreursMode,
    // js/admin.js) : le fondateur peut cliquer un mode dans la carte pour
    // voir ce qui s'est réellement passé, pas seulement un compte. Requête
    // SÉPARÉE de celle ci-dessus (qui doit rester exhaustive pour un total
    // exact) : celle-ci est limitée aux 50 plus récents, uniquement pour
    // l'affichage du détail, jamais pour le comptage. Même filtre
    // quota-degrade qu'au-dessus, pour la même raison.
    let erreursRecentes = [];
    try {
      const depuis7 = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
      const rErrDetail = await fetch(
        cfg.url + '/rest/v1/erreurs_generation?select=mode,detail,code_acces,cree_le&cree_le=gte.' + encodeURIComponent(depuis7) + '&mode=neq.quota-degrade&order=cree_le.desc&limit=50',
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rowsErrDetail = await rErrDetail.json().catch(() => []);
      erreursRecentes = Array.isArray(rowsErrDetail) ? rowsErrDetail : [];
    } catch (e) { /* section optionnelle, ne bloque pas le reste des stats */ }

    // Passes de perfectionnement des 14 derniers jours (voir
    // cartePassesAdmin, js/admin.js, et passes_generation.sql). Fenêtre plus
    // large que celle des échecs : on cherche une TENDANCE d'usage, pas un
    // incident, et il faut assez de générations pour que les pourcentages
    // veuillent dire quelque chose. Table optionnelle, comme le reste de cette
    // route : absente, la carte ne s'affiche simplement pas.
    let passes = [];
    try {
      const depuis14 = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
      const rPasses = await fetch(
        cfg.url + '/rest/v1/passes_generation?select=mode,duree_cible,mots_final,dans_cible,corrections_duree,critiques,revisions,second_brouillon&cree_le=gte.' + encodeURIComponent(depuis14) + '&order=cree_le.desc&limit=500',
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rowsPasses = await rPasses.json().catch(() => []);
      passes = Array.isArray(rowsPasses) ? rowsPasses : [];
    } catch (e) { /* section optionnelle, ne bloque pas le reste des stats */ }

    // Vidéos réellement montées sur 30 jours (voir carteMontagesAdmin,
    // js/admin.js, et supabase/montages_rendus.sql). Même fenêtre que
    // `parMode` : le montage est un usage occasionnel, une semaine ne
    // dirait rien. Table optionnelle comme le reste de cette route :
    // absente, la carte ne s'affiche simplement pas.
    let montages = [];
    try {
      const depuis30 = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
      const rMontages = await fetch(
        cfg.url + '/rest/v1/montages_rendus?select=plan,nb_plans,duree_video_s,duree_rendu_ms,format,sous_titres,musique,filigrane,cree_le&cree_le=gte.'
        + encodeURIComponent(depuis30) + '&order=cree_le.desc&limit=500',
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rowsMontages = await rMontages.json().catch(() => []);
      montages = Array.isArray(rowsMontages) ? rowsMontages : [];
    } catch (e) { /* section optionnelle, ne bloque pas le reste des stats */ }

    // ── CONSOMMATION RÉELLE D'IMAGES DU MOIS ──
    // Le quota d'images est un PLAFOND, pas une prévision. Décider de le
    // baisser (ou de remonter un prix) sans savoir ce qui est réellement
    // consommé, c'est arbitrer à l'aveugle : si un Pro génère 12 images sur
    // les 100 auxquelles il a droit, son coût réel est huit fois plus bas que
    // le pire cas, et raboter son quota ne ferait que l'agacer sans rien
    // économiser.
    //
    // Lu dans usage_serveur, la seule source qui compte vraiment (les tables
    // ouvertes au client ne peuvent pas servir de base à une décision de
    // tarif). Le format de `ref` est posé par cleUsage, api/_lib/acces.js :
    // usage_<CODE>_<mode>_<AAAA-MM>. Il est décodé ICI, côté serveur, parce
    // que c'est le serveur qui l'a construit : laisser le navigateur le
    // parser serait recopier la même convention à un deuxième endroit, et
    // les deux finiraient par diverger.
    let imagesUsage = [];
    try {
      const d = new Date();
      const moisCourant = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      const rUsage = await fetch(
        cfg.url + '/rest/v1/usage_serveur?select=ref,used&ref=like.' + encodeURIComponent('%Images_' + moisCourant) + '&limit=1000',
        { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
      );
      const rowsUsage = await rUsage.json().catch(() => []);
      const motif = new RegExp('^usage_(.+)_(montageImages|carrouselImages)_' + moisCourant + '$');
      imagesUsage = (Array.isArray(rowsUsage) ? rowsUsage : []).reduce((acc, r) => {
        const m = motif.exec(String(r && r.ref || ''));
        if (m && r.used > 0) acc.push({ code: m[1], mode: m[2], used: r.used });
        return acc;
      }, []);
    } catch (e) { /* section optionnelle, ne bloque pas le reste des stats */ }

    return res.status(200).json({
      total, actifs, creator, pro, parMode, parModePlan, codes: Array.isArray(codes) ? codes : [],
      codesActifsRecents, derniereActiviteParCode, erreursParMode, erreursTotal, erreursRecentes, passes, montages,
      imagesUsage
    });
  } catch (e) {
    return res.status(200).json({ indisponible: true });
  }
}

// ═══ PREUVE SOCIALE, MAIS VRAIE (voir js/preuve-sociale.js) ═══
//
// Remplace des notifications entièrement INVENTÉES : un compteur qui partait
// de 348 et montait tout seul dans le localStorage du visiteur, et des
// « Untel vient de s'abonner » tirés au hasard dans une liste de prénoms
// codée en dur. Pour un produit dont le premier pilier revendiqué est la
// crédibilité, c'était le risque le plus direct : n'importe qui ouvrant les
// outils de son navigateur le voyait en trente secondes.
//
// Route PUBLIQUE (la page d'accueil s'affiche sans code) : elle ne renvoie
// donc QUE des totaux. Jamais un prénom, jamais un code d'accès, jamais une
// ligne individuelle. Un total ne dit rien sur personne.
//
// Comptée par en-tête HTTP (HEAD + count=exact), comme la carte des abonnés
// du Tableau de bord : Supabase renvoie le nombre sans transférer une seule
// ligne, donc pas de coût qui grandirait avec le succès.
//
// Renvoie des ZÉROS plutôt qu'une erreur en cas de panne : le client sait
// alors qu'il n'a rien à afficher, et n'affiche rien. Une preuve sociale
// absente est infiniment moins grave qu'une preuve sociale fausse.
async function handlePreuveSociale(req, res) {
  const vide = { creatoursSemaine: 0, generationsSemaine: 0 };
  const cfg = config();
  if (!cfg) return res.status(200).json(vide);
  try {
    const depuis7 = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const r = await fetch(
      cfg.url + '/rest/v1/generations?select=code_acces&cree_le=gte.' + encodeURIComponent(depuis7),
      { headers: { apikey: cfg.key, Authorization: 'Bearer ' + cfg.key } }
    );
    if (!r.ok) return res.status(200).json(vide);
    const rows = await r.json().catch(() => []);
    if (!Array.isArray(rows)) return res.status(200).json(vide);
    // Créateurs DISTINCTS : un seul créateur très actif ne doit pas se
    // compter pour dix, ce serait retomber exactement dans le travers qu'on
    // corrige. Les identifiants servent uniquement à dédoublonner ici, et ne
    // ressortent jamais de cette fonction.
    const distincts = new Set();
    rows.forEach(l => { if (l && l.code_acces) distincts.add(String(l.code_acces)); });
    return res.status(200).json({
      creatoursSemaine: distincts.size,
      generationsSemaine: rows.length
    });
  } catch (e) {
    return res.status(200).json(vide);
  }
}

// ═══ PRÉSENCE (voir envoyerPresence, js/app.js) ═══
//
// AUDIT A19 : écrivait jusqu'ici avec la clé publishable, sur une RLS restée
// grande ouverte (`ref` == code d'accès de l'abonné, voir getUserRef,
// js/api.js) : n'importe qui pouvait lire directement Supabase avec cette
// même clé (publique par nécessité, présente dans le JS servi) et obtenir la
// liste des codes d'accès actuellement en ligne. La RLS est maintenant
// fermée à `anon` dans les deux sens (voir supabase/presence_rls.sql),
// l'écriture passe donc par le service_role comme le reste de ce fichier :
// le signal "je suis encore là" continue de fonctionner pour tout visiteur
// (abonné ou non), c'est la LECTURE directe côté client qui était le vrai
// problème (voir la route presence-admin plus bas, qui la remplace).
function detecterNavigateur(ua) {
  if (!ua || typeof ua !== 'string') return null;
  const mobile = /Mobi|Android|iPhone|iPad/i.test(ua);
  let nom = 'Autre';
  if (/EdgA|Edge|Edg\//i.test(ua)) nom = 'Edge';
  else if (/OPR|Opera/i.test(ua)) nom = 'Opera';
  else if (/(Chrome|CriOS)\//i.test(ua) && !/Chromium/i.test(ua)) nom = 'Chrome';
  else if (/FxiOS|Firefox/i.test(ua)) nom = 'Firefox';
  else if (/Safari/i.test(ua) && !/Chrome|CriOS|Chromium|Android/i.test(ua)) nom = 'Safari';
  return nom + (mobile ? ' mobile' : '');
}

async function handlePresence(req, res, body) {
  const ref = typeof body.ref === 'string' ? body.ref.trim().slice(0, 120) : '';
  if (!ref) return res.status(200).json({ ok: false });
  // Clé service_role (voir config(), en tête de fichier) : la RLS anon est
  // fermée depuis l'audit A19 (supabase/presence_rls.sql). Pas de clé
  // configurée = dégradation silencieuse, comme le reste de cette route
  // avant ce correctif (le signal de présence n'a jamais été garanti).
  const cfg = config();
  if (!cfg) return res.status(200).json({ ok: false });
  const paysEntete = req.headers['x-vercel-ip-country'];
  const pays = (Array.isArray(paysEntete) ? paysEntete[0] : paysEntete || '').toString().trim().slice(0, 8) || null;
  const uaEntete = req.headers['user-agent'];
  const navigateur = detecterNavigateur(Array.isArray(uaEntete) ? uaEntete[0] : uaEntete);
  try {
    const r = await fetch(cfg.url + '/rest/v1/presence?on_conflict=ref', {
      method: 'POST',
      headers: { ...entetes(cfg.key), Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ ref, derniere_activite: new Date().toISOString(), abonne: !!body.abonne, pays, navigateur }])
    });
    return res.status(200).json({ ok: r.ok });
  } catch (e) {
    return res.status(200).json({ ok: false });
  }
}

// ═══ PRÉSENCE, LECTURE ADMIN (audit A19) ═══
//
// Remplace TROIS accès directs `supabaseClient.from('presence')` faits par
// le navigateur du fondateur (chargerPresenceAdmin, compterNonAbonnesEnLigne,
// chargerDetailNonAbonnesAdmin, js/admin.js) : ils fonctionnaient tant que
// la RLS de `presence` restait ouverte à `anon`, exactement la faille que
// l'audit a nommée (n'importe qui, avec la même clé publique, pouvait faire
// la même requête sans jamais avoir été authentifié fondateur). Cette
// fermeture de RLS (supabase/presence_rls.sql) rend ces trois appels
// inopérants : cette route les remplace, authentifiée, et ne renvoie JAMAIS
// `ref` en clair (seulement un booléen "en ligne" par code déjà connu de
// l'appelant, ou des agrégats pays/navigateur sans identifiant).
const PRESENCE_ADMIN_SEUIL_MS = 2 * 60 * 1000; // même seuil que l'ancien code client
const PRESENCE_ADMIN_MAX_CODES = 500; // large : couvre tout abonné actif, borne un payload abusif

async function handlePresenceAdmin(req, res, body) {
  const droits = await resoudreDroits(body?.code_acces);
  if (!droits.isAdmin) {
    return res.status(403).json({ ok: false, error: { message: 'Réservé au fondateur', code: 'ACCES_REFUSE' } });
  }
  const cfg = config();
  if (!cfg) return res.status(200).json({ ok: false, indisponible: true });

  const action = body?.action || '';
  const seuilIso = new Date(Date.now() - PRESENCE_ADMIN_SEUIL_MS).toISOString();

  try {
    if (action === 'statuts') {
      // Remplace chargerPresenceAdmin : point vert/rouge par code, dans la
      // liste déjà dépliée par le fondateur. `codes` vient de
      // _codesAbonnesAdmin (déjà chargée via admin-stats, donc déjà
      // authentifiée) : cette route ne fait que dire, POUR CES CODES-LÀ,
      // s'ils sont en ligne — jamais une liste ouverte de tout ce qui existe.
      const codes = Array.isArray(body?.codes)
        ? body.codes.map(c => String(c || '').trim().toUpperCase()).filter(Boolean).slice(0, PRESENCE_ADMIN_MAX_CODES)
        : [];
      if (!codes.length) return res.status(200).json({ ok: true, parCode: {} });
      const filtreCodes = codes.map(c => encodeURIComponent(c)).join(',');
      const r = await fetch(
        cfg.url + '/rest/v1/presence?select=ref,derniere_activite&ref=in.(' + filtreCodes + ')',
        { headers: entetes(cfg.key) }
      );
      const rows = await r.json().catch(() => []);
      const parCode = {};
      (Array.isArray(rows) ? rows : []).forEach(row => {
        const cle = String(row.ref || '').toUpperCase();
        if (!cle) return;
        parCode[cle] = !!(row.derniere_activite && row.derniere_activite >= seuilIso);
      });
      return res.status(200).json({ ok: true, parCode });
    }

    if (action === 'compte-non-abonnes') {
      // Remplace compterNonAbonnesEnLigne : un simple compte, jamais de ref.
      // Même pattern HEAD + count=exact que le reste de ce fichier (voir
      // handleGenerations, action=count).
      const r = await fetch(
        cfg.url + '/rest/v1/presence?select=ref&abonne=eq.false&derniere_activite=gte.' + encodeURIComponent(seuilIso),
        { headers: { ...entetes(cfg.key), Prefer: 'count=exact' }, method: 'HEAD' }
      );
      const c = r.headers.get('content-range');
      const count = c ? parseInt(c.split('/')[1], 10) : NaN;
      return res.status(200).json({ ok: true, count: Number.isFinite(count) ? count : null });
    }

    if (action === 'detail-non-abonnes') {
      // Remplace chargerDetailNonAbonnesAdmin : pays/navigateur seuls,
      // jamais de ref ni d'IP (comme avant), l'agrégation reste faite côté
      // client (comportement d'affichage inchangé).
      const r = await fetch(
        cfg.url + '/rest/v1/presence?select=pays,navigateur&abonne=eq.false&derniere_activite=gte.' + encodeURIComponent(seuilIso) + '&limit=300',
        { headers: entetes(cfg.key) }
      );
      const data = await r.json().catch(() => []);
      return res.status(200).json({ ok: true, data: Array.isArray(data) ? data : [] });
    }

    return res.status(400).json({ ok: false, error: 'action inconnue' });
  } catch (e) {
    return res.status(200).json({ ok: false, indisponible: true });
  }
}

// ═══ QUOTA MONTAGE (images), pour le panneau "Ton accès Scriptura" ═══
// Retour propriétaire : afficher le quota d'images de montage comme les
// autres compteurs (Générations, Diagnostic sommaire...). Impossible de
// réutiliser handleGenerations/action=count : les images de montage ne sont
// jamais insérées dans `generations`, seul `usage_serveur` (service_role
// uniquement) connaît le vrai décompte, voir lireUsageMontageImages.
async function handleQuotaMontage(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Méthode non autorisée' });
  const code = (req.query && req.query.code) || '';
  if (!code) return res.status(200).json({ ok: false, concerne: false });
  const droits = await resoudreDroits(code);
  const usage = await lireUsageMontageImages(droits, code);
  if (!usage) return res.status(200).json({ ok: true, concerne: false });
  return res.status(200).json({ ok: true, concerne: true, ...usage });
}

// ═══ QUOTA CARROUSEL (images), budget SÉPARÉ du montage ═══
// Le créateur doit voir ce qu'il lui reste AVANT de dépenser, sinon il
// découvre la limite en pleine génération, par un refus. Même source de
// vérité que le verrou serveur (usage_serveur via lireUsageImages), jamais
// un compteur local qu'un rechargement remettrait à zéro.
async function handleQuotaCarrousel(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Méthode non autorisée' });
  const code = (req.query && req.query.code) || '';
  if (!code) return res.status(200).json({ ok: false, concerne: false });
  const droits = await resoudreDroits(code);
  const usage = await lireUsageImages(droits, code, 'carrouselImages');
  if (!usage) return res.status(200).json({ ok: true, concerne: false });
  return res.status(200).json({ ok: true, concerne: true, ...usage });
}

// Lecture seule du VRAI compteur de générations gratuites (usage_serveur,
// IP), pour que l'affichage client (fetchServerQuota, js/api.js) suive la
// même source que le verrou serveur réel (verifierLimiteAnonyme,
// api/generate.js), au lieu de la table `quotas` séparée écrite en clair
// par le navigateur (voir lireUsageAnonyme, api/_lib/acces.js).
async function handleQuotaGenerationGratuite(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ ok: false, error: 'Méthode non autorisée' });
  const used = await lireUsageAnonyme(req, 'generate_creation', true);
  if (used == null) return res.status(200).json({ ok: false });
  return res.status(200).json({ ok: true, used });
}

// ═══ STOCKAGE DU MONTAGE, SLOTS SIGNÉS (audit A3) ═══
//
// Le bucket `montages` était PUBLIC (supabase/montage_storage.sql) avec une
// policy d'écriture `with check(true)` : n'importe qui, avec la seule clé
// publique déjà présente dans le JS servi, pouvait déposer des fichiers
// arbitraires dans ce bucket ou lire n'importe quel objet dont il devinait
// le chemin, sans jamais passer par verifierAccesMontage (réservé aux
// abonnés Creator/Pro). Scriptura n'utilise jamais de vraie session Supabase
// (auth par code d'accès, pas supabase.auth) : la RLS ne peut donc pas
// distinguer un abonné d'un visiteur quelconque, la seule vérification
// possible passe par CE serveur, avec la clé service_role.
//
// Le bucket devient privé, la RLS anon est fermée en lecture ET écriture
// (voir supabase/montage_storage.sql), et js/montage.js / js/montage-manuel.js
// appellent ces deux actions au lieu de supabaseClient.storage direct :
//   - upload-url : un chemin par fichier (même convention qu'avant, choisi
//     côté client, seulement validé ici), renvoie une URL de dépôt SIGNÉE à
//     usage unique. Le client y fait un PUT direct vers Supabase : les
//     octets ne transitent jamais par ce serveur (pas de limite de taille
//     de fonction serverless à gérer).
//   - read-url : une fois l'upload terminé, renvoie une URL de LECTURE
//     signée et temporaire (2h, largement assez pour un rendu, jamais
//     permanente) ; c'est cette URL qui part vers /api/montage-render puis
//     le render-service (voir urlAssetApprouvee, render-service/server.js,
//     audit A1 : elle accepte déjà /storage/v1/object/sign/montages/).
const MONTAGE_STORAGE_BUCKET = 'montages';
const MONTAGE_STORAGE_URL_EXPIRATION_S = 2 * 60 * 60;
// Retour terrain (montage à 22 images) : read-url tirait TOUTES les URLs de
// lecture d'un coup, dans un Promise.all libre, jamais borné. Même défaut
// que celui déjà corrigé côté render-service pour les téléchargements
// (LOT 2, audit A9, voir telechargerImagesEnPool) : rien n'empêchait un
// montage à 60 fichiers de déclencher 60 requêtes simultanées vers Supabase
// Storage. Même concurrence bornée ici, même raisonnement.
const MONTAGE_STORAGE_CONCURRENCE_LECTURE = 5;
// Même forme que les chemins déjà produits côté client
// (montage-<horodatage>/img-1.jpg, .../voix-off.mp3, .../musique.mp3) : un
// dossier puis un nom de fichier, alphanumérique + tirets/points seulement,
// jamais de ".." ni de chemin absolu.
const MONTAGE_STORAGE_CHEMIN_RE = /^[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_.-]{1,80}$/;

// Le format exact de la réponse Supabase (URL relative ou absolue selon les
// versions de l'API Storage) importe peu : seul le jeton de la query string
// autorise réellement l'accès. On le récupère par une simple recherche dans
// le texte brut de la réponse plutôt que de supposer une forme précise.
function extraireJetonSigne(reponse) {
  const brut = JSON.stringify(reponse || {});
  const m = /token=([^"\\&]+)/.exec(brut);
  return m ? m[1] : '';
}

async function handleMontageStorage(req, res, cfg, body) {
  const droits = await resoudreDroits(body?.code_acces);
  const acces = verifierAccesMontage(droits);
  if (!acces.ok) {
    return res.status(403).json({ ok: false, error: { message: 'Réservé aux abonnés Creator et Pro', code: codeAccesRefuse(droits) } });
  }
  if (!cfg) return res.status(500).json({ ok: false, error: { message: 'Stockage indisponible.' } });

  const action = body?.action || '';

  if (action === 'upload-url') {
    const chemin = typeof body?.chemin === 'string' ? body.chemin : '';
    if (!MONTAGE_STORAGE_CHEMIN_RE.test(chemin)) {
      return res.status(400).json({ ok: false, error: { message: 'Chemin de fichier invalide.' } });
    }
    try {
      // CAUSE RÉELLE trouvée grâce au message d'erreur enrichi ci-dessous
      // (retour terrain : "HTTP 400 : Body cannot be empty when content-type
      // is set to 'application/json'") : entetes() déclare toujours
      // Content-Type: application/json, mais cet appel ne fournissait AUCUN
      // corps. Supabase Storage refuse désormais cette combinaison. Ce
      // n'était pas propre au montage à 22 images du retour propriétaire :
      // CHAQUE appel upload-url échouait, quelle que soit la taille du
      // montage. Un corps JSON vide mais explicite suffit, cette route n'a
      // besoin d'aucun champ particulier.
      const r = await fetch(cfg.url + '/storage/v1/object/upload/sign/' + MONTAGE_STORAGE_BUCKET + '/' + chemin, {
        method: 'POST',
        headers: entetes(cfg.key),
        body: '{}'
      });
      const data = await r.json().catch(() => ({}));
      const token = extraireJetonSigne(data);
      if (!r.ok || !token) {
        // La raison RÉELLE de Supabase (quota dépassé, fichier déjà présent,
        // clé invalide...) était jusqu'ici avalée en silence : le message
        // générique ne distinguait aucun de ces cas, ni pour l'utilisateur
        // (qui ne peut rien corriger sans savoir quoi), ni dans le journal
        // erreurs_generation (mode montageRendu, voir js/montage-manuel.js/
        // js/montage.js) où ce message atterrit ensuite tel quel. La raison
        // de Supabase (data.message/data.error selon la version de l'API
        // Storage) est maintenant ajoutée, tronquée pour rester lisible.
        const raisonSupabase = String((data && (data.message || data.error)) || '').slice(0, 150);
        return res.status(502).json({ ok: false, error: {
          message: 'Le stockage a refusé de préparer ce fichier'
            + ' (HTTP ' + r.status + (raisonSupabase ? ' : ' + raisonSupabase : '') + ').'
        } });
      }
      const uploadUrl = cfg.url + '/storage/v1/object/upload/sign/' + MONTAGE_STORAGE_BUCKET + '/' + chemin + '?token=' + token;
      return res.status(200).json({ ok: true, chemin, uploadUrl });
    } catch (e) {
      return res.status(502).json({ ok: false, error: { message: 'Stockage injoignable.' } });
    }
  }

  if (action === 'read-url') {
    // Un montage compte souvent plusieurs dizaines d'images : un seul appel
    // groupé pour toutes, plutôt qu'un aller-retour par fichier.
    const chemins = Array.isArray(body?.chemins)
      ? body.chemins.filter(c => typeof c === 'string' && MONTAGE_STORAGE_CHEMIN_RE.test(c)).slice(0, 60)
      : [];
    if (!chemins.length) return res.status(200).json({ ok: true, urls: {} });
    const urls = {};
    // Retour terrain : "certaines images sont introuvables après l'envoi",
    // sans jamais dire lesquelles ni pourquoi (l'échec par chemin était
    // avalé en silence, voir le commentaire d'origine ci-dessous, conservé
    // pour mémoire). `echecs` porte maintenant la raison réelle par chemin,
    // et un travailleur en concurrence BORNÉE (MONTAGE_STORAGE_CONCURRENCE_
    // LECTURE) remplace le Promise.all libre : un montage à 22+ fichiers ne
    // déclenche plus 22+ requêtes simultanées vers Supabase Storage, hypothèse
    // la plus probable pour expliquer un échec PARTIEL (certains chemins,
    // pas tous) plutôt qu'un total.
    const echecs = {};
    let curseur = 0;
    async function travailleurLecture() {
      while (curseur < chemins.length) {
        const chemin = chemins[curseur++];
        try {
          const r = await fetch(cfg.url + '/storage/v1/object/sign/' + MONTAGE_STORAGE_BUCKET + '/' + chemin, {
            method: 'POST',
            headers: { ...entetes(cfg.key), 'Content-Type': 'application/json' },
            body: JSON.stringify({ expiresIn: MONTAGE_STORAGE_URL_EXPIRATION_S })
          });
          const data = await r.json().catch(() => ({}));
          const token = extraireJetonSigne(data);
          if (r.ok && token) {
            urls[chemin] = cfg.url + '/storage/v1/object/sign/' + MONTAGE_STORAGE_BUCKET + '/' + chemin + '?token=' + token;
          } else {
            const raison = String((data && (data.message || data.error)) || '').slice(0, 150);
            echecs[chemin] = 'HTTP ' + r.status + (raison ? ' : ' + raison : '');
          }
          // Un chemin manquant dans `urls` (échec) est géré côté client comme
          // un upload raté pour ce fichier précis, jamais un plantage global.
        } catch (e) { echecs[chemin] = 'panne réseau (' + (e && e.message) + ')'; }
      }
    }
    await Promise.all(Array.from(
      { length: Math.min(MONTAGE_STORAGE_CONCURRENCE_LECTURE, chemins.length) },
      travailleurLecture
    ));
    return res.status(200).json({ ok: true, urls, echecs });
  }

  return res.status(400).json({ ok: false, error: { message: 'action inconnue' } });
}

// ═══ PAIEMENT EN LIGNE, OUVERT AUX CRÉATEURS (SasPay) ═══
// Trois actions, sans compte requis (le client n'a pas encore de code) :
//   options : le paiement en ligne est-il disponible, quels réseaux, quels prix
//   creer   : lance un paiement (le prix est décidé ici, jamais par le client)
//   statut  : relit le statut chez SasPay et, si SUCCESS, active l'accès (une
//             seule fois) et renvoie le code d'accès au payeur
// L'identifiant d'un paiement est un UUID aléatoire, connu seulement du payeur :
// c'est lui, et lui seul, qui permet de retrouver son code. Interrupteur
// d'arrêt : SASPAY_DESACTIVER=1 dans Vercel (le parcours retombe sur WhatsApp).
// Filets anti-abus : par IP et par numéro (chaque paiement fait sonner un
// téléphone, un numéro ne doit pas pouvoir être harcelé).
const PLAFOND_PAIEMENT_CREER_IP_JOUR = 12;
const PLAFOND_PAIEMENT_CREER_TEL_JOUR = 5;
const PLAFOND_PAIEMENT_STATUT_IP_JOUR = 600;
// Code SMS : 8 essais par paiement (un code est court, on ne laisse pas deviner) et 40 par IP et par jour.
const PLAFOND_CODE_SMS_PAIEMENT = 8;
const PLAFOND_CODE_SMS_IP_JOUR = 40;

async function handlePaiementPublic(req, res, body) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const action = body && body.action;
  const cfg = config();
  const utilisable = configSaspayUtilisable();
  const disponible = !!cfg && !utilisable.erreur;

  if (action === 'options') {
    // Pays et réseaux ouverts chez SasPay, lus en direct (voir
    // api/_lib/saspay-catalogue.js). Aucun réseau écrit en dur.
    const catalogue = disponible ? await catalogueDePaiement(utilisable.cfg) : null;
    const ok = !!catalogue && catalogue.length > 0;
    return res.status(200).json({
      ok: true, disponible: ok, fraisMode: modeFrais(),
      pays: ok ? catalogue.map(p => ({
        code: p.code, nom: p.nom, devise: p.devise, indicatif: p.indicatif, taux: p.taux,
        reseaux: p.reseaux.map(r => ({ code: r.code, nom: r.nom, otp: r.otp, otpInstructions: r.otpInstructions, otpSms: !!r.otpSms }))
      })) : []
    });
  }
  if (action !== 'creer' && action !== 'statut' && action !== 'confirmer-code') return res.status(400).json({ ok: false, erreur: 'action_inconnue' });
  // Aucun détail technique côté public (clé absente, interrupteur...) : le
  // parcours se contente de proposer WhatsApp.
  if (!disponible) return res.status(200).json({ ok: false, erreur: 'paiement_indisponible' });
  const sp = utilisable.cfg;

  try {
    if (action === 'creer') {
      // Pays et réseaux : seuls ceux qu'ouvre SasPay (catalogue lu en direct),
      // jamais une valeur libre du navigateur.
      const catalogue = await catalogueDePaiement(sp);
      if (!catalogue) return res.status(200).json({ ok: false, erreur: 'paiement_indisponible' });
      const rep = await creerPaiement(cfg, sp, {
        ...body, catalogue,
        // Compté seulement pour une demande VALIDE, juste avant d'encaisser.
        avantEncaissement: async ({ telephone }) => {
          const ip = await verifierLimiteGenerique(req, null, 'paiement-creer', PLAFOND_PAIEMENT_CREER_IP_JOUR);
          if (!ip.ok) return { ok: false };
          const empreinte = createHash('sha256').update(String(telephone).replace(/\D/g, '')).digest('hex').slice(0, 16);
          return verifierLimiteGenerique(req, 'TEL' + empreinte, 'paiement-tel', PLAFOND_PAIEMENT_CREER_TEL_JOUR);
        }
      });
      if (rep.ok) return res.status(200).json({ ok: true, id: rep.id, statut: rep.statut, lien: rep.lien, instructions: rep.instructions, montant: rep.montant, devise: rep.devise, codeSms: !!rep.codeSms });
      return res.status(200).json({ ok: false, erreur: rep.erreur, detail: rep.erreur === 'saspay_refuse' ? String(rep.detail || '').slice(0, 200) : undefined });
    }
    if (action === 'confirmer-code') {
      const idPaiement = String(body.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(idPaiement)) return res.status(200).json({ ok: false, erreur: 'identifiant_invalide' });
      // Deux plafonds : par paiement (empêche de deviner un code) et par IP.
      const parPaiement = await verifierLimiteGenerique(req, 'PAY' + idPaiement.slice(0, 36), 'paiement-code-sms', PLAFOND_CODE_SMS_PAIEMENT);
      if (!parPaiement.ok) return res.status(200).json({ ok: false, erreur: 'trop_de_tentatives_code' });
      const parIp = await verifierLimiteGenerique(req, null, 'paiement-code-sms-ip', PLAFOND_CODE_SMS_IP_JOUR);
      if (!parIp.ok) return res.status(200).json({ ok: false, erreur: 'trop_de_tentatives_code' });
      const rep = await confirmerCodeSmsPaiement(cfg, sp, { id: idPaiement, otp: body.otp });
      if (!rep.ok) return res.status(200).json({ ok: false, erreur: rep.erreur, detail: rep.erreur === 'otp_refuse' ? String(rep.detail || '').slice(0, 160) : undefined });
      return res.status(200).json({ ok: true, statut: rep.statut, code: rep.code || null, plan: rep.plan, expireLe: rep.expireLe || null, jetons: rep.jetons != null ? rep.jetons : null, montant: rep.montant });
    }
    const lim = await verifierLimiteGenerique(req, null, 'paiement-statut', PLAFOND_PAIEMENT_STATUT_IP_JOUR);
    if (!lim.ok) return res.status(200).json({ ok: false, erreur: 'trop_de_tentatives' });
    const rep = await verifierEtActiver(cfg, sp, body.id);
    if (!rep.ok) return res.status(200).json({ ok: false, erreur: rep.erreur });
    return res.status(200).json({ ok: true, statut: rep.statut, code: rep.code || null, plan: rep.plan, expireLe: rep.expireLe || null, jetons: rep.jetons != null ? rep.jetons : null, montant: rep.montant });
  } catch (e) {
    return res.status(200).json({ ok: false, erreur: 'indisponible' });
  }
}

// ═══ POINT D'ENTRÉE COMMUN ═══

export default async function handler(req, res) {
  // Confirmations de paiement SasPay (voir api/_lib/saspay-webhook.js). TOUT EN
  // PREMIER : la signature se vérifie sur le corps BRUT, qu'il faut lire
  // avant que quoi que ce soit n'accède à req.body (analyse JSON). La route
  // se reconnaît à la query, pas au corps. Pas de nouvelle fonction Vercel :
  // le plafond Hobby est de 12.
  if (req.query && req.query.resource === 'saspay-webhook') return traiterWebhookSaspay(req, res, config());

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};

  const resource = req.method === 'GET' ? (req.query && req.query.resource) : body.resource;

  // Signal quotidien qui garde le projet Supabase éveillé : le plan gratuit
  // met la base en pause après environ une semaine sans activité. Appelé une
  // fois par jour par le cron de vercel.json. Ici et non dans une nouvelle
  // fonction api/ping.js : Vercel Hobby plafonne à 12 fonctions, on y est, et
  // un 13e fichier ferait échouer CHAQUE déploiement. Une seule lecture d'une
  // ligne, avec la clé publique (anon) seulement : aucun secret, aucune
  // écriture. Un 401/403 (tables fermées au rôle anon) est normal : la requête
  // a bien atteint PostgreSQL, et c'est elle qui compte comme activité.
  if (resource === 'ping') {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') return res.status(405).json({ ok: false });
    const urlPing = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
    const clePing = process.env.SUPABASE_ANON_KEY;
    if (!urlPing || !clePing) return res.status(500).json({ ok: false, raison: 'configuration_absente' });
    try {
      const r = await fetch(urlPing + '/rest/v1/generations?select=id&limit=1', {
        headers: { apikey: clePing },
        signal: AbortSignal.timeout(8000)
      });
      return res.status(200).json({ ok: r.status < 500, base: r.status });
    } catch (e) {
      return res.status(502).json({ ok: false, raison: 'base_injoignable' });
    }
  }

  // Identité du déploiement en ligne, pour la bannière « nouvelle version »
  // (js/pwa.js). Le SHA du commit change dès qu'un fichier du dépôt change
  // sur main, y compris api/ ou la doc, que le ?v= de index.html ne voit pas.
  // Public et sans donnée sensible. Jamais mis en cache : c'est le but.
  if (resource === 'version') {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'GET') return res.status(405).json({ ok: false });
    const id = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || null;
    return res.status(200).json({ ok: true, deploiement: id ? String(id).slice(0, 40) : null });
  }

  if (resource === 'paiement') return handlePaiementPublic(req, res, body);
  if (resource === 'presence') return handlePresence(req, res, body);
  if (resource === 'presence-admin') return handlePresenceAdmin(req, res, body);
  if (resource === 'preuveSociale') return handlePreuveSociale(req, res);
  if (resource === 'quotaMontage') return handleQuotaMontage(req, res);
  if (resource === 'quotaCarrousel') return handleQuotaCarrousel(req, res);
  if (resource === 'quotaGenerationGratuite') return handleQuotaGenerationGratuite(req, res);

  // admin-stats vérifie ses droits lui-même (voir handleAdminStats) même
  // sans clé service_role configurée, jamais de repli silencieux pour une
  // route qui expose des données d'abonnés.
  if (resource === 'admin-stats') {
    const cfg = config();
    if (!cfg) return res.status(200).json({ indisponible: true });
    return handleAdminStats(req, res, cfg, body);
  }
  // montage-storage vérifie ses droits lui-même (voir handleMontageStorage),
  // avant même de regarder si le service_role est configuré (même ordre que
  // handlePresenceAdmin) : jamais de repli silencieux pour une route qui
  // autorise une écriture/lecture dans le Storage.
  if (resource === 'montage-storage') return handleMontageStorage(req, res, config(), body);

  const cfg = config();
  if (!cfg) {
    // Pas de clé service role : dégradation identique à chaque route d'origine.
    if (resource === 'profil') return res.status(200).json({ profil: {} });
    return res.status(200).json({ ok: false, indisponible: true, data: [] });
  }

  try {
    if (resource === 'generations') return await handleGenerations(req, res, cfg, body);
    if (resource === 'montages-video') return await handleMontagesVideo(req, res, cfg, body);
    if (resource === 'series') return await handleSeries(req, res, cfg, body);
    if (resource === 'profil') return await handleProfil(req, res, cfg, body);
    if (resource === 'erreur') return await handleErreur(req, res, cfg, body);
    if (resource === 'passes') return await handlePasses(req, res, cfg, body);
    return res.status(400).json({ ok: false, error: 'resource inconnue' });
  } catch (e) {
    return res.status(200).json({ ok: false, error: e.message || 'erreur' });
  }
}
