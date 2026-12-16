// ═══════════════════════════════════════════════════════════════════════
//  CARTE « PAIEMENT SASPAY » DU TABLEAU DE BORD (réservée au fondateur)
//
//  Banc d'essai du paiement en ligne : rien n'est encore ouvert aux
//  créateurs. Le fondateur lance un paiement (mode test, aucun argent réel
//  tant que la clé est une sk_test_), valide la demande sur le téléphone, et
//  voit ici le code d'accès créé une fois SasPay confirmé « SUCCESS ».
//
//  Tout passe par admin-stats (api/data.js) : la clé SasPay ne quitte jamais
//  le serveur. Le prix n'est jamais envoyé : il est décidé côté serveur.
// ═══════════════════════════════════════════════════════════════════════

let _paiementEtat = null;           // { configure, mode } ou null tant que non chargé
let _paiementEnCours = null;        // { id, minuteur, debut }
const PAIEMENT_SONDAGE_MS = 4000;
const PAIEMENT_ATTENTE_MAX_MS = 3 * 60 * 1000;

function _paiementEsc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const _PAIEMENT_ERREURS = {
  plan_invalide: 'Offre invalide.',
  quantite_invalide: 'Quantité invalide (1, 2 ou 3 jetons).',
  pack_non_propose_au_pro: 'Un abonné Pro n\'achète pas de pack de jetons.',
  prenom_invalide: 'Indique un prénom (lettres seulement), ou un code existant.',
  nom_invalide: 'Indique un nom.',
  email_invalide: 'Indique une adresse e-mail valide.',
  telephone_invalide: 'Numéro invalide : écris-le en entier ou en format international, par exemple +22997505050.',
  otp_requis: 'Ce réseau exige un code de paiement préalable (champ « Code OTP »).',
  devise_non_prise_en_charge: 'Devise non prise en charge pour ce pays (taux manquant dans SASPAY_TAUX).',
  reseau_invalide: 'Réseau non ouvert pour ce pays chez SasPay (voir « Voir les pays, réseaux et frais »).',
  pays_invalide: 'Pays non ouvert chez SasPay ou hors Afrique francophone (code à deux lettres, par exemple BJ, CI, SN).',
  code_introuvable: 'Ce code existant est introuvable.',
  code_jeton_non_renouvelable: 'Un code jeton ne se renouvelle pas : choisis un pack de jetons.',
  saspay_non_configure: 'La clé SasPay n\'est pas configurée (variable SASPAY_SECRET_KEY dans Vercel).',
  paiement_desactive: 'Le paiement en ligne est coupé (variable SASPAY_DESACTIVER = 1 dans Vercel).',
  plan_inferieur: 'Ce code a déjà un plan supérieur : un paiement ne rétrograde jamais.',
  trop_de_tentatives: 'Trop de tentatives aujourd\'hui, réessaie demain.',
  enregistrement_impossible: 'Impossible d\'enregistrer le paiement : la table « paiements » existe-t-elle dans Supabase ?',
  indisponible: 'Service indisponible, réessaie.'
};

function _paiementMessage(rep) {
  if (!rep) return 'Réponse vide.';
  if (rep.erreur === 'saspay_refuse') return 'SasPay a refusé la demande : ' + (rep.detail || 'sans détail') ;
  if (rep.erreur === 'activation_echouee') return 'Paiement reçu mais l\'accès n\'a pas pu être créé (' + (rep.detail || '?') + '). Réessaie : rien n\'est perdu.';
  if (rep.erreur === 'verification_impossible') return 'Statut illisible chez SasPay pour l\'instant (' + (rep.detail || '?') + ').';
  if (rep.erreur === 'indisponible' && (rep.http || rep.detail)) {
    return 'Service indisponible' + (rep.http ? ' (HTTP ' + rep.http + ')' : '') + (rep.detail ? ' : ' + rep.detail : '') + '. Réessaie.';
  }
  return _PAIEMENT_ERREURS[rep.erreur] || ('Erreur : ' + (rep.erreur || 'inconnue'));
}

function carteSaspayHTML() {
  const e = _paiementEtat;
  const badge = !e ? '' : (!e.configure
    ? '<span class="ds-tag" style="margin-left:8px">non configuré</span>'
    : (e.desactive
      ? '<span class="ds-tag" style="margin-left:8px;color:var(--gold)">coupé</span>'
      : (e.mode === 'test'
        ? '<span class="ds-tag-ok" style="margin-left:8px">mode test</span>'
        : '<span class="ds-tag-ok" style="margin-left:8px">production</span>')));
  const aide = e && !e.configure
    ? '<p class="gen-note" style="margin-top:10px">Ajoute la clé SasPay dans Vercel (Settings, Environment Variables, <strong>SASPAY_SECRET_KEY</strong>), puis redéploie.</p>'
    : (e && e.desactive
      ? '<p class="gen-note" style="margin-top:10px">Le paiement en ligne est coupé par la variable <strong>SASPAY_DESACTIVER</strong>. Les créateurs passent par WhatsApp. Retire la variable et redéploie pour le rouvrir.</p>'
      : '');
  return `<div class="score-card" id="carteSaspay">
    <div class="score-title">Paiement <span style="text-transform:none">SasPay</span>${badge}</div>
    <p class="gen-note" style="margin-top:6px">Paiement en ligne des créateurs. Ici tu peux lancer un vrai paiement pour toi (argent réel en production). Le prix est fixé côté serveur.</p>
    ${aide}
    <div class="btn-grid" style="margin-top:12px">
      <button type="button" class="grid-btn active" data-paiement-plan="creator" onclick="choisirPlanPaiement('creator', this)">Creator</button>
      <button type="button" class="grid-btn" data-paiement-plan="pro" onclick="choisirPlanPaiement('pro', this)">Pro</button>
      <button type="button" class="grid-btn" data-paiement-plan="jeton" onclick="choisirPlanPaiement('jeton', this)">Jetons</button>
    </div>
    <div class="btn-grid" id="paiementQte" style="margin-top:10px;display:none">
      <button type="button" class="grid-btn active" data-paiement-qte="1" onclick="choisirQtePaiement(this)">1 jeton</button>
      <button type="button" class="grid-btn" data-paiement-qte="2" onclick="choisirQtePaiement(this)">2 jetons</button>
      <button type="button" class="grid-btn" data-paiement-qte="3" onclick="choisirQtePaiement(this)">3 jetons</button>
    </div>
    <input type="text" class="ctx-input" id="paiementPrenom" placeholder="Prénom (nouveau code)" maxlength="20" style="margin-top:10px;text-transform:uppercase"/>
    <input type="text" class="ctx-input" id="paiementNom" placeholder="Nom" maxlength="40" style="margin-top:8px"/>
    <input type="email" class="ctx-input" id="paiementEmail" placeholder="E-mail" maxlength="120" style="margin-top:8px"/>
    <input type="tel" class="ctx-input" id="paiementTel" placeholder="+22997505050" maxlength="20" style="margin-top:8px"/>
    <input type="text" class="ctx-input" id="paiementPays" value="BJ" placeholder="Pays, ex. BJ, CI, SN" maxlength="2" style="margin-top:8px;text-transform:uppercase"/>
    <input type="text" class="ctx-input" id="paiementReseau" value="mtn_bj" placeholder="Réseau, ex. mtn_bj, orange_ci" maxlength="30" style="margin-top:8px"/>
    <input type="text" class="ctx-input" id="paiementOtp" placeholder="Code OTP (réseaux qui l'exigent)" maxlength="12" style="margin-top:8px"/>
    <input type="text" class="ctx-input" id="paiementCodeExistant" placeholder="Code existant (facultatif)" maxlength="30" style="margin-top:8px;text-transform:uppercase"/>
    <button type="button" class="btn-generate" style="margin-top:12px;width:100%" id="paiementBtn" onclick="lancerPaiementSaspay()">Lancer le paiement</button>
    <button type="button" class="grid-btn" style="margin-top:10px;width:100%" id="paiementReseauxBtn" onclick="voirReseauxPaiement()">Voir les pays, réseaux et frais</button>
    <div id="paiementResultat" style="display:none;margin-top:12px;border-top:1px solid var(--border-soft);padding-top:12px"></div>
  </div>`;
}

function choisirPlanPaiement(plan, btn) {
  const zone = btn.parentElement;
  zone.querySelectorAll('.grid-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const qte = document.getElementById('paiementQte');
  if (qte) qte.style.display = plan === 'jeton' ? '' : 'none';
}

function choisirQtePaiement(btn) {
  btn.parentElement.querySelectorAll('.grid-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

function _paiementQteChoisie() {
  const b = document.querySelector('#paiementQte [data-paiement-qte].active');
  return b ? parseInt(b.getAttribute('data-paiement-qte'), 10) || 1 : 1;
}

let _paiementDernierTexte = '';

function copierReseauxPaiement() {
  const btn = document.getElementById('paiementCopierBtn');
  const fin = () => { if (btn) { const t = btn.textContent; btn.textContent = 'Copié'; setTimeout(() => { btn.textContent = t; }, 1800); } };
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(_paiementDernierTexte).then(fin, () => {}); return; }
  } catch (e) { /* repli : sélection manuelle ci-dessous */ }
  const z = document.querySelector('#paiementResultat pre');
  const sel = window.getSelection && window.getSelection();
  if (z && sel) { const r = document.createRange(); r.selectNodeContents(z); sel.removeAllRanges(); sel.addRange(r); }
}

// Réseaux (codes à saisir dans « Réseau ») et frais du compte SasPay, tels que
// SasPay les renvoie : lecture seule.
async function voirReseauxPaiement() {
  const btn = document.getElementById('paiementReseauxBtn');
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  _paiementDernierTexte = '';
  const parties = ['pays', 'tarifs', 'doc'];
  const blocs = parties.map(() => '<p class="gen-note">Lecture en cours…</p>');
  const rendre = () => _paiementAfficher(
    '<p class="gen-note">Lecture directe chez SasPay. Quand tout est affiché, touche « Copier tout » pour l\'envoyer.</p>'
    + '<button type="button" class="grid-btn" style="margin:8px 0;width:100%" id="paiementCopierBtn" onclick="copierReseauxPaiement()">Copier tout</button>'
    + blocs.join(''));
  rendre();
  const textes = [];
  // Trois requêtes indépendantes : une lenteur ou un échec n'en bloque pas une autre.
  await Promise.all(parties.map(async (partie, i) => {
    let titre = partie, texte = '';
    try {
      const rep = await _paiementAppel({ action: 'paiement-reseaux', partie });
      if (rep && rep.ok === true && rep.section) { titre = rep.section.titre; texte = rep.section.texte + (rep.section.tronque ? '\n[tronqué]' : ''); }
      else { titre = 'Lecture « ' + partie + ' »'; texte = 'Échec : ' + _paiementMessage(rep); }
    } catch (e) { titre = 'Lecture « ' + partie + ' »'; texte = 'Échec : connexion interrompue, réessaie.'; }
    textes[i] = '## ' + titre + '\n' + texte;
    blocs[i] = '<p class="gen-note" style="margin-top:12px"><strong>' + _paiementEsc(titre) + '</strong></p>'
      + '<pre style="white-space:pre-wrap;word-break:break-word;font-size:0.72rem;max-height:240px;overflow:auto;margin-top:6px;color:var(--text-secondary)">' + _paiementEsc(texte) + '</pre>';
    _paiementDernierTexte = textes.filter(Boolean).join('\n\n');
    rendre();
  }));
  btn.disabled = false;
}

function _paiementPlanChoisi() {
  const b = document.querySelector('#carteSaspay [data-paiement-plan].active');
  return b ? b.getAttribute('data-paiement-plan') : 'creator';
}

async function _paiementAppel(corps) {
  const r = await fetch('/api/data', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ resource: 'admin-stats', code_acces: localStorage.getItem('scriptura_code') || null }, corps))
  });
  let j = null;
  try { j = await r.json(); } catch (e) { /* corps illisible */ }
  if (!r.ok) return { ok: false, erreur: 'indisponible', http: r.status, detail: (j && j.error && j.error.message) || '' };
  return j;
}

function _paiementAfficher(html) {
  const z = document.getElementById('paiementResultat');
  if (!z) return;
  z.innerHTML = html;
  z.style.display = 'block';
}

async function chargerEtatPaiement() {
  try {
    const j = await _paiementAppel({ action: 'paiement-etat' });
    if (!j || j.ok !== true) return;
    _paiementEtat = { configure: !!j.configure, mode: j.mode, desactive: !!j.desactive };
    const carte = document.getElementById('carteSaspay');
    if (carte) {
      // Remplace seulement l'en-tête : les champs déjà saisis ne sont pas touchés.
      const frais = document.createElement('div');
      frais.innerHTML = carteSaspayHTML();
      const titre = carte.querySelector('.score-title');
      const nouveau = frais.querySelector('.score-title');
      if (titre && nouveau) titre.innerHTML = nouveau.innerHTML;
      const ancienneAide = carte.querySelector('.gen-note + .gen-note');
      const nouvelleAide = frais.querySelector('.gen-note + .gen-note');
      if (!ancienneAide && nouvelleAide) carte.querySelector('.gen-note').insertAdjacentElement('afterend', nouvelleAide);
    }
  } catch (e) { /* carte laissée telle quelle */ }
}

function _paiementArreterSondage() {
  if (_paiementEnCours && _paiementEnCours.minuteur) clearTimeout(_paiementEnCours.minuteur);
  _paiementEnCours = null;
  const btn = document.getElementById('paiementBtn');
  if (btn) btn.disabled = false;
}

async function lancerPaiementSaspay() {
  const btn = document.getElementById('paiementBtn');
  if (!btn || btn.disabled) return;
  const val = (id) => (document.getElementById(id) || {}).value || '';
  const plan = _paiementPlanChoisi();
  const corps = {
    action: 'paiement-creer', plan,
    qte: plan === 'jeton' ? _paiementQteChoisie() : 1,
    prenom: val('paiementPrenom').trim(), nom: val('paiementNom').trim(),
    email: val('paiementEmail').trim(), telephone: val('paiementTel').trim(),
    reseau: val('paiementReseau').trim(), pays: (val('paiementPays').trim() || 'BJ').toUpperCase(), otp: val('paiementOtp').trim(),
    codeExistant: val('paiementCodeExistant').trim()
  };
  btn.disabled = true;
  _paiementAfficher('<p class="gen-note">Envoi de la demande à SasPay…</p>');
  try {
    const rep = await _paiementAppel(corps);
    if (!rep || rep.ok !== true) { _paiementAfficher('<div class="error-box" style="display:block">' + _paiementEsc(_paiementMessage(rep)) + '</div>'); btn.disabled = false; return; }
    const lien = rep.lien
      ? `<p class="gen-note" style="margin-top:8px">Le client doit ouvrir ce lien : <a href="${_paiementEsc(rep.lien)}" target="_blank" rel="noopener noreferrer" style="color:var(--gold-light)">page de paiement</a></p>`
      : '<p class="gen-note" style="margin-top:8px">Demande envoyée sur le téléphone : valide-la avec ton code.</p>';
    _paiementAfficher(`<p><strong>${_paiementEsc(rep.montant)} ${_paiementEsc(rep.devise)}</strong>, en attente de confirmation…</p>${lien}<p class="gen-note" id="paiementSuivi" style="margin-top:8px">Vérification du statut chez SasPay…</p>`);
    _paiementEnCours = { id: rep.id, minuteur: null, debut: Date.now() };
    _paiementSuivre();
  } catch (e) {
    _paiementAfficher('<div class="error-box" style="display:block">Service indisponible, réessaie.</div>');
    btn.disabled = false;
  }
}

async function _paiementSuivre() {
  const cour = _paiementEnCours;
  if (!cour) return;
  const suivi = (t) => { const z = document.getElementById('paiementSuivi'); if (z) z.textContent = t; };
  try {
    const rep = await _paiementAppel({ action: 'paiement-statut', id: cour.id });
    if (_paiementEnCours !== cour) return; // un autre paiement a pris la place
    if (rep && rep.ok === true && rep.statut === 'reussi' && rep.code) {
      const detail = rep.expireLe ? ' (valable jusqu\'au ' + _paiementEsc(rep.expireLe) + ')' : (rep.jetons != null ? ' (' + _paiementEsc(rep.jetons) + ' jeton(s) au total)' : '');
      _paiementAfficher(`<p style="color:var(--emerald-light)"><strong>Paiement réussi.</strong></p>
        <p style="margin-top:8px">Code d'accès : <strong style="font-size:1.15rem;letter-spacing:.06em">${_paiementEsc(rep.code)}</strong>${detail}</p>
        <p class="gen-note" style="margin-top:8px">Le code a été créé (ou mis à jour) dans les abonnés.</p>`);
      _paiementArreterSondage();
      return;
    }
    if (rep && rep.ok === true && (rep.statut === 'echoue' || rep.statut === 'anomalie')) {
      _paiementAfficher('<div class="error-box" style="display:block">' + (rep.statut === 'anomalie'
        ? 'Paiement reçu avec un montant ou une devise inattendus : aucun accès créé. À vérifier dans SasPay.'
        : 'Le paiement a échoué ou a été refusé. Rien n\'a été activé.') + '</div>');
      _paiementArreterSondage();
      return;
    }
    if (rep && rep.ok === false && rep.erreur !== 'verification_impossible' && rep.erreur !== 'indisponible') {
      _paiementAfficher('<div class="error-box" style="display:block">' + _paiementEsc(_paiementMessage(rep)) + '</div>');
      _paiementArreterSondage();
      return;
    }
    if (Date.now() - cour.debut > PAIEMENT_ATTENTE_MAX_MS) {
      suivi('Toujours en attente après 3 minutes. Tu peux relancer la vérification en rouvrant le Tableau de bord, ou refaire un essai.');
      _paiementArreterSondage();
      return;
    }
    suivi('En attente de la validation sur le téléphone…');
  } catch (e) {
    suivi('Vérification momentanément impossible, nouvel essai…');
  }
  if (_paiementEnCours === cour) cour.minuteur = setTimeout(_paiementSuivre, PAIEMENT_SONDAGE_MS);
}
