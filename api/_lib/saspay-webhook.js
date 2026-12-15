// ═══════════════════════════════════════════════════════════════════════
//  CONFIRMATIONS DE PAIEMENT SASPAY (webhooks)
//
//  Pourquoi : sans elles, un client qui a payé puis ferme l'application avant
//  que son écran ne voie « SUCCESS » reste sans accès. SasPay nous prévient,
//  nous activons.
//
//  Ce qui rend la chose sûre :
//   1. La SIGNATURE est vérifiée sur le corps BRUT reçu, jamais sur un corps
//      re-sérialisé : HMAC SHA-256 de « <timestamp>.<corps> », clé = secret de
//      signature du webhook (SASPAY_WEBHOOK_SECRET), comparaison en temps
//      constant, et un horodatage qui ne s'écarte pas de plus de 300 s.
//   2. Le webhook n'est qu'un DÉCLENCHEUR. Même signé, il n'active rien par
//      lui-même : on relit le statut RÉEL du paiement chez SasPay
//      (verifierEtActiver), exactement comme pour l'écran. Un événement
//      falsifié ou rejoué ne peut donc jamais donner un accès.
//   3. Traitement IDEMPOTENT : un événement livré plusieurs fois ne crée
//      qu'un accès (réservation atomique, voir api/_lib/paiements.js).
//
//  Format (guide officiel de SasPay) : en-têtes X-Webhook-Signature (hex,
//  minuscules), X-Webhook-Timestamp (secondes Unix), X-Webhook-Event ; corps
//  {"event": "...", "data": {...}}. Le webhook se crée UNIQUEMENT dans le
//  tableau de bord SasPay (le secret n'y est affiché qu'une fois).
//
//  URL à déclarer : https://<le site>/api/data?resource=saspay-webhook
//  Événements utiles : transaction.success, transaction.failed,
//  transaction.cancelled (et webhook.test pour valider la configuration).
//
//  ORDRE À RESPECTER À LA CRÉATION : SasPay teste l'adresse AVANT de donner le
//  secret de signature. La route répond donc 200 à tout ce qui n'est pas un
//  événement de paiement (visite, ping, webhook.test, même sans secret
//  configuré), puis on met le secret dans Vercel.
// ═══════════════════════════════════════════════════════════════════════

import { createHmac, timingSafeEqual } from 'node:crypto';
import { configSaspayUtilisable } from './saspay.js';
import { trouverPaiement, verifierEtActiver } from './paiements.js';

const TOLERANCE_SECONDES = 300;
const TAILLE_MAX_OCTETS = 100 * 1024;
const EVENEMENTS_DE_PAIEMENT = new Set(['transaction.success', 'transaction.failed', 'transaction.cancelled']);

// Corps BRUT de la requête, ou null s'il n'est plus lisible (déjà consommé par
// un analyseur) ou trop gros. À appeler AVANT tout accès à req.body.
function lireCorpsBrut(req) {
  return new Promise((resolve) => {
    if (!req || typeof req.on !== 'function' || req.readableEnded) return resolve(null);
    const morceaux = [];
    let taille = 0;
    let fini = false;
    const terminer = (valeur) => { if (!fini) { fini = true; clearTimeout(minuteur); resolve(valeur); } };
    const minuteur = setTimeout(() => terminer(null), 8000);
    req.on('data', (c) => {
      taille += c.length;
      if (taille > TAILLE_MAX_OCTETS) return terminer(null);
      morceaux.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
    });
    req.on('end', () => terminer(Buffer.concat(morceaux)));
    req.on('error', () => terminer(null));
  });
}

// { ok:true } ou { ok:false, raison }.
function verifierSignature({ corpsBrut, signature, timestamp, secret, maintenant }) {
  if (!secret) return { ok: false, raison: 'secret_absent' };
  if (!signature || !timestamp) return { ok: false, raison: 'en_tetes_absents' };
  const ts = Number(timestamp);
  if (!Number.isInteger(ts)) return { ok: false, raison: 'timestamp_invalide' };
  const now = Math.floor((maintenant != null ? maintenant : Date.now()) / 1000);
  if (Math.abs(now - ts) > TOLERANCE_SECONDES) return { ok: false, raison: 'timestamp_hors_delai' };
  const attendu = createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(String(timestamp) + '.'), corpsBrut]))
    .digest('hex');
  const recu = String(signature).trim().toLowerCase();
  const a = Buffer.from(attendu);
  const b = Buffer.from(recu);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, raison: 'signature_invalide' };
  return { ok: true };
}

function entete(req, nom) {
  const h = req.headers || {};
  const v = h[nom] != null ? h[nom] : h[nom.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

// Etat de la signature d'un événement NON paiement (test, ping de création) :
// renvoyé dans la réponse pour aider au diagnostic, sans jamais rien traiter.
function etatSignature(corpsBrut, secret, req) {
  if (!secret) return 'secret_non_configure';
  if (!corpsBrut) return 'corps_illisible';
  const sig = verifierSignature({
    corpsBrut, secret,
    signature: entete(req, 'x-webhook-signature'),
    timestamp: entete(req, 'x-webhook-timestamp')
  });
  return sig.ok ? 'valide' : 'invalide_' + sig.raison;
}

// cfgSb : { url, key } Supabase (service_role).
//
// RÈGLE : seul un événement de PAIEMENT correctement signé déclenche quelque
// chose. Tout le reste (visite, test, ping envoyé par SasPay à la création du
// webhook, corps vide) reçoit 200 sans rien traiter : SasPay vérifie l'adresse
// AVANT de donner le secret de signature, une réponse d'erreur à ce moment-là
// empêchait de créer le webhook (« cet endpoint ne répond pas correctement »).
async function traiterWebhookSaspay(req, res, cfgSb) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return res.status(200).json({ ok: true, service: 'saspay-webhook' });
  if (req.method !== 'POST') return res.status(405).json({ ok: false });

  const secret = (process.env.SASPAY_WEBHOOK_SECRET || '').trim();
  const corpsBrut = await lireCorpsBrut(req);

  let evenement = null;
  if (corpsBrut) { try { evenement = JSON.parse(corpsBrut.toString('utf8')); } catch (e) { /* corps non JSON */ } }
  else if (req.body && typeof req.body === 'object') evenement = req.body; // déjà analysé : on peut lire le nom, pas vérifier la signature
  const nom = String((evenement && typeof evenement === 'object' && evenement.event) || entete(req, 'x-webhook-event') || '');

  // Pas un événement de paiement : 200, rien n'est traité.
  if (!EVENEMENTS_DE_PAIEMENT.has(nom)) {
    return res.status(200).json({ ok: true, test: nom === 'webhook.test', ignore: nom ? 'evenement_non_traite' : 'ping', signature: etatSignature(corpsBrut, secret, req) });
  }

  // À partir d'ici : un vrai événement de paiement. Il faut le secret, le corps
  // brut et une signature valide.
  if (!secret) return res.status(503).json({ ok: false, erreur: 'webhook_non_configure' });
  if (!corpsBrut) return res.status(400).json({ ok: false, erreur: 'corps_illisible' });
  const sig = verifierSignature({
    corpsBrut, secret,
    signature: entete(req, 'x-webhook-signature'),
    timestamp: entete(req, 'x-webhook-timestamp')
  });
  if (!sig.ok) return res.status(401).json({ ok: false, erreur: sig.raison });
  if (!cfgSb) return res.status(500).json({ ok: false, erreur: 'base_indisponible' });

  const utilisable = configSaspayUtilisable();
  if (utilisable.erreur) return res.status(503).json({ ok: false, erreur: utilisable.erreur });

  const d = evenement.data && typeof evenement.data === 'object' ? evenement.data : {};
  const saspayId = d.id != null ? String(d.id) : (d.payment_id != null ? String(d.payment_id) : null);
  const paiementId = d.metadata && typeof d.metadata === 'object' ? d.metadata.paiement_id : null;

  try {
    const id = await trouverPaiement(cfgSb, { saspayId, paiementId });
    // Un paiement qui n'est pas à nous (autre produit du même compte) : 2xx,
    // sinon SasPay réessaierait indéfiniment.
    if (!id) return res.status(200).json({ ok: true, ignore: 'paiement_inconnu' });
    const rep = await verifierEtActiver(cfgSb, utilisable.cfg, id);
    // Échec transitoire (SasPay ou Supabase momentanément en panne, activation
    // ratée) : 5xx pour que SasPay réessaie. Sinon 2xx.
    if (rep.ok === false) return res.status(500).json({ ok: false, erreur: rep.erreur });
    return res.status(200).json({ ok: true, statut: rep.statut });
  } catch (e) {
    return res.status(500).json({ ok: false, erreur: 'indisponible' });
  }
}

export { traiterWebhookSaspay, verifierSignature, lireCorpsBrut, TOLERANCE_SECONDES };
