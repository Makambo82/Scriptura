// ═══════════════════════════════════════════════════════════════════════
//  SASPAY : client de l'API de paiement (https://docs.saspay.me)
//
//  SasPay se présente comme un service d'intégration technique pour encaisser
//  en mobile money et par carte (Afrique de l'Ouest et du Centre). Ici : le
//  paiement direct « softpay » (la demande arrive sur le téléphone du client)
//  et la vérification du statut. La clé secrète vient UNIQUEMENT de la
//  variable d'environnement SASPAY_SECRET_KEY (Vercel) : jamais dans le code,
//  jamais dans une réponse, jamais dans un journal.
//
//  sk_test_... = mode test (aucun argent réel), sk_live_... = production.
//
//  ÉCART À SURVEILLER : les chemins ci-dessous viennent de la documentation
//  publique et de la page « Démarrage rapide » (base https://api.saspay.me/api/v1,
//  POST /payments/softpay/, GET /payments/{id}/verify/). La référence officielle
//  (docs.saspay.me/api-reference/openapi.json) fait foi : si un chemin change,
//  il n'y a qu'ICI à corriger (CHEMINS), tout le reste passe par ce fichier.
//
//  Toutes les réponses de SasPay sont enveloppées : { success, data, code }.
// ═══════════════════════════════════════════════════════════════════════

const BASE_DEFAUT = 'https://api.saspay.me/api/v1';
const DELAI_MS = 15000;

// Chemins CONFIRMÉS par le guide d'intégration officiel de SasPay (SKILL.md) :
// POST /payments/softpay/ et GET /payments/{id}/verify/. Ne pas utiliser
// /payments/softpay/initialize/ ni /settlements/ : citées dans certaines pages
// mais absentes de la spécification OpenAPI.
const CHEMINS = {
  softpay: '/payments/softpay/',
  verifier: (id) => '/payments/' + encodeURIComponent(id) + '/verify/',
  // Code reçu par SMS APRÈS la demande (Wizall Sénégal, Coris Bénin). Corps : { otp }.
  confirmerOtp: (id) => '/payments/' + encodeURIComponent(id) + '/confirm-otp/',
  tarifs: '/pricing/my-rates/',   // réseaux, frais, réseaux qui exigent un OTP (authentifié)
  pays: '/countries/'             // public
};

// Statuts d'échec définitifs connus ou plausibles. Tout ce qui n'est ni
// SUCCESS ni dans cette liste reste « en attente » : on ne conclut à un échec
// que sur un statut qu'on reconnaît, et on n'ACTIVE que sur SUCCESS.
const STATUTS_ECHEC = new Set(['FAILED', 'CANCELLED', 'CANCELED', 'EXPIRED', 'REJECTED', 'DECLINED', 'ERROR']);

function configSaspay() {
  // SASPAY_SECRET_KEY (nom choisi ici) ou SASPAY_API_KEY (nom du guide officiel de SasPay).
  const cle = (process.env.SASPAY_SECRET_KEY || process.env.SASPAY_API_KEY || '').trim();
  if (!cle) return null;
  const base = (process.env.SASPAY_API_BASE || BASE_DEFAUT).replace(/\/+$/, '');
  return { cle, base, test: cle.startsWith('sk_test_') };
}

// INTERRUPTEUR D'ARRÊT : SASPAY_DESACTIVER=1 dans Vercel coupe le paiement en
// ligne d'un coup (création, vérification, confirmations), sans toucher au
// code. Le parcours de l'app retombe alors sur WhatsApp. À utiliser au
// moindre doute (comportement étrange de SasPay, fraude...).
function paiementDesactive() {
  return (process.env.SASPAY_DESACTIVER || '').trim() === '1';
}

// { cfg } si on peut appeler SasPay, sinon { erreur } :
// saspay_non_configure | paiement_desactive.
function configSaspayUtilisable() {
  if (paiementDesactive()) return { erreur: 'paiement_desactive' };
  const cfg = configSaspay();
  if (!cfg) return { erreur: 'saspay_non_configure' };
  return { cfg };
}

// « pending » | « reussi » | « echoue », à partir du statut brut de SasPay.
function normaliserStatut(brut) {
  const s = String(brut || '').trim().toUpperCase();
  if (s === 'SUCCESS') return 'reussi';
  if (STATUTS_ECHEC.has(s)) return 'echoue';
  return 'pending';
}

// Message lisible tiré d'une réponse d'erreur de SasPay, sans jamais y glisser
// la clé ni l'en-tête d'autorisation (on ne lit que le corps de la réponse).
// Formes d'erreur de SasPay (guide officiel) :
//   métier     {"success":false,"error":{"message":"...","code":"insufficient_balance"},"code":422}
//   validation {"champ":["message"]}, une entrée par champ
function messageErreur(corps, statut) {
  let texte = '';
  if (corps && typeof corps === 'object') {
    const err = corps.error;
    const brut = corps.message || (err && (err.message || (typeof err === 'string' ? err : ''))) || (corps.detail && (corps.detail.message || corps.detail)) || (corps.data && corps.data.message);
    if (typeof brut === 'string') texte = brut;
    if (texte && err && typeof err.code === 'string') texte += ' (' + err.code + ')';
    if (!texte) {
      // Erreur de validation : { champ: ["message", ...] }
      const champs = Object.keys(corps).filter(k => Array.isArray(corps[k]) && corps[k].length && typeof corps[k][0] === 'string');
      if (champs.length) texte = champs.slice(0, 4).map(k => k + ' : ' + corps[k][0]).join(' ; ');
    }
  }
  return (texte || 'SasPay a refusé la demande (HTTP ' + statut + ').').replace(/\s+/g, ' ').slice(0, 240);
}

async function appeler(cfg, methode, chemin, corps, enTetesExtra) {
  const ctrl = new AbortController();
  const minuteur = setTimeout(() => ctrl.abort(), DELAI_MS);
  try {
    const r = await fetch(cfg.base + chemin, {
      method: methode,
      headers: { Authorization: 'Bearer ' + cfg.cle, 'Content-Type': 'application/json', ...(enTetesExtra || {}) },
      body: corps ? JSON.stringify(corps) : undefined,
      signal: ctrl.signal
    });
    let json = null;
    try { json = await r.json(); } catch (e) { /* corps illisible */ }
    if (!r.ok) return { ok: false, statutHttp: r.status, erreur: messageErreur(json, r.status) };
    // L'enveloppe peut dire « success: false » même avec un HTTP 2xx.
    if (json && json.success === false) return { ok: false, statutHttp: r.status, erreur: messageErreur(json, r.status) };
    return { ok: true, statutHttp: r.status, data: (json && json.data) || {} };
  } catch (e) {
    return { ok: false, statutHttp: 0, erreur: e && e.name === 'AbortError' ? 'SasPay ne répond pas (délai dépassé).' : 'SasPay est injoignable.' };
  } finally {
    clearTimeout(minuteur);
  }
}

// Numéro au format international strict : +, 8 à 15 chiffres (« +22997505050 »).
function normaliserTelephone(brut) {
  const s = String(brut || '').replace(/[\s.\-()]/g, '');
  return /^\+\d{8,15}$/.test(s) ? s : null;
}

// Montant en texte à deux décimales, comme dans la documentation ("2500.00").
function formaterMontant(entier) {
  return Number(entier).toFixed(2);
}

// Crée un paiement direct. `idempotence` : identifiant UNIQUE de cette
// tentative (notre id de paiement) : un nouvel essai réseau avec le même
// identifiant ne débite jamais le client deux fois.
// SasPay peut signaler que le client doit saisir un code reçu par SMS. Le nom exact
// du signal n'est pas documenté : on reconnaît les formes probables (statut
// contenant « OTP », ou un indicateur booléen). Sert d'appoint à la liste des
// réseaux connus pour demander ce code (api/_lib/saspay-catalogue.js).
function indiceCodeSms(d) {
  if (!d || typeof d !== 'object') return false;
  if (/OTP/i.test(String(d.status || ''))) return true;
  for (const k of ['otp_required', 'requires_otp', 'otp_sent', 'awaiting_otp', 'otp_pending', 'needs_otp']) if (d[k] === true) return true;
  return /otp/i.test(String(d.next_action || d.required_action || ''));
}

async function creerPaiementSoftpay(cfg, { montant, devise, pays, reseau, description, client, idempotence, metadata, fraisMode, otp }) {
  const rep = await appeler(cfg, 'POST', CHEMINS.softpay, {
    amount: formaterMontant(montant),
    currency: devise || 'XOF',
    country: pays,
    network: reseau,
    description: String(description || '').slice(0, 120),
    customer: {
      email: client.email,
      first_name: client.prenom,
      last_name: client.nom,
      phone: client.telephone
    },
    // Renvoyé tel quel dans les confirmations (webhooks) : sert à retrouver
    // NOTRE paiement sans dépendre d'autre chose.
    ...(metadata ? { metadata } : {}),
    // DEDUCTED : le client paie EXACTEMENT le prix affiché (voir modeFrais).
    ...(fraisMode ? { fee_charge_mode: fraisMode } : {}),
    // Code de paiement généré par le client AVANT de payer (Orange Money CI et
    // Burkina) : sans lui, SasPay répond 422 prepayment_otp_missing.
    ...(otp ? { otp: String(otp) } : {})
  }, idempotence ? { 'Idempotency-Key': idempotence } : null);
  if (!rep.ok) return rep;
  const d = rep.data;
  if (!d.id) return { ok: false, statutHttp: rep.statutHttp, erreur: 'Réponse de SasPay sans identifiant de paiement.' };
  return {
    ok: true,
    id: String(d.id),
    codeSms: indiceCodeSms(d),
    statut: normaliserStatut(d.status),
    // Vide = demande envoyée sur le téléphone ; rempli = le client doit ouvrir
    // ce lien (Wave, Orange Money, Djamo, carte...).
    lien: typeof d.checkout_url === 'string' && d.checkout_url ? d.checkout_url : null,
    instructions: typeof d.instructions === 'string' ? d.instructions.slice(0, 300) : ''
  };
}

// Statut RÉEL d'un paiement, relu chez SasPay (jamais déduit d'un délai).
async function verifierPaiement(cfg, id) {
  const rep = await appeler(cfg, 'GET', CHEMINS.verifier(id));
  if (!rep.ok) return rep;
  const d = rep.data;
  return {
    ok: true,
    statut: normaliserStatut(d.status),
    statutBrut: String(d.status || ''),
    devise: d.currency ? String(d.currency) : null,
    // Montant brut s'il est renvoyé (sinon null) ; net_amount peut être
    // inférieur (frais), on ne le compare donc jamais au prix.
    montant: d.amount != null && !isNaN(parseFloat(d.amount)) ? parseFloat(d.amount) : null,
    montantNet: d.net_amount != null && !isNaN(parseFloat(d.net_amount)) ? parseFloat(d.net_amount) : null,
    // « charged » = ce que le payeur a réellement déboursé (frais compris
    // en mode ADD_ON) ; net_amount = ce qui revient au marchand. La
    // comptabilité se fait sur ces deux-là, jamais sur « amount » seul.
    montantDebite: d.charged != null && !isNaN(parseFloat(d.charged)) ? parseFloat(d.charged) : null
  };
}

// Pays et réseaux pris en charge (public, sans clé). Forme exacte non garantie :
// renvoyée telle quelle.
// Confirme un paiement avec le code reçu par SMS (POST /payments/{id}/confirm-otp/,
// corps { otp }). La forme de la réponse n'est pas documentée : on ne s'y fie pas,
// la vérité reste GET /payments/{id}/verify/ (voir verifierEtActiver).
async function confirmerCodeSms(cfg, saspayId, otp) {
  const rep = await appeler(cfg, 'POST', CHEMINS.confirmerOtp(saspayId), { otp: String(otp) });
  if (!rep.ok) return rep;
  const d = rep.data || {};
  return { ok: true, statut: d.status ? normaliserStatut(d.status) : null };
}

async function lirePays(cfg) {
  const rep = await appeler(cfg, 'GET', CHEMINS.pays);
  if (!rep.ok) return rep;
  return { ok: true, data: rep.data };
}

// ───────── Lecture de la spécification officielle (OpenAPI) ─────────
// Pour concevoir l'intégration sans deviner, on lit les champs EXACTS décrits
// par SasPay (obligatoires ou non) dans sa spécification publique.
const DOC_URL_DEFAUT = 'https://docs.saspay.me/api-reference/openapi.json';

function resoudreRef(spec, noeud, profondeur, vus) {
  if (!noeud || typeof noeud !== 'object' || profondeur > 6) return noeud;
  if (Array.isArray(noeud)) return noeud.map(n => resoudreRef(spec, n, profondeur + 1, vus));
  if (typeof noeud.$ref === 'string' && noeud.$ref.startsWith('#/')) {
    if (vus.has(noeud.$ref)) return { $ref: noeud.$ref };
    const suite = new Set(vus); suite.add(noeud.$ref);
    let cible = spec;
    for (const part of noeud.$ref.slice(2).split('/')) cible = cible && cible[part.replace(/~1/g, '/').replace(/~0/g, '~')];
    return resoudreRef(spec, cible, profondeur + 1, suite);
  }
  const sortie = {};
  for (const k of Object.keys(noeud)) {
    if (k === 'example' || k === 'examples' || k === 'x-codeSamples') continue;
    sortie[k] = resoudreRef(spec, noeud[k], profondeur + 1, vus);
  }
  return sortie;
}

function schemaCorps(spec, chemin, methode) {
  const op = spec && spec.paths && spec.paths[chemin] && spec.paths[chemin][methode];
  if (!op) return null;
  const rc = op.requestBody && op.requestBody.content;
  const json = rc && (rc['application/json'] || rc[Object.keys(rc)[0]]);
  return { resume: op.summary || op.description || null, corps: json ? resoudreRef(spec, json.schema, 0, new Set()) : null };
}
function schemaReponse(spec, chemin, methode) {
  const op = spec && spec.paths && spec.paths[chemin] && spec.paths[chemin][methode];
  const r = op && op.responses && (op.responses['200'] || op.responses['201']);
  const json = r && r.content && (r.content['application/json'] || r.content[Object.keys(r.content)[0]]);
  return json ? resoudreRef(spec, json.schema, 0, new Set()) : null;
}

// { ok, softpay, pays, tarifs } ou { ok:false, erreur }
async function lireDocumentation() {
  const url = (process.env.SASPAY_DOC_URL || DOC_URL_DEFAUT).trim();
  const ctrl = new AbortController();
  const minuteur = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return { ok: false, erreur: 'documentation illisible (HTTP ' + r.status + ')' };
    const spec = await r.json();
    // Étape « code reçu par SMS APRÈS la demande de paiement » (Wizall Sénégal, Coris
    // Bénin) : on cherche l'opération confirm-otp dans la spécification, quel que
    // soit le nom exact du paramètre d'identifiant dans son chemin.
    const chemins = (spec && spec.paths) || {};
    const cheminOtp = Object.keys(chemins).find(c => /confirm-otp/.test(c));
    const cheminVerif = Object.keys(chemins).find(c => /\/payments\/\{[^}]+\}\/verify\/?$/.test(c));
    return {
      ok: true,
      softpay: schemaCorps(spec, CHEMINS.softpay, 'post'),
      pays: schemaReponse(spec, CHEMINS.pays, 'get'),
      tarifs: schemaReponse(spec, CHEMINS.tarifs, 'get'),
      reponseCreation: schemaReponse(spec, CHEMINS.softpay, 'post'),
      confirmerOtp: cheminOtp ? { chemin: cheminOtp, requete: schemaCorps(spec, cheminOtp, 'post'), reponse: schemaReponse(spec, cheminOtp, 'post') } : null,
      reponseVerification: cheminVerif ? schemaReponse(spec, cheminVerif, 'get') : null
    };
  } catch (e) {
    return { ok: false, erreur: 'documentation injoignable' };
  } finally { clearTimeout(minuteur); }
}

// Lecture seule des réseaux et des frais du compte (authentifié), et des pays
// (public). Renvoie les données brutes de SasPay, bornées en taille : leur
// forme exacte n'est pas garantie, on les affiche telles quelles.
async function lireTarifs(cfg) {
  const rep = await appeler(cfg, 'GET', CHEMINS.tarifs);
  if (!rep.ok) return rep;
  return { ok: true, data: rep.data };
}

export {
  configSaspay,
  configSaspayUtilisable,
  paiementDesactive,
  creerPaiementSoftpay,
  verifierPaiement,
  lireTarifs,
  lirePays,
  lireDocumentation,
  confirmerCodeSms,
  indiceCodeSms,
  normaliserStatut,
  normaliserTelephone,
  formaterMontant,
  CHEMINS
};
