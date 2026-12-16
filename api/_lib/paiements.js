// ═══════════════════════════════════════════════════════════════════════
//  PAIEMENTS EN LIGNE : de la demande de paiement à l'activation de l'accès
//
//  Table `paiements` (voir supabase/paiements.sql, service_role seulement).
//  Règles qui ne bougent pas :
//   1. LE PRIX EST DÉCIDÉ ICI, côté serveur, jamais lu dans la requête du
//      navigateur (sinon n'importe qui paierait 1 FCFA un abonnement Pro).
//   2. UN PAIEMENT N'ACTIVE RIEN TANT QUE SASPAY N'A PAS DIT « SUCCESS » :
//      le statut est relu chez SasPay, jamais déduit d'un délai ni d'un
//      message du navigateur.
//   3. L'ACTIVATION N'A LIEU QU'UNE FOIS, même si deux requêtes arrivent en
//      même temps (le navigateur qui interroge deux fois, plus tard un
//      webhook) : elle est « réservée » par une mise à jour atomique de la
//      ligne (active_le passe de NULL à la date), seul le gagnant crée le
//      code. Un échec d'activation libère la réservation pour réessayer.
//   4. Le téléphone du client part chez SasPay, jamais en clair chez nous
//      (seuls les derniers chiffres sont gardés pour s'y retrouver).
// ═══════════════════════════════════════════════════════════════════════

import { randomUUID } from 'node:crypto';
import { creerPaiementSoftpay, verifierPaiement, confirmerCodeSms } from './saspay.js';
import { prixEnDevise, modeFrais, normaliserTelephonePays } from './saspay-catalogue.js';

const PRIX = {
  creator: 6000,
  pro: 10000,
  // Packs de jetons, mêmes tarifs que PACKS_AUDIT (js/abonnement.js) : un
  // abonné Creator paie moins cher qu'un visiteur sans abonnement.
  jetonCreator: { 1: 2500, 2: 4000, 3: 6000 },
  jetonVisiteur: { 1: 3500, 2: 6000, 3: 9000 }
};

const DUREE_ABONNEMENT_JOURS = 30;
const LETTRES_PRENOM = /[^A-ZÀÂÄÉÈÊËÏÎÔÖÙÛÜŸÇ]/g;

function entetes(cle) {
  return { apikey: cle, Authorization: 'Bearer ' + cle, 'Content-Type': 'application/json' };
}

async function sb(cfg, methode, chemin, corps, prefer) {
  const r = await fetch(cfg.url + '/rest/v1/' + chemin, {
    method: methode,
    headers: { ...entetes(cfg.key), ...(prefer ? { Prefer: prefer } : {}) },
    body: corps ? JSON.stringify(corps) : undefined
  });
  let data = null;
  try { data = await r.json(); } catch (e) { /* 204 ou corps vide */ }
  return { ok: r.ok, statut: r.status, data };
}

async function ligneAbonne(cfg, code) {
  const r = await sb(cfg, 'GET', 'abonnes?code=ilike.' + encodeURIComponent(code) + '&select=code,plan,expire_le,jetons_audit');
  return r.ok && Array.isArray(r.data) && r.data[0] ? r.data[0] : null;
}

// ───────── Prix ─────────

// Renvoie { montant, libelle } ou { erreur }. `planExistant` : plan du code
// déjà détenu (jeton/renouvellement), lu en base par l'appelant.
function calculerOffre({ plan, qte, planExistant }) {
  if (plan === 'creator' || plan === 'pro') {
    return { montant: PRIX[plan], libelle: 'Abonnement ' + (plan === 'pro' ? 'Pro' : 'Creator') + ', 1 mois', qte: 1 };
  }
  if (plan === 'jeton') {
    const n = parseInt(qte, 10);
    if (![1, 2, 3].includes(n)) return { erreur: 'quantite_invalide' };
    const p = String(planExistant || '').toLowerCase();
    if (p === 'pro') return { erreur: 'pack_non_propose_au_pro' };
    const grille = p === 'creator' ? PRIX.jetonCreator : PRIX.jetonVisiteur;
    return { montant: grille[n], libelle: n + (n > 1 ? ' jetons' : ' jeton'), qte: n };
  }
  return { erreur: 'plan_invalide' };
}

// ───────── Codes d'accès ─────────

// Même convention que « Ajouter un abonné » (api/data.js) : PRÉNOM + lettre,
// chiffre, lettre, chiffre (ex. AWA3M8).
function prenomNettoye(brut) {
  return String(brut || '').trim().toUpperCase().replace(LETTRES_PRENOM, '').slice(0, 20);
}
function genererCode(prenom) {
  const L = () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 26)];
  const C = () => '0123456789'[Math.floor(Math.random() * 10)];
  return prenom + L() + C() + L() + C();
}
async function codeLibre(cfg, prenom) {
  for (let i = 0; i < 8; i++) {
    const code = genererCode(prenom);
    if (!(await ligneAbonne(cfg, code))) return code;
  }
  return null;
}

// Crée ou met à jour la ligne `abonnes`. Renvoie { code, plan, expireLe?, jetons? }
// ou { erreur }.
async function activerOffre(cfg, p) {
  const jourFin = (depuis) => new Date(depuis.getTime() + DUREE_ABONNEMENT_JOURS * 24 * 3600 * 1000).toISOString().split('T')[0];

  if (p.plan === 'creator' || p.plan === 'pro') {
    if (p.code_existant) {
      const ligne = await ligneAbonne(cfg, p.code_existant);
      if (!ligne) return { erreur: 'code_introuvable' };
      if (String(ligne.plan || '').toLowerCase() === 'jeton') return { erreur: 'code_jeton_non_renouvelable' };
      // Même règle que « Renouveler » (api/data.js) : on repart de la fin si
      // l'abonnement court encore, d'aujourd'hui s'il est expiré.
      const auj = new Date(); auj.setHours(0, 0, 0, 0);
      const fin = ligne.expire_le ? new Date(ligne.expire_le + 'T00:00:00') : null;
      const depart = (fin && !isNaN(fin.getTime()) && fin > auj) ? fin : auj;
      const expireLe = jourFin(depart);
      const r = await sb(cfg, 'PATCH', 'abonnes?code=ilike.' + encodeURIComponent(ligne.code), { plan: p.plan, expire_le: expireLe, actif: true }, 'return=minimal');
      if (!r.ok) return { erreur: 'maj_abonne_echouee' };
      return { code: ligne.code, plan: p.plan, expireLe };
    }
    const prenom = prenomNettoye(p.prenom);
    if (!prenom) return { erreur: 'prenom_invalide' };
    const code = await codeLibre(cfg, prenom);
    if (!code) return { erreur: 'code_non_genere' };
    const expireLe = jourFin(new Date());
    const r = await sb(cfg, 'POST', 'abonnes', { code, plan: p.plan, actif: true, expire_le: expireLe, jetons_audit: 0 }, 'return=minimal');
    if (!r.ok) return { erreur: 'creation_abonne_echouee' };
    return { code, plan: p.plan, expireLe };
  }

  // jetons
  const qte = Math.max(1, parseInt(p.qte, 10) || 1);
  if (p.code_existant) {
    const ligne = await ligneAbonne(cfg, p.code_existant);
    if (!ligne) return { erreur: 'code_introuvable' };
    const total = (parseInt(ligne.jetons_audit, 10) || 0) + qte;
    const r = await sb(cfg, 'PATCH', 'abonnes?code=ilike.' + encodeURIComponent(ligne.code), { jetons_audit: total }, 'return=minimal');
    if (!r.ok) return { erreur: 'maj_jetons_echouee' };
    return { code: ligne.code, plan: 'jeton', jetons: total };
  }
  const prenom = prenomNettoye(p.prenom);
  if (!prenom) return { erreur: 'prenom_invalide' };
  const code = await codeLibre(cfg, prenom);
  if (!code) return { erreur: 'code_non_genere' };
  const r = await sb(cfg, 'POST', 'abonnes', { code, plan: 'jeton', actif: true, expire_le: null, jetons_audit: qte }, 'return=minimal');
  if (!r.ok) return { erreur: 'creation_abonne_echouee' };
  return { code, plan: 'jeton', jetons: qte };
}

// ───────── Création du paiement ─────────

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const OTP_RE = /^[0-9A-Za-z]{3,12}$/;

function masquerTelephone(tel) {
  return tel.slice(0, 4) + '***' + tel.slice(-3);
}

// SasPay EXIGE un e-mail, un prénom et un nom pour le client. Le créateur n'a
// rien de plus à saisir que son prénom et son téléphone : ce qui manque est
// rempli par une valeur neutre. L'e-mail neutre est unique par paiement ;
// SASPAY_EMAIL_CLIENT (une boîte du propriétaire, ex. nom@gmail.com) le rend
// joignable (nom+pay1a2b3c4d@gmail.com) : les éventuels reçus de SasPay
// arrivent chez lui. Sans elle, une adresse réservée (example.com), jamais
// livrable.
function emailClient(fourni, id) {
  if (fourni && EMAIL_RE.test(fourni)) return fourni;
  const tag = 'pay' + String(id).replace(/-/g, '').slice(0, 8);
  const m = /^([^\s@+]{1,64})(?:\+[^\s@]*)?@([^\s@]{1,190})$/.exec((process.env.SASPAY_EMAIL_CLIENT || '').trim());
  return m ? m[1] + '+' + tag + '@' + m[2] : 'client+' + tag + '@example.com';
}

// params : { plan, qte, prenom, telephone, pays, reseau, otp, email?, nom?,
//            codeExistant?, catalogue, avantEncaissement? }
// `catalogue` : pays et réseaux ouverts (api/_lib/saspay-catalogue.js), fourni
// par le serveur, JAMAIS par le navigateur.
// Renvoie { ok:true, id, statut, lien, instructions, montant, devise } ou
// { ok:false, erreur }.
async function creerPaiement(cfg, saspay, params) {
  const catalogue = Array.isArray(params.catalogue) ? params.catalogue : [];
  const plan = String(params.plan || '').toLowerCase();
  const codeExistant = String(params.codeExistant || '').trim().toUpperCase() || null;
  const prenom = prenomNettoye(params.prenom);
  const nom = String(params.nom || '').trim().slice(0, 40) || 'Client';
  const emailFourni = String(params.email || '').trim();
  const paysCode = String(params.pays || '').trim().toUpperCase();
  const reseauCode = String(params.reseau || '').trim().toLowerCase();

  if (!['creator', 'pro', 'jeton'].includes(plan)) return { ok: false, erreur: 'plan_invalide' };
  const pays = catalogue.find(p => p.code === paysCode);
  if (!pays) return { ok: false, erreur: 'pays_invalide' };
  const reseau = pays.reseaux.find(r => r.code === reseauCode);
  if (!reseau) return { ok: false, erreur: 'reseau_invalide' };
  const telephone = normaliserTelephonePays(params.telephone, pays.indicatif);
  if (!telephone) return { ok: false, erreur: 'telephone_invalide' };
  if (!codeExistant && !prenom) return { ok: false, erreur: 'prenom_invalide' };
  if (emailFourni && !EMAIL_RE.test(emailFourni)) return { ok: false, erreur: 'email_invalide' };
  // Réseau qui exige un code généré par le client AVANT de payer.
  const otp = String(params.otp || '').trim();
  if (reseau.otp && !OTP_RE.test(otp)) return { ok: false, erreur: 'otp_requis' };

  let planExistant = null;
  if (codeExistant) {
    const ligne = await ligneAbonne(cfg, codeExistant);
    if (!ligne) return { ok: false, erreur: 'code_introuvable' };
    planExistant = ligne.plan;
  }
  // Contrôles AVANT d'encaisser : jamais un paiement dont l'activation serait
  // ensuite impossible ou injuste.
  if (codeExistant && (plan === 'creator' || plan === 'pro')) {
    const existant = String(planExistant || '').toLowerCase();
    // Un code jeton ne se renouvelle pas (pas de date de fin) : pour s'abonner,
    // on achète un NOUVEAU code.
    if (existant === 'jeton') return { ok: false, erreur: 'code_jeton_non_renouvelable' };
    // Jamais de rétrogradation par un paiement : Pro vers Creator.
    if (existant === 'pro' && plan === 'creator') return { ok: false, erreur: 'plan_inferieur' };
  }
  const offre = calculerOffre({ plan, qte: params.qte, planExistant });
  if (offre.erreur) return { ok: false, erreur: offre.erreur };
  // Prix dans la devise du pays (identique en FCFA XOF/XAF ; autre devise
  // seulement si un taux est configuré, sinon le pays n'est pas proposé).
  const montant = prixEnDevise(offre.montant, pays);
  if (montant == null) return { ok: false, erreur: 'devise_non_prise_en_charge' };

  // Dernier garde-fou AVANT d'enregistrer et d'encaisser (filets anti-abus de
  // l'appelant) : seules les demandes valides qui vont réellement faire sonner
  // un téléphone sont comptées, pas une faute de frappe.
  if (typeof params.avantEncaissement === 'function') {
    const permis = await params.avantEncaissement({ telephone });
    if (!permis || permis.ok === false) return { ok: false, erreur: 'trop_de_tentatives' };
  }

  const id = randomUUID();
  const ins = await sb(cfg, 'POST', 'paiements', {
    id, plan, qte: offre.qte, montant, devise: pays.devise, pays: pays.code, reseau: reseau.code,
    prenom: prenom || null, telephone_masque: masquerTelephone(telephone),
    code_existant: codeExistant, statut: 'en_attente', mode: saspay.test ? 'test' : 'live'
  }, 'return=minimal');
  if (!ins.ok) return { ok: false, erreur: 'enregistrement_impossible' };

  const rep = await creerPaiementSoftpay(saspay, {
    montant, devise: pays.devise, pays: pays.code, reseau: reseau.code,
    description: 'Scriptura, ' + offre.libelle,
    client: { email: emailClient(emailFourni, id), prenom: prenom || 'Client', nom, telephone },
    // Notre identifiant sert de clé d'idempotence : un nouvel essai réseau de
    // CETTE demande ne débite jamais le client deux fois.
    idempotence: id,
    // Renvoyé dans les confirmations (webhooks) : retrouve NOTRE paiement.
    metadata: { paiement_id: id, plan, app: 'scriptura' },
    fraisMode: modeFrais(),
    otp: reseau.otp ? otp : null
  });
  if (!rep.ok) {
    await sb(cfg, 'PATCH', 'paiements?id=eq.' + id, { statut: 'echoue', erreur: String(rep.erreur || '').slice(0, 240) }, 'return=minimal');
    return { ok: false, erreur: 'saspay_refuse', detail: rep.erreur };
  }
  await sb(cfg, 'PATCH', 'paiements?id=eq.' + id, { saspay_id: rep.id }, 'return=minimal');
  return { ok: true, id, statut: rep.statut, lien: rep.lien, instructions: rep.instructions, montant, devise: pays.devise, codeSms: !!reseau.otpSms || !!rep.codeSms };
}

// ───────── Code reçu par SMS après la demande (Wizall, Coris) ─────────
// Le client saisit dans l'app le code SMS ; on le transmet à SasPay puis on
// RELIT le vrai statut (verifierEtActiver) : rien n'est activé sur la foi de la
// réponse de confirmation. Un code faux ou expiré = erreur nette 'otp_refuse',
// le paiement reste en attente (le client peut corriger ou redemander un code).
const CODE_SMS_RE = /^[0-9A-Za-z]{3,10}$/;
async function confirmerCodeSmsPaiement(cfg, saspay, { id, otp }) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { ok: false, erreur: 'identifiant_invalide' };
  const code = String(otp || '').replace(/\s+/g, '');
  if (!CODE_SMS_RE.test(code)) return { ok: false, erreur: 'code_sms_invalide' };
  const ligne = await lireLigne(cfg, id);
  if (!ligne) return { ok: false, erreur: 'paiement_introuvable' };
  if (!ligne.saspay_id) return { ok: false, erreur: 'paiement_introuvable' };
  // Déjà terminé (réussi, échoué, anomalie) : rien à confirmer, on rend l'état.
  if (ligne.statut !== 'en_attente') return resultat(ligne);
  const rep = await confirmerCodeSms(saspay, ligne.saspay_id, code);
  if (!rep.ok) {
    // 5xx ou réseau : on ne sait pas, ce n'est pas la faute du code.
    if (!rep.statutHttp || rep.statutHttp >= 500) return { ok: false, erreur: 'indisponible' };
    return { ok: false, erreur: 'otp_refuse', detail: rep.erreur };
  }
  return verifierEtActiver(cfg, saspay, id);
}

// ───────── Vérification et activation ─────────

function resultat(l, extra) {
  return { ok: true, id: l.id, statut: l.statut, montant: l.montant, plan: l.plan, code: l.code_acces || null, ...(extra || {}) };
}

async function lireLigne(cfg, id) {
  const r = await sb(cfg, 'GET', 'paiements?id=eq.' + encodeURIComponent(id) + '&select=*');
  return r.ok && Array.isArray(r.data) && r.data[0] ? r.data[0] : null;
}

// Retrouve NOTRE paiement à partir d'une confirmation de SasPay : par
// l'identifiant du paiement chez SasPay, sinon par notre identifiant renvoyé
// dans `metadata.paiement_id`. null si inconnu.
async function trouverPaiement(cfg, { saspayId, paiementId }) {
  const UUID = /^[0-9a-f-]{36}$/i;
  if (saspayId) {
    const r = await sb(cfg, 'GET', 'paiements?saspay_id=eq.' + encodeURIComponent(String(saspayId)) + '&select=id');
    if (r.ok && Array.isArray(r.data) && r.data[0]) return r.data[0].id;
  }
  if (paiementId && UUID.test(String(paiementId))) {
    const r = await sb(cfg, 'GET', 'paiements?id=eq.' + encodeURIComponent(String(paiementId)) + '&select=id');
    if (r.ok && Array.isArray(r.data) && r.data[0]) return r.data[0].id;
  }
  return null;
}

// Interroge SasPay et, si (et seulement si) le paiement est réussi, active
// l'accès UNE SEULE fois. Appelable autant de fois qu'on veut.
async function verifierEtActiver(cfg, saspay, id) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return { ok: false, erreur: 'identifiant_invalide' };
  let ligne = await lireLigne(cfg, id);
  if (!ligne) return { ok: false, erreur: 'paiement_introuvable' };
  if (ligne.statut === 'reussi' && ligne.code_acces) return resultat(ligne, { deja: true });
  if (ligne.statut === 'echoue' || ligne.statut === 'anomalie') return resultat(ligne);
  if (!ligne.saspay_id) return resultat(ligne);

  const v = await verifierPaiement(saspay, ligne.saspay_id);
  if (!v.ok) return { ok: false, erreur: 'verification_impossible', detail: v.erreur };
  if (v.statut === 'pending') return resultat(ligne);
  if (v.statut === 'echoue') {
    await sb(cfg, 'PATCH', 'paiements?id=eq.' + id + '&statut=eq.en_attente', { statut: 'echoue', erreur: 'statut ' + v.statutBrut }, 'return=minimal');
    return resultat({ ...ligne, statut: 'echoue' });
  }

  // SUCCESS : on s'assure que ça correspond bien à ce qu'on a demandé. Le
  // montant net peut être plus bas (frais), seul le montant brut, s'il est
  // renvoyé, est comparé.
  const devisePaye = v.devise && v.devise !== ligne.devise;
  const montantPaye = v.montant != null && Math.abs(v.montant - ligne.montant) > 0.5;
  if (devisePaye || montantPaye) {
    await sb(cfg, 'PATCH', 'paiements?id=eq.' + id + '&statut=eq.en_attente', { statut: 'anomalie', erreur: 'montant ou devise inattendus : ' + v.montant + ' ' + v.devise }, 'return=minimal');
    return resultat({ ...ligne, statut: 'anomalie' });
  }

  // Réservation atomique : une seule requête passe de active_le NULL à la date.
  // Une réservation vieille de plus de 2 minutes SANS code est reprenable : un
  // processus coupé entre la réservation et l'écriture du code ne doit pas
  // laisser un client qui a payé sans accès. (Au pire, un code resté jamais
  // affiché existe en double, sans conséquence.)
  const perime = encodeURIComponent(new Date(Date.now() - 2 * 60 * 1000).toISOString());
  const reserve = await sb(cfg, 'PATCH',
    'paiements?id=eq.' + id + '&code_acces=is.null&or=(active_le.is.null,active_le.lt.' + perime + ')',
    { active_le: new Date().toISOString(), statut: 'reussi' }, 'return=representation');
  if (!reserve.ok) return { ok: false, erreur: 'reservation_impossible' };
  if (!Array.isArray(reserve.data) || !reserve.data.length) {
    // Une autre requête active déjà : on relit sa ligne.
    ligne = (await lireLigne(cfg, id)) || ligne;
    return resultat(ligne, { statut: ligne.code_acces ? 'reussi' : 'activation_en_cours' });
  }

  const act = await activerOffre(cfg, reserve.data[0]);
  if (act.erreur) {
    // On libère la réservation pour qu'un nouvel essai puisse réactiver : le
    // client a PAYÉ, l'accès ne doit jamais rester sans issue.
    await sb(cfg, 'PATCH', 'paiements?id=eq.' + id, { active_le: null, statut: 'en_attente', erreur: 'activation : ' + act.erreur }, 'return=minimal');
    return { ok: false, erreur: 'activation_echouee', detail: act.erreur };
  }
  await sb(cfg, 'PATCH', 'paiements?id=eq.' + id, { code_acces: act.code }, 'return=minimal');
  // Comptabilité : ce que le client a déboursé et ce qui nous revient. À part
  // et sans conséquence si ça échoue (colonnes absentes d'une ancienne version
  // de la table) : l'accès, lui, est déjà donné.
  if (v.montantNet != null || v.montantDebite != null) {
    await sb(cfg, 'PATCH', 'paiements?id=eq.' + id, { montant_net: v.montantNet, montant_debite: v.montantDebite }, 'return=minimal').catch(() => {});
  }
  return resultat({ ...reserve.data[0], code_acces: act.code, statut: 'reussi' }, { expireLe: act.expireLe || null, jetons: act.jetons != null ? act.jetons : null });
}

export { creerPaiement, confirmerCodeSmsPaiement, verifierEtActiver, trouverPaiement, calculerOffre, activerOffre, prenomNettoye, PRIX };
