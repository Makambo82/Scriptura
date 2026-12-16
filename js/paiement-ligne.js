// ═══════════════════════════════════════════════════════════════════════
//  PAIEMENT EN LIGNE (Mobile Money, via SasPay)
//
//  Remplace le « WhatsApp puis attendre le code » : le créateur choisit son
//  offre, reçoit la demande de paiement sur son téléphone, la valide, et son
//  code d'accès s'affiche tout seul.
//
//  Garde-fous :
//   * Le PRIX est décidé par le serveur (api/data.js, resource=paiement) ; ce
//     qui s'affiche ici n'est qu'un rappel.
//   * Un paiement en cours est mémorisé (localStorage) : un client qui ferme
//     l'app après avoir payé retrouve son code à la réouverture, il n'est
//     jamais laissé sans accès.
//   * Si le paiement en ligne est indisponible (ou coupé par SASPAY_DESACTIVER),
//     le parcours retombe sur WhatsApp, exactement comme avant.
// ═══════════════════════════════════════════════════════════════════════

const PL_CLE_EN_COURS = 'scriptura_paiement_en_cours';
const PL_SONDAGE_MS = 4000;
const PL_ATTENTE_MAX_MS = 4 * 60 * 1000;
const PL_VALIDITE_REPRISE_MS = 48 * 60 * 60 * 1000;
const PL_WHATSAPP = 'https://wa.me/2290196159994?text=';

let _plOptions = null;          // { disponible, pays: [{ code, nom, devise, indicatif, taux, reseaux }], fraisMode } ; null tant qu'on ne sait pas
let _plEtat = null;             // { type, plan, qte, libelle, codeExistant, id, minuteur, debut }

function _plEsc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function _plLire(cle) { try { return localStorage.getItem(cle); } catch (e) { return null; } }
function _plEcrire(cle, v) { try { localStorage.setItem(cle, v); } catch (e) { /* stockage indisponible */ } }
function _plEffacer(cle) { try { localStorage.removeItem(cle); } catch (e) { /* idem */ } }

async function _plAppel(corps) {
  const r = await fetch('/api/data', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ resource: 'paiement' }, corps))
  });
  let j = null;
  try { j = await r.json(); } catch (e) { /* corps illisible */ }
  return j || { ok: false, erreur: 'indisponible' };
}

// Le paiement en ligne est-il disponible, et avec quels réseaux ? Lu une fois
// (et relu si la première lecture a échoué).
async function chargerOptionsPaiement() {
  if (_plOptions) return _plOptions;
  try {
    const j = await _plAppel({ action: 'options' });
    if (j && j.ok === true) _plOptions = { disponible: !!j.disponible, pays: Array.isArray(j.pays) ? j.pays : [], fraisMode: j.fraisMode || 'DEDUCTED' };
  } catch (e) { /* réseau : on retentera à l'ouverture de la fenêtre */ }
  return _plOptions;
}

// ───────── Ce que le créateur possède déjà (renouvellement / ajout de jetons) ─────────

function _plCompteActuel() {
  const code = (_plLire('scriptura_code') || '').trim().toUpperCase();
  if (!code) return null;
  const plan = String(_plLire('scriptura_plan') || '').trim().toLowerCase();
  const abonne = _plLire('scriptura_unlocked') === 'true' && (plan === 'creator' || plan === 'pro');
  return { code, plan: abonne ? plan : 'jeton', abonne };
}

// « 2027-01-30 » → « 30 janvier 2027 » (la date brute est gardée si elle est illisible).
function _plDateFr(iso) {
  const d = new Date(String(iso) + 'T00:00:00');
  return isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function _plFormaterNombre(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
function _plFormaterFcfa(n) { return _plFormaterNombre(n) + ' FCFA'; }

// Prix FCFA affichés, miroir de ceux du serveur (api/_lib/paiements.js).
function _plPrix(etat, avecCodeExistant, planExistant) {
  if (etat.type === 'abonnement') return etat.plan === 'pro' ? 10000 : 6000;
  const grille = (avecCodeExistant && planExistant === 'creator') ? { 1: 2500, 2: 4000, 3: 6000 } : { 1: 3500, 2: 6000, 3: 9000 };
  return grille[etat.qte] || 0;
}

// Prix dans la monnaie du pays choisi : identique en FCFA (XOF et XAF sont à
// parité) ; autre monnaie = prix FCFA x taux arrondi à la centaine, comme le
// serveur (api/_lib/saspay-catalogue.js, prixEnDevise).
function _plPrixPays(prixFcfa, pays) {
  if (!pays || pays.devise === 'XOF' || pays.devise === 'XAF') return { montant: prixFcfa, libelle: 'FCFA' };
  return { montant: Math.max(100, Math.round((prixFcfa * (pays.taux || 1)) / 100) * 100), libelle: pays.devise };
}

// Logo de l'opérateur, deviné d'après le code réseau de SasPay (mtn_bj, orange_ci,
// wave_ci, freemoney_sn...). Les fichiers sont dans assets/operateurs/ : pour
// changer un logo, il suffit de remplacer le fichier du même nom. Marque
// inconnue (nouveau réseau ajouté par SasPay) : pastille générique.
const _PL_MARQUES = ['mtn', 'orange', 'moov', 'wave', 'airtel', 'celtiis', 'djamo', 'expresso', 'free', 'wizall', 'togocel'];
function _plLogoReseau(code) {
  const prefixe = String(code || '').split('_')[0];
  // Variantes de code vues chez SasPay ou probables : freemoney_sn, tmoney_tg (T-Money, Togocel).
  const ALIAS = { freemoney: 'free', tmoney: 'togocel' };
  const marque = _PL_MARQUES.find(m => (ALIAS[prefixe] || prefixe) === m);
  return 'assets/operateurs/' + (marque || 'generique') + '.png';
}

function _plPaysChoisi() {
  const sel = document.getElementById('plPays');
  const code = sel ? sel.value : '';
  return ((_plOptions && _plOptions.pays) || []).find(p => p.code === code) || null;
}
function _plReseauChoisi() {
  const pays = _plPaysChoisi();
  const sel = document.getElementById('plReseau');
  return pays && sel && sel.value ? (pays.reseaux.find(r => r.code === sel.value) || null) : null;
}

// ───────── Fenêtre ─────────

function _plOverlay() { return document.getElementById('paiementOverlay'); }
function _plCorps() { return document.getElementById('paiementCorps'); }

function fermerPaiementEnLigne() {
  _plArreterSondage();
  const o = _plOverlay();
  if (o) o.classList.remove('active');
  _plEtat = null;
}

function _plArreterSondage() {
  if (_plEtat && _plEtat.minuteur) clearTimeout(_plEtat.minuteur);
  if (_plEtat) _plEtat.minuteur = null;
}

function _plLienWhatsApp() {
  const e = _plEtat || {};
  const msg = e.type === 'pack'
    ? 'Bonjour, je veux acheter ' + (e.libelle || 'des jetons') + ' Scriptura (diagnostic ou série)'
    : 'Bonjour, je veux le plan ' + (e.plan === 'pro' ? 'Pro' : 'Creator') + ' de Scriptura, ' + (e.plan === 'pro' ? '10.000' : '6.000') + ' FCFA/mois';
  return PL_WHATSAPP + encodeURIComponent(msg);
}

function _plAfficher(tag, titre, html) {
  const o = _plOverlay();
  const c = _plCorps();
  if (!o || !c) return;
  const t = document.getElementById('paiementTag');
  const h = document.getElementById('paiementTitre');
  if (t) t.textContent = tag;
  if (h) h.textContent = titre;
  c.innerHTML = html;
  o.classList.add('active');
}

// Point d'entrée : type 'abonnement' (plan creator|pro) ou 'pack' (qte 1|2|3).
async function ouvrirPaiementEnLigne({ type, plan, qte }) {
  _plArreterSondage();
  _plEtat = {
    type, plan: plan || null, qte: qte || 1,
    libelle: type === 'pack' ? (qte + (qte > 1 ? ' jetons' : ' jeton')) : ('Plan ' + (plan === 'pro' ? 'Pro' : 'Creator')),
    codeExistant: null, id: null, minuteur: null, debut: 0
  };
  _plAfficher('paiement sécurisé', _plEtat.libelle, '<p class="gen-note">Un instant…</p>');
  const options = await chargerOptionsPaiement();
  if (!_plEtat) return; // fenêtre fermée entre-temps
  if (!options || !options.disponible || !Array.isArray(options.pays) || !options.pays.length) {
    _plAfficherIndisponible();
    return;
  }
  _plAfficherFormulaire();
}

function _plAfficherIndisponible() {
  _plAfficher('paiement', _plEtat.libelle, `
    <p class="pl-texte">Le paiement en ligne n'est pas disponible pour le moment. Tu peux payer par Mobile Money avec nous sur WhatsApp : ton code arrive en quelques minutes.</p>
    <a class="btn-generate pl-btn" href="${_plLienWhatsApp()}" target="_blank" rel="noopener noreferrer">Payer via WhatsApp</a>`);
}

function _plAfficherFormulaire(message) {
  const e = _plEtat;
  const compte = _plCompteActuel();
  // Renouvellement d'un abonnement (Creator/Pro) ou ajout de jetons à un code :
  // proposé quand le créateur est déjà connu sur cet appareil.
  const peutReutiliser = !!compte && (e.type === 'abonnement' ? compte.abonne : compte.plan !== 'pro');
  const pays = (_plOptions && _plOptions.pays) || [];
  const reutiliser = peutReutiliser ? `
    <label class="pl-case"><input type="checkbox" id="plReutiliser" checked onchange="_plMajPrix()"/>
      <span>${e.type === 'abonnement' ? 'Renouveler mon abonnement actuel' : 'Ajouter les jetons à mon code actuel'} <strong>${_plEsc(compte.code)}</strong></span></label>` : '';
  const fraisAjoutes = _plOptions && _plOptions.fraisMode === 'ADD_ON'
    ? '<p class="pl-petit">Des frais de l\'opérateur s\'ajoutent au prix : ils sont indiqués par ton opérateur avant que tu valides.</p>' : '';
  _plAfficher('paiement sécurisé', e.libelle, `
    ${message ? `<div class="error-box" style="display:block;margin-bottom:12px">${_plEsc(message)}</div>` : ''}
    <p class="pl-texte">Choisis ton pays et ton réseau Mobile Money. Tu reçois une demande de paiement sur ton téléphone, tu la valides avec ton code secret, et ton accès s'ouvre aussitôt.</p>
    ${reutiliser}
    <select id="plPays" class="pl-select" onchange="_plChoisirPays()" aria-label="Ton pays">
      <option value="">Choisis ton pays</option>
      ${pays.map(p => `<option value="${_plEsc(p.code)}">${_plEsc(p.nom)}</option>`).join('')}
    </select>
    <div id="plReseaux" class="pl-reseaux" style="display:none"></div>
    <div id="plOtp" class="pl-otp" style="display:none">
      <p class="pl-petit" id="plOtpConsigne" style="margin:0 0 8px"></p>
      <input type="text" class="ctx-input" id="plOtpCode" placeholder="Ton code de paiement" maxlength="12" autocomplete="one-time-code" inputmode="numeric"/>
    </div>
    <p class="pl-petit" id="plSmsInfo" style="display:none">Après ta validation, ton opérateur t'envoie un code par SMS. Tu le saisiras ici pour terminer le paiement.</p>
    <div id="plChampsNouveau">
      <input type="text" class="ctx-input" id="plPrenom" placeholder="Ton prénom (il sert à créer ton code)" maxlength="20" autocomplete="given-name" style="margin-top:10px"/>
    </div>
    <div class="pl-tel" style="margin-top:8px">
      <span class="pl-indicatif" id="plIndicatif">+</span>
      <input type="tel" class="ctx-input" id="plTel" placeholder="Ton numéro Mobile Money" maxlength="24" autocomplete="tel-national" inputmode="tel"/>
    </div>
    <input type="email" class="ctx-input" id="plEmail" placeholder="E-mail (facultatif, pour un reçu)" maxlength="120" autocomplete="email" inputmode="email" style="margin-top:8px"/>
    ${fraisAjoutes}
    <button type="button" class="btn-generate pl-btn" id="plPayerBtn" onclick="lancerPaiementEnLigne()"></button>
    <a class="pl-alt" href="${_plLienWhatsApp()}" target="_blank" rel="noopener noreferrer">Je préfère payer via WhatsApp</a>`);
  // Dernier pays choisi : retrouvé d'une fois sur l'autre.
  const dernier = _plLire('scriptura_paiement_pays');
  if (dernier && pays.some(p => p.code === dernier)) document.getElementById('plPays').value = dernier;
  _plChoisirPays(true);
}

// Un pays est choisi : on affiche SES réseaux et SON indicatif.
function _plChoisirPays(depuisMemoire) {
  const pays = _plPaysChoisi();
  const zone = document.getElementById('plReseaux');
  const ind = document.getElementById('plIndicatif');
  if (!zone) return;
  if (!pays) {
    zone.style.display = 'none'; zone.innerHTML = '';
    if (ind) ind.textContent = '+';
    _plMajOtp(); _plMajPrix();
    return;
  }
  if (!depuisMemoire) _plEcrire('scriptura_paiement_pays', pays.code);
  if (ind) ind.textContent = '+' + pays.indicatif;
  // Menu déroulant maison (même format que les autres menus de l'app), un logo
  // d'opérateur devant chaque réseau : [logo] MTN Bénin.
  zone.innerHTML = '<select id="plReseau" class="pl-select" aria-label="Ton réseau Mobile Money" onchange="_plChoisirReseau(this.value)">'
    + '<option value="">Choisis ton réseau Mobile Money</option>'
    + pays.reseaux.map(r => `<option value="${_plEsc(r.code)}" data-logo="${_plLogoReseau(r.code)}">${_plEsc(r.nom)}</option>`).join('')
    + '</select>';
  zone.style.display = '';
  // Un seul réseau : déjà choisi. Sinon le dernier réseau utilisé dans ce pays.
  const memo = _plLire('scriptura_paiement_reseau_' + pays.code);
  const initial = pays.reseaux.length === 1 ? pays.reseaux[0].code : (pays.reseaux.some(r => r.code === memo) ? memo : null);
  if (initial) _plChoisirReseau(initial, true);
  else { _plMajOtp(); _plMajPrix(); }
}

function _plChoisirReseau(code, depuisMemoire) {
  const sel = document.getElementById('plReseau');
  if (sel && sel.value !== code) sel.value = code || '';
  const pays = _plPaysChoisi();
  if (pays && code && !depuisMemoire) _plEcrire('scriptura_paiement_reseau_' + pays.code, code);
  _plMajOtp();
  _plMajPrix();
}

// Réseau qui exige un code généré AVANT de payer (Orange Money CI et Burkina) :
// on affiche la consigne de SasPay, avec le montant à la place de {amount}.
function _plMajOtp() {
  const r = _plReseauChoisi();
  const zone = document.getElementById('plOtp');
  const sms = document.getElementById('plSmsInfo');
  if (sms) sms.style.display = r && r.otpSms ? '' : 'none';
  if (!zone) return;
  if (!r || !r.otp) { zone.style.display = 'none'; return; }
  const e = _plEtat;
  const compte = _plCompteActuel();
  const coche = document.getElementById('plReutiliser');
  const reutilise = !!(coche && coche.checked && compte);
  const p = _plPrixPays(_plPrix(e, reutilise, compte ? compte.plan : null), _plPaysChoisi());
  const consigne = (r.otpInstructions || 'Génère ton code de paiement sur ton téléphone avant de payer.').replace(/\{amount\}/g, String(p.montant));
  document.getElementById('plOtpConsigne').textContent = consigne;
  zone.style.display = '';
}

function _plMajPrix() {
  const e = _plEtat;
  if (!e) return;
  const compte = _plCompteActuel();
  const coche = document.getElementById('plReutiliser');
  const reutilise = !!(coche && coche.checked && compte);
  const champs = document.getElementById('plChampsNouveau');
  if (champs) champs.style.display = reutilise ? 'none' : '';
  const p = _plPrixPays(_plPrix(e, reutilise, compte ? compte.plan : null), _plPaysChoisi());
  const btn = document.getElementById('plPayerBtn');
  if (btn) btn.textContent = 'Payer ' + _plFormaterNombre(p.montant) + ' ' + p.libelle;
  _plMajOtp();
}

const _PL_ERREURS = {
  prenom_invalide: 'Indique ton prénom (des lettres seulement).',
  email_invalide: 'Cette adresse e-mail n\'a pas l\'air valide. Tu peux aussi la laisser vide.',
  telephone_invalide: 'Ce numéro n\'a pas l\'air valide. Écris-le en entier, comme sur ton téléphone.',
  pays_invalide: 'Choisis ton pays dans la liste.',
  reseau_invalide: 'Choisis ton réseau Mobile Money.',
  otp_requis: 'Ce réseau demande d\'abord un code de paiement : suis la consigne affichée, puis écris le code reçu.',
  devise_non_prise_en_charge: 'Le paiement en ligne n\'est pas encore possible dans ce pays. Passe par WhatsApp.',
  plan_inferieur: 'Ton code a déjà le plan Pro : un paiement Creator ne peut pas le rétrograder.',
  pack_non_propose_au_pro: 'Le plan Pro inclut déjà ses analyses : pas besoin de pack de jetons.',
  code_jeton_non_renouvelable: 'Ton code actuel est un code jeton : pour t\'abonner, décoche « renouveler » et crée un nouveau code.',
  code_introuvable: 'Ce code n\'existe plus. Décoche « renouveler » pour créer un nouveau code.',
  trop_de_tentatives: 'Trop de tentatives aujourd\'hui. Réessaie demain, ou passe par WhatsApp.',
  paiement_indisponible: 'Le paiement en ligne est momentanément indisponible. Passe par WhatsApp, ton code arrive en quelques minutes.',
  indisponible: 'Connexion instable, réessaie dans un instant.'
};

async function lancerPaiementEnLigne() {
  const e = _plEtat;
  const btn = document.getElementById('plPayerBtn');
  if (!e || !btn || btn.disabled) return;
  const val = (id) => ((document.getElementById(id) || {}).value || '').trim();
  const compte = _plCompteActuel();
  const coche = document.getElementById('plReutiliser');
  const reutilise = !!(coche && coche.checked && compte);
  const pays = _plPaysChoisi();
  const reseau = _plReseauChoisi();
  const memo = { pays: pays ? pays.code : '', reseau: reseau ? reseau.code : '', prenom: val('plPrenom'), tel: val('plTel'), email: val('plEmail'), otp: val('plOtpCode'), coche: reutilise };
  const reafficher = (message) => {
    _plAfficherFormulaire(message);
    // On remet ce qui était saisi : une faute de frappe ne fait pas tout retaper.
    const remettre = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
    if (memo.pays) { document.getElementById('plPays').value = memo.pays; _plChoisirPays(true); if (memo.reseau) _plChoisirReseau(memo.reseau, true); }
    remettre('plPrenom', memo.prenom); remettre('plTel', memo.tel); remettre('plEmail', memo.email); remettre('plOtpCode', memo.otp);
    const c2 = document.getElementById('plReutiliser'); if (c2) { c2.checked = memo.coche; _plMajPrix(); }
  };
  // Contrôles simples avant d'appeler le serveur (le serveur revérifie tout).
  if (!pays) return reafficher(_PL_ERREURS.pays_invalide);
  if (!reseau) return reafficher(_PL_ERREURS.reseau_invalide);

  const corps = {
    action: 'creer',
    plan: e.type === 'abonnement' ? e.plan : 'jeton',
    qte: e.type === 'pack' ? e.qte : 1,
    prenom: reutilise ? '' : memo.prenom,
    email: memo.email,
    // Le numéro est complété par l'indicatif du pays CÔTÉ SERVEUR.
    telephone: memo.tel,
    pays: pays.code, reseau: reseau.code,
    otp: reseau.otp ? memo.otp : '',
    codeExistant: reutilise ? compte.code : ''
  };
  btn.disabled = true;
  btn.textContent = 'Envoi de la demande…';
  let rep;
  try { rep = await _plAppel(corps); } catch (err) { rep = { ok: false, erreur: 'indisponible' }; }
  if (!_plEtat) return;
  if (!rep || rep.ok !== true) {
    let message = _PL_ERREURS[rep && rep.erreur] || 'Le paiement n\'a pas pu démarrer. Réessaie ou passe par WhatsApp.';
    if (rep && rep.erreur === 'saspay_refuse' && rep.detail) message = 'Ton opérateur a refusé la demande : ' + rep.detail;
    reafficher(message);
    return;
  }
  e.id = rep.id;
  e.dernierCorps = corps; // pour « Renvoyer un code »
  e.debut = Date.now();
  // Mémorisé AVANT tout le reste : si l'app se ferme maintenant, le code sera
  // retrouvé à la prochaine ouverture.
  _plEcrire(PL_CLE_EN_COURS, JSON.stringify({ id: rep.id, libelle: e.libelle, ts: Date.now() }));
  _plAfficherAttente(rep);
  _plSuivre();
}

function _plAfficherAttente(rep) {
  const e = _plEtat;
  const lien = rep && rep.lien
    ? `<a class="btn-generate pl-btn" href="${_plEsc(rep.lien)}" target="_blank" rel="noopener noreferrer">Ouvrir la page de paiement</a>
       <p class="pl-petit">Termine le paiement sur cette page, puis reviens ici : ton code s'affichera tout seul.</p>`
    : `<p class="pl-texte">Une demande de paiement de <strong>${_plEsc(_plFormaterNombre((rep && rep.montant) || 0) + ' ' + ((rep && (rep.devise === 'XOF' || rep.devise === 'XAF')) ? 'FCFA' : ((rep && rep.devise) || 'FCFA')))}</strong> vient d'être envoyée sur ton téléphone.${rep && rep.codeSms ? '' : ' Valide-la avec ton code secret.'}</p>`;
  _plAfficher('en attente de ton paiement', e.libelle, `
    ${lien}
    ${rep && rep.codeSms ? _plBlocCodeSms() : ''}
    <p class="pl-suivi" id="plSuivi">En attente de ta validation…</p>
    <p class="pl-petit">Tu peux fermer cette fenêtre : ton code te sera montré dès que le paiement est confirmé, même si tu quittes l'application.</p>`);
}

// ───────── Code reçu par SMS (Wizall, Coris...) ─────────
// Après la demande de paiement, l'opérateur envoie un code par SMS : le
// créateur le saisit ici, on le confirme, puis le vrai statut est relu. Code
// faux ou expiré : message net, le paiement reste en attente, on peut corriger
// ou redemander un code (« Renvoyer un code » relance une demande de paiement,
// qui déclenche un nouveau SMS).
const PL_RENVOI_DELAI_S = 20;
function _plBlocCodeSms() {
  return `<div class="pl-sms" id="plSms">
    <p class="pl-texte">Tu vas recevoir un code par SMS. Écris-le ici pour terminer ton paiement.</p>
    <input type="text" class="ctx-input" id="plCodeSms" placeholder="Code reçu par SMS" maxlength="12" autocomplete="one-time-code" inputmode="numeric" onkeydown="if(event.key==='Enter')_plValiderCodeSms()"/>
    <div class="error-box" id="plSmsMsg" role="alert" style="display:none;margin-top:10px"></div>
    <button type="button" class="btn-generate pl-btn" id="plCodeSmsBtn" onclick="_plValiderCodeSms()">Valider le code</button>
    <button type="button" class="pl-alt pl-alt-btn" id="plRenvoyerBtn" onclick="_plRenvoyerCode()">Renvoyer un code</button>
  </div>`;
}
function _plMsgSms(texte, ton) {
  const z = document.getElementById('plSmsMsg');
  if (!z) return;
  z.textContent = texte || '';
  z.style.display = texte ? 'block' : 'none';
  z.classList.toggle('pl-info', ton === 'info');
}
const _PL_ERREURS_CODE_SMS = {
  otp_refuse: 'Ce code est incorrect ou a expiré. Vérifie ton SMS, ou touche « Renvoyer un code ».',
  code_sms_invalide: 'Écris le code tel qu\'il figure dans le SMS, sans espace.',
  trop_de_tentatives_code: 'Trop d\'essais pour ce paiement. Touche « Renvoyer un code » pour recommencer.',
  indisponible: 'Connexion instable, réessaie dans un instant.'
};
async function _plValiderCodeSms() {
  const e = _plEtat;
  const champ = document.getElementById('plCodeSms');
  const btn = document.getElementById('plCodeSmsBtn');
  if (!e || !e.id || !champ || !btn || btn.disabled) return;
  const code = champ.value.replace(/\s+/g, '');
  if (!code) { _plMsgSms(_PL_ERREURS_CODE_SMS.code_sms_invalide); return; }
  btn.disabled = true;
  btn.textContent = 'Vérification…';
  _plMsgSms('');
  let rep;
  try { rep = await _plAppel({ action: 'confirmer-code', id: e.id, otp: code }); } catch (err) { rep = { ok: false, erreur: 'indisponible' }; }
  if (_plEtat !== e) return;
  btn.disabled = false;
  btn.textContent = 'Valider le code';
  if (rep && rep.ok === true && rep.statut === 'reussi' && rep.code) { _plArreterSondage(); _plAfficherSucces(rep); return; }
  if (rep && rep.ok === true) {
    // Code accepté mais paiement pas encore confirmé (ou échoué) : le suivi tranche tout de suite.
    _plMsgSms('Code reçu. Nous vérifions ton paiement…', 'info');
    _plArreterSondage();
    _plSuivre();
    return;
  }
  _plMsgSms(_PL_ERREURS_CODE_SMS[rep && rep.erreur] || 'La confirmation n\'a pas pu se faire. Réessaie ou touche « Renvoyer un code ».');
  champ.focus();
}
async function _plRenvoyerCode() {
  const e = _plEtat;
  const btn = document.getElementById('plRenvoyerBtn');
  if (!e || !e.dernierCorps || !btn || btn.disabled) return;
  btn.disabled = true;
  _plMsgSms('');
  let rep;
  try { rep = await _plAppel(e.dernierCorps); } catch (err) { rep = { ok: false, erreur: 'indisponible' }; }
  if (_plEtat !== e) return;
  if (!rep || rep.ok !== true) {
    btn.disabled = false;
    let message = _PL_ERREURS[rep && rep.erreur] || 'Impossible d\'envoyer un nouveau code pour le moment. Réessaie dans un instant.';
    if (rep && rep.erreur === 'saspay_refuse' && rep.detail) message = 'Ton opérateur a refusé la demande : ' + rep.detail;
    _plMsgSms(message);
    return;
  }
  // Nouvelle demande de paiement : on suit celle-là. L'ancienne, jamais confirmée, ne débite rien.
  e.id = rep.id;
  e.debut = Date.now();
  _plEcrire(PL_CLE_EN_COURS, JSON.stringify({ id: rep.id, libelle: e.libelle, ts: Date.now() }));
  const champ = document.getElementById('plCodeSms');
  if (champ) { champ.value = ''; champ.focus(); }
  _plMsgSms('Un nouveau code vient d\'être envoyé par SMS. Utilise le dernier reçu.', 'info');
  // Court délai avant un nouveau renvoi : évite de remplir le téléphone de SMS.
  let reste = PL_RENVOI_DELAI_S;
  const tic = () => {
    const b = document.getElementById('plRenvoyerBtn');
    if (!b || _plEtat !== e) return;
    if (reste <= 0) { b.disabled = false; b.textContent = 'Renvoyer un code'; return; }
    b.textContent = 'Renvoyer un code (' + reste + ' s)';
    reste--;
    setTimeout(tic, 1000);
  };
  tic();
}

async function _plSuivre() {
  const e = _plEtat;
  if (!e || !e.id) return;
  const suivi = (t) => { const z = document.getElementById('plSuivi'); if (z) z.textContent = t; };
  let rep = null;
  try { rep = await _plAppel({ action: 'statut', id: e.id }); } catch (err) { /* on réessaie */ }
  if (_plEtat !== e) return; // fenêtre fermée ou autre paiement
  if (rep && rep.ok === true && rep.statut === 'reussi' && rep.code) { _plAfficherSucces(rep); return; }
  if (rep && rep.ok === true && rep.statut === 'echoue') {
    _plEffacer(PL_CLE_EN_COURS);
    _plAfficher('paiement non abouti', e.libelle, `
      <p class="pl-texte">Le paiement n'a pas abouti (refusé, annulé ou expiré). Rien n'a été activé. Tu peux réessayer, ou payer via WhatsApp.</p>
      <button type="button" class="btn-generate pl-btn" onclick="_plAfficherFormulaire()">Réessayer</button>
      <a class="pl-alt" href="${_plLienWhatsApp()}" target="_blank" rel="noopener noreferrer">Payer via WhatsApp</a>`);
    return;
  }
  if (rep && rep.ok === true && rep.statut === 'anomalie') {
    _plEffacer(PL_CLE_EN_COURS);
    const ref = _plEsc(String(e.id).slice(0, 8).toUpperCase());
    _plAfficher('vérification en cours', e.libelle, `
      <p class="pl-texte">Ton paiement est arrivé avec un montant que nous devons vérifier à la main. Écris-nous sur WhatsApp avec ta référence <strong>${ref}</strong> : nous t'ouvrons ton accès rapidement.</p>
      <a class="btn-generate pl-btn" href="${PL_WHATSAPP}${encodeURIComponent('Bonjour, mon paiement Scriptura est à vérifier, référence ' + ref)}" target="_blank" rel="noopener noreferrer">Écrire sur WhatsApp</a>`);
    return;
  }
  if (Date.now() - e.debut > PL_ATTENTE_MAX_MS) {
    const ref = _plEsc(String(e.id).slice(0, 8).toUpperCase());
    _plAfficher('toujours en attente', e.libelle, `
      <p class="pl-texte">Nous n'avons pas encore reçu la confirmation de ton opérateur. Si tu as validé le paiement sur ton téléphone, ton code s'affichera ici dès qu'elle arrive : rouvre simplement Scriptura dans quelques minutes.</p>
      <p class="pl-petit">Ta référence : <strong>${ref}</strong>. Un souci ? Écris-nous sur WhatsApp avec cette référence.</p>
      <a class="btn-generate pl-btn" href="${PL_WHATSAPP}${encodeURIComponent('Bonjour, mon paiement Scriptura n\'est pas confirmé, référence ' + ref)}" target="_blank" rel="noopener noreferrer">Écrire sur WhatsApp</a>`);
    return;
  }
  suivi(rep && rep.erreur === 'trop_de_tentatives' ? 'Vérification momentanément suspendue, nouvel essai…' : 'En attente de ta validation…');
  e.minuteur = setTimeout(_plSuivre, PL_SONDAGE_MS);
}

function _plAfficherSucces(rep) {
  _plEffacer(PL_CLE_EN_COURS);
  _plArreterSondage();
  const code = _plEsc(rep.code);
  const detail = rep.expireLe
    ? 'Valable jusqu\'au ' + _plEsc(_plDateFr(rep.expireLe)) + '.'
    : (rep.jetons != null ? 'Tu as maintenant ' + _plEsc(rep.jetons) + ' jeton' + (rep.jetons > 1 ? 's' : '') + '.' : '');
  _plEtat = _plEtat || { type: 'abonnement', plan: null, qte: 1, libelle: '', codeExistant: null, id: null, minuteur: null, debut: 0 };
  _plAfficher('paiement confirmé', 'Ton accès est ouvert', `
    <p class="pl-texte">Voici ton code d'accès. Garde-le précieusement : c'est lui qui te reconnaît sur tous tes appareils.</p>
    <div class="pl-code" id="plCode">${code}</div>
    ${detail ? `<p class="pl-petit">${detail}</p>` : ''}
    <button type="button" class="btn-generate pl-btn" onclick="activerCodePaiement('${code}')">Activer mon accès</button>
    <button type="button" class="pl-alt pl-alt-btn" onclick="copierCodePaiement(this, '${code}')">Copier mon code</button>`);
}

function copierCodePaiement(btn, code) {
  const fin = () => { const t = btn.textContent; btn.textContent = 'Code copié'; setTimeout(() => { btn.textContent = t; }, 1800); };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(code).then(fin, () => {}); return; }
  } catch (e) { /* repli ci-dessous */ }
  const sel = window.getSelection && window.getSelection();
  const z = document.getElementById('plCode');
  if (sel && z) { const r = document.createRange(); r.selectNodeContents(z); sel.removeAllRanges(); sel.addRange(r); }
}

// Même chemin que « J'ai un code d'accès » : la connexion, le plan et la date
// sont relus par le serveur, la page se recharge.
function activerCodePaiement(code) {
  const input = document.getElementById('codeInput');
  if (input && typeof verifyCode === 'function') {
    input.value = code;
    fermerPaiementEnLigne();
    verifyCode();
    return;
  }
  _plEcrire('scriptura_code', code);
  location.reload();
}

// ───────── Branchement sur les boutons existants ─────────

// Appelé par choisirPlan / acheterPack (js/abonnement.js). Rend true si le
// parcours en ligne prend le relais, false pour laisser WhatsApp (comportement
// d'avant) : uniquement quand on SAIT déjà que le paiement en ligne est
// indisponible, sans quoi la fenêtre s'ouvre et gère elle-même le repli.
function demarrerPaiementEnLigne(spec) {
  if (_plOptions && !_plOptions.disponible) return false;
  ouvrirPaiementEnLigne(spec);
  return true;
}

// ───────── Reprise après fermeture de l'app ─────────

let _plRepriseEnCours = false;
async function reprendrePaiementEnCours() {
  if (_plRepriseEnCours || _plEtat) return;
  let memo = null;
  try { memo = JSON.parse(_plLire(PL_CLE_EN_COURS) || 'null'); } catch (e) { memo = null; }
  if (!memo || !memo.id || !memo.ts) return;
  if (Date.now() - memo.ts > PL_VALIDITE_REPRISE_MS) { _plEffacer(PL_CLE_EN_COURS); return; }
  _plRepriseEnCours = true;
  try {
    const rep = await _plAppel({ action: 'statut', id: memo.id });
    if (_plEtat) return; // le créateur a ouvert une fenêtre entre-temps
    if (rep && rep.ok === true && rep.statut === 'reussi' && rep.code) {
      _plEtat = { type: 'abonnement', plan: null, qte: 1, libelle: memo.libelle || '', codeExistant: null, id: memo.id, minuteur: null, debut: 0 };
      _plAfficherSucces(rep);
    } else if (rep && rep.ok === true && (rep.statut === 'echoue' || rep.statut === 'anomalie')) {
      _plEffacer(PL_CLE_EN_COURS);
    } else if (rep && rep.ok === false && (rep.erreur === 'paiement_introuvable' || rep.erreur === 'identifiant_invalide')) {
      _plEffacer(PL_CLE_EN_COURS);
    }
    // sinon : encore en attente ou réseau instable, on garde et on revérifiera
  } catch (e) { /* on réessaiera */ } finally { _plRepriseEnCours = false; }
}

window.addEventListener('load', () => {
  chargerOptionsPaiement();
  setTimeout(reprendrePaiementEnCours, 2500);
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') reprendrePaiementEnCours();
});
