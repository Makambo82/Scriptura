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
const PL_WHATSAPP = 'https://wa.me/22995056424?text=';

let _plOptions = null;          // { disponible, reseaux } ; null tant qu'on ne sait pas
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
    if (j && j.ok === true) _plOptions = { disponible: !!j.disponible, reseaux: Array.isArray(j.reseaux) ? j.reseaux : [] };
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

function _plFormaterFcfa(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' FCFA';
}

// Prix affichés, miroir de ceux du serveur (api/_lib/paiements.js).
function _plPrix(etat, avecCodeExistant, planExistant) {
  if (etat.type === 'abonnement') return etat.plan === 'pro' ? 10000 : 6000;
  const grille = (avecCodeExistant && planExistant === 'creator') ? { 1: 2500, 2: 4000, 3: 6000 } : { 1: 3500, 2: 6000, 3: 9000 };
  return grille[etat.qte] || 0;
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
  if (!options || !options.disponible || !options.reseaux.length) {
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
  const reseaux = (_plOptions && _plOptions.reseaux) || [];
  const reseauHtml = reseaux.length === 1
    ? `<input type="hidden" id="plReseau" value="${_plEsc(reseaux[0].code)}"/><p class="pl-reseau">${_plEsc(reseaux[0].libelle)}</p>`
    : `<select class="ctx-input" id="plReseau" style="margin-top:8px">${reseaux.map(r => `<option value="${_plEsc(r.code)}">${_plEsc(r.libelle)}</option>`).join('')}</select>`;
  const reutiliser = peutReutiliser ? `
    <label class="pl-case"><input type="checkbox" id="plReutiliser" checked onchange="_plMajPrix()"/>
      <span>${e.type === 'abonnement' ? 'Renouveler mon abonnement actuel' : 'Ajouter les jetons à mon code actuel'} <strong>${_plEsc(compte.code)}</strong></span></label>` : '';
  _plAfficher('paiement sécurisé', e.libelle, `
    ${message ? `<div class="error-box" style="display:block;margin-bottom:12px">${_plEsc(message)}</div>` : ''}
    <p class="pl-texte">Tu reçois une demande de paiement sur ton téléphone Mobile Money. Tu la valides avec ton code secret, et ton accès s'ouvre aussitôt.</p>
    ${reutiliser}
    <div id="plChampsNouveau">
      <input type="text" class="ctx-input" id="plPrenom" placeholder="Ton prénom (il sert à créer ton code)" maxlength="20" autocomplete="given-name" style="margin-top:10px"/>
    </div>
    <input type="text" class="ctx-input" id="plNom" placeholder="Ton nom" maxlength="40" autocomplete="family-name" style="margin-top:8px"/>
    <input type="email" class="ctx-input" id="plEmail" placeholder="Ton e-mail" maxlength="120" autocomplete="email" inputmode="email" style="margin-top:8px"/>
    <input type="tel" class="ctx-input" id="plTel" placeholder="Ton numéro Mobile Money" maxlength="24" autocomplete="tel" inputmode="tel" style="margin-top:8px"/>
    ${reseauHtml}
    <button type="button" class="btn-generate pl-btn" id="plPayerBtn" onclick="lancerPaiementEnLigne()"></button>
    <a class="pl-alt" href="${_plLienWhatsApp()}" target="_blank" rel="noopener noreferrer">Je préfère payer via WhatsApp</a>`);
  _plMajPrix();
}

function _plMajPrix() {
  const e = _plEtat;
  if (!e) return;
  const compte = _plCompteActuel();
  const coche = document.getElementById('plReutiliser');
  const reutilise = !!(coche && coche.checked && compte);
  const champs = document.getElementById('plChampsNouveau');
  if (champs) champs.style.display = reutilise ? 'none' : '';
  const prix = _plPrix(e, reutilise, compte ? compte.plan : null);
  const btn = document.getElementById('plPayerBtn');
  if (btn) btn.textContent = 'Payer ' + _plFormaterFcfa(prix);
}

// Numéro saisi → format international. Sans « + » ni « 00 », on suppose le Bénin
// (+229) : « 01 97 50 50 50 » devient « +229 01 97 50 50 50 ».
function _plNormaliserTel(brut) {
  let t = String(brut || '').replace(/[\s.\-()]/g, '');
  if (t.startsWith('00')) t = '+' + t.slice(2);
  if (!t.startsWith('+')) t = '+229' + t;
  return t;
}

const _PL_ERREURS = {
  prenom_invalide: 'Indique ton prénom (des lettres seulement).',
  nom_invalide: 'Indique ton nom.',
  email_invalide: 'Indique une adresse e-mail valide.',
  telephone_invalide: 'Ce numéro n\'a pas l\'air valide. Écris-le en entier, avec l\'indicatif si tu l\'as, par exemple +229 01 97 50 50 50.',
  reseau_invalide: 'Ce réseau n\'est pas disponible.',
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

  const corps = {
    action: 'creer',
    plan: e.type === 'abonnement' ? e.plan : 'jeton',
    qte: e.type === 'pack' ? e.qte : 1,
    prenom: reutilise ? '' : val('plPrenom'),
    nom: val('plNom'), email: val('plEmail'),
    telephone: _plNormaliserTel(val('plTel')),
    reseau: val('plReseau'),
    codeExistant: reutilise ? compte.code : ''
  };
  const memo = { prenom: val('plPrenom'), nom: val('plNom'), email: val('plEmail'), tel: val('plTel'), coche: reutilise };
  btn.disabled = true;
  btn.textContent = 'Envoi de la demande…';
  let rep;
  try { rep = await _plAppel(corps); } catch (err) { rep = { ok: false, erreur: 'indisponible' }; }
  if (!_plEtat) return;
  if (!rep || rep.ok !== true) {
    let message = _PL_ERREURS[rep && rep.erreur] || 'Le paiement n\'a pas pu démarrer. Réessaie ou passe par WhatsApp.';
    if (rep && rep.erreur === 'saspay_refuse' && rep.detail) message = 'Ton opérateur a refusé la demande : ' + rep.detail;
    _plAfficherFormulaire(message);
    // On remet ce qui était saisi : une faute de frappe ne fait pas tout retaper.
    const remettre = (id, v) => { const el = document.getElementById(id); if (el && v) el.value = v; };
    remettre('plPrenom', memo.prenom); remettre('plNom', memo.nom); remettre('plEmail', memo.email); remettre('plTel', memo.tel);
    const c2 = document.getElementById('plReutiliser'); if (c2) { c2.checked = memo.coche; _plMajPrix(); }
    return;
  }
  e.id = rep.id;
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
    : `<p class="pl-texte">Une demande de paiement de <strong>${_plEsc(_plFormaterFcfa((rep && rep.montant) || 0))}</strong> vient d'être envoyée sur ton téléphone. Valide-la avec ton code secret.</p>`;
  _plAfficher('en attente de ton paiement', e.libelle, `
    ${lien}
    <p class="pl-suivi" id="plSuivi">En attente de ta validation…</p>
    <p class="pl-petit">Tu peux fermer cette fenêtre : ton code te sera montré dès que le paiement est confirmé, même si tu quittes l'application.</p>`);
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
