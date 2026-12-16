// ═══════════════════════════════════════════════════════════════════════
//  CATALOGUE DES PAYS ET RÉSEAUX DE PAIEMENT (lu en direct chez SasPay)
//
//  Le créateur choisit son pays, l'app propose les réseaux Mobile Money de CE
//  pays (Orange, MTN, Wave, Moov, Celtiis...). Rien n'est écrit en dur côté
//  réseaux : la liste vient de GET /pricing/my-rates/ (les réseaux ouverts sur
//  le compte du marchand, avec leurs frais et leurs exigences d'OTP). Un
//  réseau ajouté par SasPay apparaît tout seul, un réseau fermé disparaît.
//
//  Ce qu'on GARDE :
//   * un pays de la liste des pays francophones d'Afrique ci-dessous ;
//   * un réseau dont l'encaissement (payin) est disponible ET qui a une grille
//     de frais (une grille vide veut dire « pas encore ouvert ») ;
//   * une devise que l'on sait facturer : XOF et XAF (1 FCFA = 1 FCFA, les
//     deux monnaies sont à parité), ou une autre devise SEULEMENT si le
//     propriétaire a fixé un taux (SASPAY_TAUX, ex. « GNF:15 » : 1 FCFA = 15
//     GNF). Sans taux, pas de prix honnête : le pays n'est pas proposé.
//   * hors liste d'exclusion SASPAY_RESEAUX_EXCLUS (ex. « mobi_cash_ml »), pour
//     couper un réseau qui poserait problème sans toucher au code.
//
//  Cache de 10 minutes (la limite de SasPay est de 300 appels par minute) ; si
//  SasPay ne répond plus, le dernier catalogue connu est gardé jusqu'à 24 h.
// ═══════════════════════════════════════════════════════════════════════

import { lireTarifs } from './saspay.js';

// Pays francophones d'Afrique (code ISO → indicatif téléphonique). Un pays n'est
// proposé que s'il figure ICI et que SasPay y offre au moins un réseau.
const PAYS_FRANCOPHONES = {
  BJ: '229', BF: '226', CI: '225', GN: '224', ML: '223', NE: '227', SN: '221', TG: '228', MR: '222', GW: '245',
  CM: '237', CG: '242', GA: '241', CD: '243', CF: '236', TD: '235', DJ: '253', KM: '269', MG: '261', BI: '257'
};

const DEVISES_PARITE_FCFA = new Set(['XOF', 'XAF']);
const DUREE_CACHE_MS = 10 * 60 * 1000;
const DUREE_SECOURS_MS = 24 * 60 * 60 * 1000;

// « GNF:15,CDF:4.5 » → { GNF: 15, CDF: 4.5 }
function tauxConfigures() {
  const sortie = {};
  for (const part of String(process.env.SASPAY_TAUX || '').split(',')) {
    const [devise, valeur] = part.split(':').map(x => (x || '').trim());
    const t = parseFloat(valeur);
    // Taux >= 1 seulement (1 FCFA vaut au moins 1 unité : GNF, CDF...). Une devise forte
    // (USD, EUR) donnerait des prix à virgule, que la base et l'arrondi ne gèrent pas.
    if (/^[A-Z]{3}$/.test(devise || '') && t >= 1 && isFinite(t)) sortie[devise] = t;
  }
  return sortie;
}

function reseauxExclus() {
  return new Set(String(process.env.SASPAY_RESEAUX_EXCLUS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
}

// Mode de facturation des frais : DEDUCTED (par défaut) = le client paie
// EXACTEMENT le prix affiché, les frais d'opérateur sont déduits de ce qui
// revient au marchand ; ADD_ON = les frais s'ajoutent à ce que paie le client.
// DEDUCTED est le défaut : un prix affiché doit être le prix payé, et le code
// OTP d'Orange Money est généré POUR un montant précis.
// Réseaux dont le client reçoit un code par SMS APRÈS la demande de paiement, à
// saisir dans l'app (Wizall Sénégal, Coris Bénin). Marques, par préfixe du code
// réseau ; réglable avec SASPAY_RESEAUX_OTP_SMS (liste séparée par des virgules).
function marquesCodeSms() {
  const brut = process.env.SASPAY_RESEAUX_OTP_SMS;
  return new Set(String(brut == null ? 'wizall,coris' : brut).split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
}
function reseauDemandeCodeSms(codeReseau) {
  return marquesCodeSms().has(String(codeReseau || '').toLowerCase().split('_')[0]);
}
// Ces réseaux (Wizall, Coris) sont MASQUÉS tant que le propriétaire n'a pas fait
// un test réel d'achat : l'étape du code SMS est codée et testée, mais SasPay ne
// documente pas la réponse de confirmation. SASPAY_ACTIVER_CODE_SMS=1 les rend
// disponibles. Un code SMS signalé seulement par SasPay à la création (réseau
// non listé ici) n'est pas concerné.
function codeSmsActive() {
  return String(process.env.SASPAY_ACTIVER_CODE_SMS || '').trim() === '1';
}

function modeFrais() {
  return (process.env.SASPAY_FRAIS || '').trim().toUpperCase() === 'ADD_ON' ? 'ADD_ON' : 'DEDUCTED';
}

// Prix dans la devise du pays. XOF/XAF : identique. Autre devise : prix FCFA ×
// taux, arrondi à la centaine (un prix doit rester lisible). null si on ne sait
// pas facturer cette devise.
function prixEnDevise(prixFcfa, pays) {
  if (!pays) return null;
  if (DEVISES_PARITE_FCFA.has(pays.devise)) return prixFcfa;
  if (!(pays.taux > 0)) return null;
  return Math.max(100, Math.round((prixFcfa * pays.taux) / 100) * 100);
}

// Lignes de /pricing/my-rates/ → catalogue. Fonction pure (testée sur les
// vraies données de SasPay).
function construireCatalogue(lignes, { exclus = reseauxExclus(), taux = tauxConfigures() } = {}) {
  const parPays = new Map();
  for (const l of Array.isArray(lignes) ? lignes : []) {
    if (!l || typeof l !== 'object') continue;
    const code = String(l.country_code || '').toUpperCase();
    const indicatif = PAYS_FRANCOPHONES[code];
    if (!indicatif) continue;
    const reseau = String(l.network_code || '').toLowerCase();
    if (!/^[a-z0-9_]{2,40}$/.test(reseau) || exclus.has(reseau)) continue;
    if (reseauDemandeCodeSms(reseau) && !codeSmsActive()) continue;
    const payin = l.payin;
    if (!payin || payin.available !== true || !Array.isArray(payin.tiers) || !payin.tiers.length) continue;
    const devise = String(l.currency || '').toUpperCase();
    if (!/^[A-Z]{3}$/.test(devise)) continue;
    const tauxPays = DEVISES_PARITE_FCFA.has(devise) ? 1 : (taux[devise] || null);
    if (!tauxPays) continue; // pas de prix honnête dans cette devise

    if (!parPays.has(code)) {
      parPays.set(code, { code, nom: String(l.country_name || code), devise, indicatif, taux: tauxPays, reseaux: [] });
    }
    const p = parPays.get(code);
    if (p.devise !== devise) continue; // un pays, une devise : on garde la première rencontrée
    if (p.reseaux.some(r => r.code === reseau)) continue;
    const otp = payin.otp_required === true;
    p.reseaux.push({
      code: reseau,
      nom: String(l.network_name || reseau),
      otp,
      otpInstructions: otp ? String(payin.otp_instructions || '').slice(0, 400) : '',
      otpSms: reseauDemandeCodeSms(reseau)
    });
  }
  return Array.from(parPays.values())
    .filter(p => p.reseaux.length)
    .map(p => ({ ...p, reseaux: p.reseaux.sort((a, b) => a.nom.localeCompare(b.nom, 'fr')) }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

let _cache = null; // { catalogue, le }

// Catalogue courant ou null (SasPay injoignable et aucun catalogue récent).
async function catalogueDePaiement(cfgSaspay, { forcer = false } = {}) {
  const maintenant = Date.now();
  // SASPAY_CATALOGUE_SANS_CACHE=1 : aide aux tests uniquement (chaque appel relit SasPay).
  const sansCache = forcer || process.env.SASPAY_CATALOGUE_SANS_CACHE === '1';
  if (!sansCache && _cache && maintenant - _cache.le < DUREE_CACHE_MS) return _cache.catalogue;
  const rep = await lireTarifs(cfgSaspay);
  if (rep.ok && Array.isArray(rep.data)) {
    _cache = { catalogue: construireCatalogue(rep.data), le: maintenant };
    return _cache.catalogue;
  }
  // SasPay ne répond pas : le dernier catalogue connu sert de secours.
  if (_cache && maintenant - _cache.le < DUREE_SECOURS_MS) return _cache.catalogue;
  return null;
}

function _viderCacheCatalogue() { _cache = null; }

// Téléphone au format international, selon le pays choisi. « 01 97 50 50 50 »
// au Bénin → +2290197505050 ; « +225 07 07 07 07 07 » reste tel quel ; « 00225… »
// devient « +225… ». Les zéros de tête font partie du numéro (Bénin et Côte
// d'Ivoire ont des numéros à 10 chiffres commençant par 0). null si invalide.
function normaliserTelephonePays(brut, indicatif) {
  let t = String(brut || '').replace(/[\s.\-()]/g, '');
  if (t.startsWith('00')) t = '+' + t.slice(2);
  if (!t.startsWith('+')) {
    const chiffres = t.replace(/\D/g, '');
    // Déjà précédé de l'indicatif, sans « + » (ex. « 22997505050 ») ?
    t = (chiffres.startsWith(indicatif) && chiffres.length >= indicatif.length + 8) ? '+' + chiffres : '+' + indicatif + chiffres;
  }
  return /^\+\d{8,15}$/.test(t) ? t : null;
}

export {
  PAYS_FRANCOPHONES,
  construireCatalogue,
  catalogueDePaiement,
  prixEnDevise,
  modeFrais,
  tauxConfigures,
  reseauDemandeCodeSms,
  codeSmsActive,
  normaliserTelephonePays,
  _viderCacheCatalogue
};
