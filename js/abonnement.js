// ══════════════════════════════════════
//  SYSTÈME DE LIMITE, 5 GÉNÉRATIONS GRATUITES
// ══════════════════════════════════════
const MAX_FREE = 5;

// ═══ RÉGÉNÉRATIONS GRATUITES ═══
// À chaque nouveau contenu, l'utilisateur a REGEN_GRATUITES régénérations gratuites.
// Au-delà, la régénération compte comme une génération normale (soustraite du quota).
const REGEN_GRATUITES = 2;
// Compteur par type de contenu (réinitialisé à chaque NOUVELLE génération de ce type)
// Note : les épisodes de série (js/serie.js, genererEpisode) utilisent des
// clés dynamiques "serieEpisode" + numéro (une par épisode), pas une entrée
// fixe ici : regenEstGratuite/resetRegen acceptent n'importe quelle clé.
let regenCount = { script: 0, story: 0, storyboardIdee: 0, storyboardStory: 0, storyboardSerie: 0, storyboardSeul: 0 };
// Flag : la génération en cours est-elle une régénération gratuite ? (ne compte pas au quota)
let _regenGratuiteEnCours = false;

// Détermine si une régénération est gratuite, et incrémente le compteur.
// Retourne true si gratuite (ne pas compter), false si elle doit compter.
function regenEstGratuite(type) {
  regenCount[type] = (regenCount[type] || 0) + 1;
  return regenCount[type] <= REGEN_GRATUITES;
}
// Réinitialise le compteur d'un type (à appeler quand un NOUVEAU contenu est généré, pas régénéré)
function resetRegen(type) {
  regenCount[type] = 0;
}

let usedGen = parseInt(localStorage.getItem('scriptura_used') || '0');
let unlocked = localStorage.getItem('scriptura_unlocked') === 'true';

// Ligne "Ton code" à afficher dans le pop-up d'infos : le code personnel de
// l'utilisateur (abonné OU acheteur de jetons). Rien si aucun code enregistré.
function ligneCodeInfos() {
  const code = (localStorage.getItem('scriptura_code') || '').trim();
  if (!code) return '';
  // Le code vient de la saisie libre de l'utilisateur (voir syncHistory,
  // js/historique.js), jamais validée côté serveur avant d'être stockée :
  // auditEsc() échappe la valeur posée dans l'attribut data-code.
  // MASQUÉ ICI AUSSI, exactement comme dans le tiroir (retour du
  // propriétaire). Cette fiche s'ouvre depuis la bande d'accueil, donc
  // souvent devant quelqu'un ou sur une capture envoyée au support : le code
  // d'accès est la CLÉ du compte, il n'y a pas de mot de passe derrière.
  // Le texte est posé par appliquerEtatCodeSidebar en textContent, jamais en
  // innerHTML : le code vient de la saisie libre de l'utilisateur.
  return '<div class="infos-ligne"><span class="infos-label">Ton code</span>'
    + '<span class="infos-val sc-code" id="infosCode" tabindex="0" data-code="' + auditEsc(code) + '"'
    + ' onclick="basculerCodeInfos(event)">'
    + '<span class="sc-code-txt"></span><span class="sc-code-ico"></span></span></div>';
}

// Le même interrupteur que dans le tiroir, sur la fiche d'abonnement : un
// appui affiche et copie, l'appui suivant remasque. Délègue entièrement, il
// n'y a qu'UNE mécanique de masquage dans l'app.
function basculerCodeInfos(ev) {
  basculerCodeSidebar(ev, 'infosCode');
}

// Appelée juste après l'insertion du HTML de la fiche : c'est elle qui pose le
// code sous ses points et l'œil qui va avec. Sans cet appel, la ligne
// resterait vide, le texte n'étant jamais écrit dans le HTML lui-même.
function initCodeInfos() {
  appliquerEtatCodeSidebar(false, 'infosCode');
}

// Copie le code dans le presse-papier, avec un retour visuel bref.
function copierCodeInfos(el, code) {
  try {
    if (navigator.clipboard) navigator.clipboard.writeText(code);
    const avant = el.textContent;
    el.textContent = 'Copié ✓';
    // Émeraude le temps du retour (doctrine de la palette, --emerald dans
    // css/style.css) : sur un code d'accès, savoir que la copie a bien eu
    // lieu compte plus qu'ailleurs, on va le coller dans un message.
    el.classList.add('copie-ok');
    setTimeout(function () { el.textContent = avant; el.classList.remove('copie-ok'); }, 1200);
  } catch (e) { /* silencieux */ }
}

// Quota d'images de montage du mois (voir api/data.js, resource=quotaMontage,
// et lireUsageMontageImages, api/_lib/acces.js) : { concerne, used, plafond }.
// `concerne:false` pour un non-abonné (le montage ne le concerne pas), en
// cas de panne, ou si aucun code n'est enregistré - jamais bloquant pour le
// reste du panneau (voir ouvrirInfosAbonne, appelé en Promise.all).
// ══════════════════════════════════════
//  BLOC COMPTE DU MENU LATÉRAL
//  Tout ceci existait déjà dans la fenêtre d'infos (ouvrirInfosAbonne), mais
//  on n'y accédait qu'en cliquant le bandeau du compteur, sans que rien ne
//  dise qu'il était cliquable. Le bloc rend visible ce qui était là, et
//  n'ajoute aucun calcul : il ouvre cette même fenêtre pour le détail.
// ══════════════════════════════════════

// Le code d'accès est la CLÉ du compte, il n'y a pas de mot de passe
// derrière. Un menu s'ouvre souvent devant quelqu'un (démonstration, partage
// d'écran, capture envoyée au support), donc il s'affiche masqué et ne se
// révèle que sur un geste délibéré. On garde le début et la fin : de quoi
// reconnaître SON code sans le livrer à qui regarde l'écran.
function masquerCodeAcces(code) {
  const c = String(code || '').trim();
  if (!c) return '';
  if (c.length <= 4) return c.charAt(0) + '•'.repeat(Math.max(3, c.length - 1));
  const debut = c.length >= 8 ? 3 : 2;
  const fin = 2;
  return c.slice(0, debut) + '•'.repeat(Math.max(3, c.length - debut - fin)) + c.slice(-fin);
}

const OEIL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"'
  + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/>'
  + '<circle cx="12" cy="12" r="2.6"/></svg>';
// Œil barré quand le code est affiché : le dessin doit dire ce que fera le
// PROCHAIN appui (masquer), pas répéter l'état courant. Sans ça, l'icône
// reste identique dans les deux sens et rien n'indique qu'on peut refermer.
const OEIL_BARRE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"'
  + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
  + '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/>'
  + '<circle cx="12" cy="12" r="2.6"/><path d="M4 20 20 4"/></svg>';

// Applique l'état voulu (affiché ou masqué) au même endroit, pour que TOUS les
// chemins qui y touchent (premier affichage, bascule, fermeture du menu) ne
// puissent pas diverger.
//
// Le code est masqué à DEUX endroits désormais : le tiroir latéral, et la
// fiche « Ton accès Scriptura » ouverte depuis la bande d'accueil (retour du
// propriétaire : « au niveau du code en haut, qu'on masque le code, que ce
// soit comme dans la barre latérale »). Une seconde copie de cette mécanique
// aurait divergé au premier ajustement, exactement comme la vérification des
// citations l'avait fait entre Script et Récit. Elle est donc PARAMÉTRÉE par
// l'élément, jamais recopiée.
function appliquerEtatCodeSidebar(revele, racineId) {
  const el = document.getElementById(racineId || 'sidebarCompteCode');
  const txt = el && el.querySelector('.sc-code-txt');
  const ico = el && el.querySelector('.sc-code-ico');
  if (!el || !txt || !ico) return '';
  const code = el.getAttribute('data-code') || '';
  txt.textContent = revele ? code : masquerCodeAcces(code);
  ico.innerHTML = revele ? OEIL_BARRE_SVG : OEIL_SVG;
  el.setAttribute('title', revele
    ? 'Toucher le code pour le copier, l\'œil pour le masquer'
    : 'Toucher pour afficher et copier ton code');
  if (revele) el.setAttribute('data-revele', '1');
  else el.removeAttribute('data-revele');
  return code;
}

// Copie le code et le dit, en émeraude, la couleur que Scriptura réserve à ce
// qui a réussi. Sur un code d'accès, savoir que la copie a bien eu lieu compte
// plus qu'ailleurs : on va le coller dans un message, souvent sans relire.
function copierCodeAffiche(el, code) {
  const c = code || el.getAttribute('data-code') || '';
  if (!c) return;
  try { if (navigator.clipboard) navigator.clipboard.writeText(c); } catch (e) { /* silencieux */ }
  el.classList.add('copie-ok');
  clearTimeout(el._minuteurCopie);
  el._minuteurCopie = setTimeout(function () { el.classList.remove('copie-ok'); }, 1200);
}

// DEUX ZONES, DEUX GESTES, et c'est le retour du propriétaire : « lorsque le
// code s'affiche, dès qu'il clique sur le code, ça copie automatiquement ».
//
//   L'ŒIL masque et démasque. C'est son seul rôle, dans les deux sens.
//   LE CODE, une fois affiché, se copie au toucher, autant de fois qu'on veut.
//
// Avant ça, toucher le code affiché le REFERMAIT, et c'était le geste le plus
// naturel : on regarde son code parce qu'on veut le coller quelque part, on
// tape donc dessus, et il disparaissait. Il fallait alors rouvrir, viser
// l'œil, et espérer que la copie du premier appui tienne encore.
//
// Tant que le code est masqué, n'importe quelle zone l'affiche ET le copie :
// à ce moment-là, le geste ne peut vouloir dire qu'une chose.
//
// stopPropagation est indispensable : sans lui, le clic remonterait au bloc
// du menu et ouvrirait la fenêtre d'infos par-dessus.
function basculerCodeSidebar(ev, racineId) {
  if (ev) ev.stopPropagation();
  const el = document.getElementById(racineId || 'sidebarCompteCode');
  if (!el || !(el.getAttribute('data-code') || '')) return;

  // Sans événement (appel direct depuis du code), on garde le sens
  // historique : une bascule.
  const cible = ev && ev.target;
  const surOeil = !cible || typeof cible.closest !== 'function' || !!cible.closest('.sc-code-ico');

  if (el.getAttribute('data-revele') === '1') {
    if (!surOeil) { copierCodeAffiche(el); return; }
    // On coupe aussi le vert de la copie : il annonce « c'est copié, le voilà »,
    // il n'a plus de sens sur un code qu'on vient de refermer.
    el.classList.remove('copie-ok');
    appliquerEtatCodeSidebar(false, racineId);
    return;
  }

  copierCodeAffiche(el, appliquerEtatCodeSidebar(true, racineId));
}

// Remet le code sous ses points. Appelé à la fermeture du menu : un code
// révélé ne doit pas rester en clair pour la prochaine ouverture, sinon le
// masquage ne protège plus rien dès la deuxième fois.
function remasquerCodeSidebar() {
  const el = document.getElementById('sidebarCompteCode');
  if (!el || el.getAttribute('data-revele') !== '1') return;
  appliquerEtatCodeSidebar(false);
}

function majBlocCompteSidebar() {
  const bloc = document.getElementById('sidebarCompte');
  const offreEl = document.getElementById('sidebarCompteOffre');
  const ligne2 = document.getElementById('sidebarCompteLigne2');
  if (!bloc || !offreEl || !ligne2) return;

  const illimite = (typeof estIllimite === 'function') && estIllimite();
  const code = (localStorage.getItem('scriptura_code') || '').trim();

  let offre;
  if (illimite) offre = 'Accès complet';
  else if (unlocked) {
    const palier = (typeof monPalier === 'function') ? monPalier() : 'creator';
    offre = (palier === 'pro') ? 'Plan Pro' : 'Plan Creator';
  } else offre = 'Plan gratuit';
  offreEl.textContent = ' ' + offre;

  // Deuxième ligne : le code pour un compte identifié, sinon le décompte
  // gratuit. Un non-abonné n'a pas de code, la ligne resterait vide et le
  // bloc ne lui apprendrait rien.
  if (code && (illimite || unlocked)) {
    ligne2.className = '';
    // Le texte et l'icône vivent chacun dans leur span : sans ça, afficher le
    // code écraserait l'icône, et l'inverse.
    ligne2.innerHTML = '<span class="sc-code" id="sidebarCompteCode" tabindex="0"'
      + ' onclick="basculerCodeSidebar(event)">'
      + '<span id="sidebarCompteCodeTxt" class="sc-code-txt"></span>'
      + '<span id="sidebarCompteCodeIcone" class="sc-code-ico"></span></span>';
    // data-code, puis appliquerEtatCodeSidebar remplit le texte : il passe par
    // textContent, jamais innerHTML, le code venant de la saisie libre de
    // l'utilisateur (même précaution que ligneCodeInfos ci-dessus).
    document.getElementById('sidebarCompteCode').setAttribute('data-code', code);
    appliquerEtatCodeSidebar(false);
  } else {
    // On dit ce qui RESTE, pas ce qui est consommé : c'est ce qu'il vient
    // vérifier. Et ça tient sur une ligne, un compte rendu en deux lignes
    // dans un bloc de menu se lit mal.
    ligne2.className = 'sc-libre';
    const reste = Math.max(0, MAX_FREE - usedGen);
    ligne2.textContent = reste > 0
      ? reste + ' génération' + (reste > 1 ? 's' : '') + ' gratuite' + (reste > 1 ? 's' : '') + ' restante' + (reste > 1 ? 's' : '')
      : 'Générations gratuites épuisées';
  }

  bloc.style.display = 'flex';
}

async function fetchQuotaMontage() {
  const code = localStorage.getItem('scriptura_code') || '';
  if (!code) return { concerne: false };
  try {
    const r = await fetch('/api/data?resource=quotaMontage&code=' + encodeURIComponent(code));
    const data = await r.json();
    return (data && data.ok) ? data : { concerne: false };
  } catch (e) { return { concerne: false }; }
}

// Pop-up d'informations sur l'abonnement (plan, expiration, décompte)
async function ouvrirInfosAbonne() {
  const overlay = document.getElementById('infosAbonneOverlay');
  const corps = document.getElementById('infosAbonneCorps');
  if (!overlay || !corps) return;

  const compteIllimite = estIllimite();

  corps.innerHTML = '<p class="serie-card-concept">Chargement…</p>';
  overlay.classList.add('active');

  let html = '';

  // ── CAS 1 : accès illimité (fondateur) ──
  if (compteIllimite) {
    html += ligneCodeInfos();
    html += `<div class="infos-ligne"><span class="infos-label">Ton offre</span><span class="infos-val">Accès complet</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Validité</span><span class="infos-val">Illimitée</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Générations</span><span class="infos-val">Illimitées</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Diagnostic sommaire</span><span class="infos-val">Illimité</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Analyse vidéo</span><span class="infos-val">Illimitée</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Diagnostics TikTok</span><span class="infos-val">Illimités</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Série</span><span class="infos-val">Illimitée</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Montage vidéo (images)</span><span class="infos-val">Illimité</span></div>`;
    corps.innerHTML = html;
    initCodeInfos();
    return;
  }

  const jetons = await lireJetonsAudit();

  // ── CAS 2 : non-abonné (avec ou sans jetons achetés) ──
  if (!unlocked) {
    const resteGratuit = Math.max(0, MAX_FREE - usedGen);
    html += ligneCodeInfos();
    html += `<div class="infos-ligne"><span class="infos-label">Ton offre</span><span class="infos-val">Plan gratuit</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Générations gratuites</span><span class="infos-val">${formaterNombre(usedGen)} / ${formaterNombre(MAX_FREE)} · ${formaterNombre(resteGratuit)} restantes</span></div>`;
    html += `<div class="infos-ligne"><span class="infos-label">Jetons</span><span class="infos-val">${formaterNombre(jetons)} jeton${jetons > 1 ? 's' : ''}</span></div>`;
    corps.innerHTML = html;
    initCodeInfos();
    return;
  }

  // ── CAS 3 : abonné (Creator ou Pro) ──
  const plan = (typeof monPalier === 'function') ? monPalier() : 'creator';
  const planNom = plan === 'pro' ? 'Pro' : 'Creator';
  html += ligneCodeInfos();
  html += `<div class="infos-ligne"><span class="infos-label">Ton offre</span><span class="infos-val">Plan ${planNom}</span></div>`;

  // Validité : mémorisée à la connexion (voir verifyCode, js/auth.js), lue
  // sur /api/verify-code avec la clé service_role. Plus de lecture directe
  // de `abonnes` ici : la RLS verrouillée sur cette table (voir
  // supabase/abonnes_rls.sql) l'interdit désormais au navigateur.
  let expireStr = localStorage.getItem('scriptura_expire');
  if (expireStr) {
    const dd = new Date(expireStr);
    const dateFmt = dd.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    html += `<div class="infos-ligne"><span class="infos-label">Validité</span><span class="infos-val">${dateFmt}</span></div>`;
  }

  // Toutes les générations du mois, comptées en parallèle (une requête par
  // compteur dédié, voir droitAnalyseSommaire/droitAnalyseVirale,
  // js/historique.js, pour les noms de mode exacts). Série n'a pas de
  // compteur à elle : une génération de série compte comme une génération
  // normale côté serveur (voir api/generate.js, mode=creationSerie mappé
  // sur le quota 'creation'), elle est déjà incluse dans "Générations".
  const limites = limitesDuPalier();
  const [faitesCrea, faitsSomm, faitsViral, faitsAudit, quotaMontage] = await Promise.all([
    countMonthGenerations('creation'),
    limites.sommaire > 0 ? countMonthGenerations('diagnosticSommaire') : Promise.resolve(0),
    limites.viral > 0 ? countMonthGenerations('analyseVirale') : Promise.resolve(0),
    limites.audit > 0 ? countMonthGenerations('audit') : Promise.resolve(0),
    fetchQuotaMontage()
  ]);

  const resteCrea = Math.max(0, limites.creation - faitesCrea);
  html += `<div class="infos-ligne"><span class="infos-label">Générations</span><span class="infos-val">${formaterNombre(faitesCrea)} / ${formaterNombre(limites.creation)} · ${formaterNombre(resteCrea)} restantes</span></div>`;

  // Diagnostic sommaire (@nom d'utilisateur) : compteur mensuel dédié
  if (limites.sommaire > 0) {
    const resteSomm = Math.max(0, limites.sommaire - faitsSomm);
    html += `<div class="infos-ligne"><span class="infos-label">Diagnostic sommaire</span><span class="infos-val">${formaterNombre(faitsSomm)} / ${formaterNombre(limites.sommaire)} · ${formaterNombre(resteSomm)} restants</span></div>`;
  }

  // Analyse vidéo (lien TikTok) : compteur mensuel dédié
  if (limites.viral > 0) {
    const resteViral = Math.max(0, limites.viral - faitsViral);
    html += `<div class="infos-ligne"><span class="infos-label">Analyse vidéo</span><span class="infos-val">${formaterNombre(faitsViral)} / ${formaterNombre(limites.viral)} · ${formaterNombre(resteViral)} restants</span></div>`;
  }

  // Diagnostic complet par captures (Pro uniquement) : inclus avec l'abonnement
  if (limites.audit > 0) {
    const resteAudit = Math.max(0, limites.audit - faitsAudit);
    html += `<div class="infos-ligne"><span class="infos-label">Diagnostics TikTok</span><span class="infos-val">${formaterNombre(faitsAudit)} / ${formaterNombre(limites.audit)} · ${formaterNombre(resteAudit)} restants</span></div>`;
  }

  // Série : incluse (comptée dans les générations) en Pro, débloquée à
  // l'unité par jeton en Creator (voir aAccesMode('serie'), js/historique.js)
  html += `<div class="infos-ligne"><span class="infos-label">Série</span><span class="infos-val">${plan === 'pro' ? 'Incluse (comptée dans tes générations)' : '1 jeton par série'}</span></div>`;

  // Montage vidéo (images) : Creator ET Pro (voir verifierAccesMontage,
  // api/_lib/acces.js), quota compté en images générées dans le mois, pas
  // en nombre de montages (retour propriétaire : une vidéo de 10 images et
  // une de 30 n'ont pas le même coût). Lu depuis usage_serveur (source de
  // vérité serveur), jamais depuis `generations` (les images n'y sont
  // jamais insérées, voir lireUsageMontageImages).
  if (quotaMontage && quotaMontage.concerne) {
    const resteMontage = Math.max(0, quotaMontage.plafond - quotaMontage.used);
    html += `<div class="infos-ligne"><span class="infos-label">Montage vidéo (images)</span><span class="infos-val">${formaterNombre(quotaMontage.used)} / ${formaterNombre(quotaMontage.plafond)} · ${formaterNombre(resteMontage)} restantes</span></div>`;
  }

  // Jetons achetés à l'unité : séparés, sans plafond, ne périment pas
  html += `<div class="infos-ligne"><span class="infos-label">Jetons</span><span class="infos-val">${formaterNombre(jetons)} jeton${jetons > 1 ? 's' : ''}</span></div>`;

  corps.innerHTML = html;
  initCodeInfos();
}

function fermerInfosAbonne() {
  const o = document.getElementById('infosAbonneOverlay');
  if (o) o.classList.remove('active');
}

// ══════════════════════════════════════
//  BANNIÈRE COMPTE, expiration proche / générations bientôt épuisées
//  Purement informatif : le vrai contrôle d'accès reste côté serveur (voir
//  api/_lib/acces.js), cette bannière ne fait qu'inviter l'abonné à agir
//  avant d'être bloqué. Fermeture mémorisée pour la journée (localStorage),
//  redemandée le lendemain tant que la situation persiste, pour rester
//  utile sans harceler à chaque rechargement de page.
// ══════════════════════════════════════
const NOTIF_COMPTE_SEUIL_JOURS = 7;
const NOTIF_COMPTE_SEUIL_GEN = 3;

function cleNotifCompteJour() {
  // Indexée par compte (retour d'audit) : sans ça, fermer la bannière avec
  // un code sur un appareil partagé la masquait aussi pour TOUT AUTRE compte
  // utilisé le même jour sur cet appareil (bascule rapide de compte, voir
  // js/auth.js), y compris une vraie alerte jamais vue par ce 2e compte.
  const code = (localStorage.getItem('scriptura_code') || 'anonyme').trim().toUpperCase();
  return 'scriptura_notif_compte_fermee_' + code + '_' + new Date().toISOString().slice(0, 10);
}

function positionnerNotifCompte(bar) {
  // La barre est en flux normal : sa marge haute la place juste sous le menu
  // fixe (dont la hauteur varie selon l'écran), sans recouvrir le contenu.
  const nav = document.querySelector('nav');
  bar.style.marginTop = (nav ? nav.offsetHeight : 70) + 'px';
}

function fermerNotifCompte() {
  const bar = document.getElementById('notifCompteBar');
  if (bar) bar.classList.remove('visible');
  document.body.classList.remove('notif-visible');
  localStorage.setItem(cleNotifCompteJour(), 'true');
}

function ouvrirDepuisNotifCompte() {
  fermerNotifCompte();
  if (typeof ouvrirInfosAbonne === 'function') ouvrirInfosAbonne();
}

async function verifierNotifCompte() {
  // Non-abonnés : déjà couverts par le rappel d'abonnement (checkRappelAbonnement,
  // js/auth.js). Accès illimité (fondateur/VIP) : rien à surveiller.
  if (!unlocked || estIllimite()) return;
  if (localStorage.getItem(cleNotifCompteJour())) return; // déjà fermée aujourd'hui

  const messages = [];

  // Abonnement bientôt expiré
  const expireStr = localStorage.getItem('scriptura_expire');
  if (expireStr && typeof joursRestantsAvantExpiration === 'function') {
    const joursRestants = joursRestantsAvantExpiration(expireStr);
    if (joursRestants !== null && joursRestants >= 0 && joursRestants <= NOTIF_COMPTE_SEUIL_JOURS) {
      messages.push(joursRestants === 0
        ? 'ton abonnement expire aujourd\'hui'
        : 'ton abonnement expire dans ' + joursRestants + ' jour' + (joursRestants > 1 ? 's' : ''));
    }
  }

  // Générations de création bientôt épuisées ce mois-ci
  try {
    const limite = limitesDuPalier().creation;
    const faites = await countMonthGenerations('creation');
    const reste = limite - faites;
    if (reste >= 0 && reste <= NOTIF_COMPTE_SEUIL_GEN) {
      messages.push(reste === 0
        ? 'il ne te reste plus de génération ce mois-ci'
        : 'il te reste ' + reste + ' génération' + (reste > 1 ? 's' : '') + ' ce mois-ci');
    }
  } catch (e) { /* pas de message généré si le comptage échoue */ }

  if (!messages.length) return;

  const bar = document.getElementById('notifCompteBar');
  const txt = document.getElementById('notifCompteTxt');
  if (!bar || !txt) return;
  const phrase = messages.join(' · ');
  txt.innerHTML = phrase.charAt(0).toUpperCase() + phrase.slice(1)
    + ' · <span class="notif-compte-lien" onclick="ouvrirDepuisNotifCompte()">Voir mon abonnement</span>';
  positionnerNotifCompte(bar);
  bar.classList.add('visible');
  document.body.classList.add('notif-visible');
}

function renderGenCounter() {
  // Le libellé du bouton d'accueil dépend du statut abonné : on le met à jour ici,
  // là où on connaît déjà `unlocked`.
  if (typeof majHeroCta === 'function') majHeroCta();
  // Même raison pour le bloc compte du menu : c'est ici que le statut et le
  // décompte viennent de changer, donc ici qu'il faut le rafraîchir.
  majBlocCompteSidebar();
  // Liste de tous les conteneurs de compteur (les 3 modes)
  const counters = [
    { counter: document.getElementById('genCounter'), dots: document.getElementById('genCounterDots'), num: document.getElementById('usedNum') },
    { counter: document.getElementById('genCounterIdeas'), dots: document.querySelector('#genCounterIdeas .genCounterDotsShared'), num: document.querySelector('#genCounterIdeas .usedNumShared') },
    { counter: document.getElementById('genCounterStory'), dots: document.querySelector('#genCounterStory .genCounterDotsShared'), num: document.querySelector('#genCounterStory .usedNumShared') },
    { counter: document.getElementById('genCounterStoryboardSeul'), dots: document.querySelector('#genCounterStoryboardSeul .genCounterDotsShared'), num: document.querySelector('#genCounterStoryboardSeul .usedNumShared') },
    { counter: document.getElementById('genCounterHome'), dots: document.getElementById('genCounterDotsHome'), num: document.getElementById('usedNumHome') }
  ];

  for (const c of counters) {
    if (!c.counter) continue;

    if (unlocked) {
      // Abonné actif : bandeau PREMIUM (pastille dorée + halo + scintillement),
      // pour qu'il se sente distingué du non-abonné.
      c.counter.classList.remove('pulse');
      c.counter.classList.add('is-premium');
      // Libellé de la pastille : Fondateur pour le compte admin, sinon
      // "Abonné Creator" / "Abonné Pro" selon le plan.
      let badgeTxt;
      if (typeof estCodeAdmin === 'function' && estCodeAdmin()) {
        badgeTxt = 'Fondateur';
      } else {
        const palier = (typeof monPalier === 'function') ? monPalier() : 'creator';
        badgeTxt = (palier === 'pro') ? 'Abonné Pro' : 'Abonné Creator';
      }
      c.counter.innerHTML =
        '<span class="abonne-badge"><span class="abonne-star">★</span> ' + badgeTxt + '</span>' +
        '<span class="quota-jour" style="color:rgba(255,255,255,0.55);font-size:0.82rem"></span>';
      c.counter.style.cursor = 'pointer';
      c.counter.onclick = ouvrirInfosAbonne;
      continue;
    }
    // Non-abonné (ou abonnement expiré, qui repasse unlocked=false) : on attire l'œil
    c.counter.classList.remove('is-premium');
    c.counter.classList.add('pulse');

    // Reconstruire le contenu (au cas où il aurait été remplacé par "illimité")
    if (!c.dots || !c.counter.querySelector('.gen-counter-dots')) {
      c.counter.innerHTML = '<span>Générations gratuites · <strong>' + usedGen + '</strong> / ' + MAX_FREE + ' utilisées</span><div class="gen-counter-dots"></div>';
    }
    // Le bandeau du non-abonné est cliquable : il ouvre ses infos (gratuites + jetons)
    c.counter.style.cursor = 'pointer';
    c.counter.onclick = ouvrirInfosAbonne;

    const dotsEl = c.counter.querySelector('.gen-counter-dots');
    if (dotsEl) {
      dotsEl.innerHTML = '';
      for (let i = 0; i < MAX_FREE; i++) {
        const d = document.createElement('div');
        d.className = 'gcdot' + (i < usedGen ? ' used' : '');
        dotsEl.appendChild(d);
      }
    }
    const numEl = c.counter.querySelector('strong');
    if (numEl) numEl.textContent = usedGen;
  }
}

// Met à jour l'affichage du quota journalier pour les abonnés
async function updateQuotaJour() {
  if (!unlocked) return;
  // Codes VIP/admin : on affiche "illimité", pas de quota.
  if (estIllimite()) {
    document.querySelectorAll('.quota-jour').forEach(el => { el.textContent = '  ·  illimité'; });
    return;
  }
  const faites = await countMonthGenerations('creation');
  const limiteCreation = limitesDuPalier().creation;
  const faitesAff = Math.min(faites, limiteCreation);
  const els = document.querySelectorAll('.quota-jour');
  els.forEach(el => {
    el.textContent = '  ·  ' + faitesAff + '/' + limiteCreation;
  });
}

function openPaywall() {
  // État par défaut (quota de création épuisé) : on présente Creator.
  // choisirPlan() personnalise ensuite si l'utilisateur vient du choix de plan.
  const tag = document.querySelector('#paywall .paywall-tag');
  const titre = document.querySelector('#paywall h3');
  const desc = document.querySelector('#paywall p');
  const prix = document.querySelector('#paywall .paywall-price');
  const wa = document.querySelector('#paywall .paywall-wa');
  if (tag) tag.textContent = 'Accès Créateur';
  if (titre) titre.innerHTML = 'Tu as utilisé tes<br/>générations du mois.';
  if (desc) desc.textContent = 'Passe au plan Creator pour continuer à générer chaque mois, ou au plan Pro pour débloquer aussi le diagnostic TikTok.';
  if (prix) prix.textContent = '6.000 FCFA';
  if (wa) wa.href = 'https://wa.me/2290196159994?text=' + encodeURIComponent(PLANS.creator.wa);
  document.getElementById('paywall').classList.add('active');
}
function closePaywall() {
  document.getElementById('paywall').classList.remove('active');
}

// ── Fenêtre de choix des plans ──
// contexte : 'nouveau' (non-abonné épuisé, montre les 2 plans),
//            'upgrade' (Creator veut l'audit, met le Pro en avant),
//            'quota' (quota du mois atteint).
function openPlans(contexte) {
  contexte = contexte || 'nouveau';
  const tag = document.getElementById('plansTag');
  const titre = document.getElementById('plansTitle');
  const intro = document.getElementById('plansIntro');
  const toggle = document.getElementById('plansToggle');
  const btnCreator = document.getElementById('planToggleCreator');
  const btnPro = document.getElementById('planTogglePro');
  const details = document.getElementById('planDetails');
  const cta = document.getElementById('planCtaBtn');
  const proBadge = document.getElementById('planProBadge');

  // Réglages par défaut, puis on ajuste selon le contexte
  if (toggle) toggle.style.display = '';
  if (btnCreator) btnCreator.style.display = '';
  if (btnPro) btnPro.style.display = '';
  if (details) details.style.display = '';
  if (cta) cta.style.display = '';
  if (intro) intro.style.display = 'none';
  if (proBadge) { proBadge.textContent = 'Recommandé'; proBadge.style.display = ''; }
  const packsBloc = document.getElementById('packsAudit');
  if (packsBloc) packsBloc.style.display = 'none'; // masqué sauf en contexte d'achat

  let seulementPro = false; // contextes où Creator n'est pas proposé au choix

  if (contexte === 'expire') {
    // Ancien abonné dont l'abonnement est arrivé à échéance : on propose de renouveler.
    if (tag) tag.textContent = 'Abonnement expiré';
    if (titre) titre.innerHTML = 'Ton abonnement<br/>est arrivé à échéance';
    if (intro) { intro.textContent = 'Renouvelle pour retrouver ton accès et continuer à créer sans interruption.'; intro.style.display = 'block'; }
  } else if (contexte === 'upgrade') {
    // Abonné Creator qui veut l'analyse TikTok : on ne remontre pas Creator
    if (tag) tag.textContent = 'Passe au Pro';
    if (titre) titre.innerHTML = 'Cette fonctionnalité<br/>est dans le plan Pro';
    if (intro) { intro.textContent = 'Tu as déjà le plan Creator. Le plan Pro ajoute le diagnostic TikTok (propulsé par notre IA la plus avancée) et le mode Crée-moi une série.'; intro.style.display = 'block'; }
    seulementPro = true;
    if (proBadge) proBadge.style.display = 'none';
  } else if (contexte === 'quota') {
    // Quota mensuel atteint : on explique, et on propose une éventuelle
    // montée en gamme, mais jamais le plan que l'utilisateur a déjà.
    const palier = (typeof monPalier === 'function') ? monPalier() : 'creator';
    if (tag) tag.textContent = 'Limite du mois atteinte';
    if (titre) titre.innerHTML = 'Tu as utilisé tes<br/>générations du mois';
    if (palier === 'pro') {
      // Aucun plan au-dessus : message seul, pas de sélecteur.
      if (intro) { intro.textContent = 'Ton quota se recharge au début du mois prochain.'; intro.style.display = 'block'; }
      if (toggle) toggle.style.display = 'none';
      if (details) details.style.display = 'none';
      if (cta) cta.style.display = 'none';
    } else {
      // Creator : on masque Creator (déjà pris) et on propose Pro.
      if (intro) { intro.textContent = 'Ton quota se recharge au début du mois prochain. Ou passe au plan Pro pour en faire plus, dès maintenant.'; intro.style.display = 'block'; }
      seulementPro = true;
      if (proBadge) proBadge.style.display = 'none';
    }
  } else if (contexte === 'decouverte-tendances') {
    // Tendances (benchmark de niche) : Pro uniquement, sans repli jeton côté
    // serveur (voir MODES_JETON, api/_lib/acces.js). Message valable qu'on
    // soit non-abonné ou déjà Creator, pas besoin de deux contextes distincts.
    if (tag) tag.textContent = 'Fonctionnalité Pro';
    if (titre) titre.innerHTML = 'Tendances TikTok<br/>est dans le Pro';
    if (intro) { intro.textContent = 'Le benchmark de ta niche (top créateurs, ce qui cartonne en ce moment) fait partie du plan Pro, 1 analyse par mois.'; intro.style.display = 'block'; }
  } else if (contexte === 'decouverte-audit') {
    // Non-abonné qui clique sur l'audit : c'est une fonctionnalité Pro, on le
    // dit sans prétendre qu'il a épuisé ses générations gratuites.
    if (tag) tag.textContent = 'Fonctionnalité Pro';
    if (titre) titre.innerHTML = 'Le diagnostic<br/>TikTok est dans le Pro';
    if (intro) { intro.textContent = 'Ce diagnostic fait partie du plan Pro. Voici les deux offres pour débloquer Scriptura.'; intro.style.display = 'block'; }
  } else if (contexte === 'achat-jeton-creator') {
    // Abonné Creator qui veut une analyse OU une série : c'est du Pro,
    // et on propose aussi les jetons au tarif Creator (moins cher).
    // 1 jeton = 1 analyse OU 1 série.
    if (tag) tag.textContent = 'Diagnostic & Série';
    if (titre) titre.innerHTML = 'Débloque le diagnostic<br/>et le mode Série';
    if (intro) { intro.textContent = 'Tu as déjà le plan Creator. Le plan Pro ajoute le diagnostic TikTok et le mode Crée-moi une série. Sinon, achète des jetons : 1 jeton = 1 diagnostic OU 1 série.'; intro.style.display = 'block'; }
    seulementPro = true;
    if (proBadge) proBadge.style.display = 'none';
    if (packsBloc) { remplirPacks('creator'); packsBloc.style.display = 'block'; }
  } else if (contexte === 'achat-jeton-nonabonne') {
    // Non-abonné : Pro complet OU jetons au tarif non-abonné.
    // 1 jeton = 1 analyse OU 1 série.
    if (tag) tag.textContent = 'Diagnostic & Série';
    if (titre) titre.innerHTML = 'Débloque le diagnostic<br/>et le mode Série';
    if (intro) { intro.textContent = 'Le diagnostic TikTok et le mode Crée-moi une série font partie du plan Pro. Prends le Pro pour tout débloquer, ou achète des jetons : 1 jeton = 1 diagnostic OU 1 série.'; intro.style.display = 'block'; }
    seulementPro = true;
    if (proBadge) proBadge.style.display = 'none';
    if (packsBloc) { remplirPacks('nonabonne'); packsBloc.style.display = 'block'; }
  } else if (contexte === 'abonnement') {
    // Entrée neutre « Je veux m'abonner » (depuis la fenêtre de code) : on
    // présente simplement les offres, sans sous-entendre que le quota est épuisé.
    if (tag) tag.textContent = 'Choisis ton offre';
    if (titre) titre.innerHTML = 'Deux façons de<br/>propulser ton contenu';
    if (intro) { intro.textContent = 'Débloque Scriptura avec le plan qui te convient.'; intro.style.display = 'block'; }
  } else if (contexte === 'sommaire_gratuit') {
    // Non-abonné qui a déjà utilisé son unique diagnostic sommaire gratuit,
    // mais PAS forcément ses 5 générations gratuites (quota dédié séparé,
    // voir droitAnalyseSommaire). Jamais le message générique "5 générations
    // gratuites" ici, ce serait faux dans ce cas précis. Creator et Pro
    // incluent tous les deux le diagnostic sommaire (10 et 15/mois), donc les
    // deux restent proposés, contrairement à l'audit détaillé (Pro uniquement).
    if (tag) tag.textContent = 'Diagnostic déjà utilisé';
    if (titre) titre.innerHTML = 'Ton diagnostic gratuit<br/>est déjà utilisé';
    if (intro) { intro.textContent = 'Il te reste des générations pour créer du contenu, mais plus de diagnostic sommaire gratuit. Passe au plan Creator (10 diagnostics par mois) ou Pro (15 diagnostics, plus l\'analyse détaillée) pour en refaire.'; intro.style.display = 'block'; }
  } else {
    // Non-abonné qui a épuisé ses générations gratuites (sans jetons affichés)
    if (tag) tag.textContent = 'Choisis ton offre';
    if (titre) titre.innerHTML = 'Tu as utilisé tes<br/>5 générations gratuites';
    if (intro) { intro.textContent = 'Pour continuer à créer sans attendre, choisis le plan qui te convient.'; intro.style.display = 'block'; }
  }

  if (seulementPro && btnCreator) btnCreator.style.display = 'none';

  // Plan affiché par défaut à l'ouverture : toujours Pro.
  selectionnerPlan('pro');

  const el = document.getElementById('plansOverlay');
  if (el) el.classList.add('active');
}
function closePlans() {
  const el = document.getElementById('plansOverlay');
  if (el) el.classList.remove('active');
}

// ── Sélection d'un plan dans le pop-up : met en avant le plan choisi en
// haut, affiche ses détails en dessous, et adapte le bouton d'action. ──
let _planAffiche = 'pro';
function selectionnerPlan(cle) {
  if (!PLANS[cle]) return;
  _planAffiche = cle;

  const btnCreator = document.getElementById('planToggleCreator');
  const btnPro = document.getElementById('planTogglePro');
  if (btnCreator) btnCreator.classList.toggle('active', cle === 'creator');
  if (btnPro) btnPro.classList.toggle('active', cle === 'pro');

  const ul = document.getElementById('planIncludes');
  if (ul) {
    ul.innerHTML = (PLANS[cle].features || []).map(function (f) {
      return '<li>' + f + '</li>';
    }).join('');
  }

  const cta = document.getElementById('planCtaBtn');
  if (cta) {
    cta.textContent = 'Commencer avec ' + PLANS[cle].nom;
    cta.classList.toggle('plan-btn-pro', cle === 'pro');
    cta.classList.toggle('plan-btn-creator', cle === 'creator');
  }
}

// Le bouton d'action unique choisit le plan actuellement sélectionné.
function choisirPlanSelectionne() {
  choisirPlan(_planAffiche);
}

// Détails de chaque plan, source unique pour l'affichage et le message WhatsApp
const PLANS = {
  creator: {
    nom: 'Creator',
    prix: '6.000 FCFA',
    titre: 'Passe au plan Creator',
    desc: 'Les 3 modes de création + l\'analyse sommaire de compte, 40 générations par mois.',
    wa: 'Bonjour, je veux le plan Creator de Scriptura, 6.000 FCFA/mois',
    features: [
      'Les 3 modes de création : idées, script, storytelling',
      '+ Analyse sommaire de ton compte (@username), dans ta limite de générations',
      '40 générations par mois',
      'Mobile Money accepté'
    ]
  },
  pro: {
    nom: 'Pro',
    prix: '10.000 FCFA',
    titre: 'Passe au plan Pro',
    desc: 'Tout Creator + le diagnostic TikTok, le mode Crée-moi une série et Tendances. 70 générations + 5 diagnostics par mois.',
    wa: 'Bonjour, je veux le plan Pro de Scriptura, 10.000 FCFA/mois',
    features: [
      'Tout le plan Creator',
      '+ Diagnostic TikTok, propulsé par notre IA la plus avancée',
      '+ Crée-moi une série : des feuilletons qui font revenir ton audience',
      '+ Tendances : ce qui cartonne dans ta niche, 1 analyse par mois',
      '70 générations de création + 5 diagnostics par mois',
      'Mobile Money accepté'
    ]
  }
};

// Packs de jetons a l'unite, tarifes selon le profil de l'acheteur.
// 1 jeton = 1 analyse de compte OU 1 série.
const PACKS_AUDIT = {
  creator: [
    { qte: 1, prix: 2500, label: '1 jeton' },
    { qte: 2, prix: 4000, label: '2 jetons' },
    { qte: 3, prix: 6000, label: '3 jetons' }
  ],
  nonabonne: [
    { qte: 1, prix: 3500, label: '1 jeton' },
    { qte: 2, prix: 6000, label: '2 jetons' },
    { qte: 3, prix: 9000, label: '3 jetons' }
  ]
};

// Remplit la grille de packs selon le profil ('creator' ou 'nonabonne').
function remplirPacks(profil) {
  const grid = document.getElementById('packsGrid');
  if (!grid) return;
  const packs = PACKS_AUDIT[profil] || PACKS_AUDIT.nonabonne;
  _packsProfilCourant = profil;
  grid.innerHTML = packs.map(function(p, i) {
    const prixFmt = formaterNombre(p.prix) + ' FCFA';
    return '<button class="pack-btn" onclick="acheterPack(' + i + ')">'
      + '<span class="pack-label"><b>' + p.label + '</b></span>'
      + '<span class="pack-price">' + prixFmt + '</span></button>';
  }).join('');
}

let _packsProfilCourant = 'nonabonne';
function acheterPack(index) {
  const packs = PACKS_AUDIT[_packsProfilCourant] || PACKS_AUDIT.nonabonne;
  const p = packs[index];
  if (!p) return;
  // Paiement en ligne (Mobile Money) d'abord ; WhatsApp si indisponible.
  if (typeof demarrerPaiementEnLigne === 'function' && demarrerPaiementEnLigne({ type: 'pack', qte: p.qte })) return;
  const prixFmt = formaterNombre(p.prix) + ' FCFA';
  const msg = 'Bonjour, je veux acheter ' + p.label + ' Scriptura (diagnostic ou série), ' + prixFmt;
  window.open('https://wa.me/2290196159994?text=' + encodeURIComponent(msg), '_blank');
}

// L'utilisateur a choisi un plan : on ferme la fenêtre de choix et on ouvre
// le paywall d'abonnement, adapté au plan sélectionné.
// L'utilisateur a choisi un plan : on ouvre directement WhatsApp avec le
// message pré-rempli. Plus de fenêtre intermédiaire.
function choisirPlan(cle) {
  const p = PLANS[cle];
  if (!p) return;
  closePlans();
  // Paiement en ligne (Mobile Money) d'abord ; WhatsApp si indisponible.
  if (typeof demarrerPaiementEnLigne === 'function' && demarrerPaiementEnLigne({ type: 'abonnement', plan: cle })) return;
  window.open('https://wa.me/2290196159994?text=' + encodeURIComponent(p.wa), '_blank');
}
