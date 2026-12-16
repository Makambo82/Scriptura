// Confirmations SasPay (api/_lib/saspay-webhook.js, route data?resource=saspay-webhook).
// Règles verrouillées : signature sur le corps BRUT (HMAC SHA-256 de
// « timestamp.corps »), fenêtre de 300 s, le webhook ne fait QUE déclencher une
// relecture du vrai statut chez SasPay (jamais d'activation sur la foi de
// l'événement), traitement idempotent.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { Readable } = require('node:stream');
const { monde, avecEnv, chargerLibs, CLIENT, CFG_SB } = require('./helpers/faux-saspay');

const SECRET = 'whsec_secret_de_signature_test';

function signer(corps, secret, ts) {
  return createHmac('sha256', secret).update(Buffer.concat([Buffer.from(ts + '.'), Buffer.from(corps)])).digest('hex');
}

// Fausse requête Vercel : un FLUX (corps brut), SANS req.body déjà analysé.
function requete({ evenement, corps, secret = SECRET, ts, signature, method = 'POST', entetes = {} }) {
  const brut = corps != null ? corps : JSON.stringify(evenement);
  const t = ts != null ? ts : Math.floor(Date.now() / 1000);
  const req = Readable.from([Buffer.from(brut)]);
  req.method = method;
  req.query = { resource: 'saspay-webhook' };
  req.headers = {
    'content-type': 'application/json',
    'x-webhook-timestamp': String(t),
    'x-webhook-signature': signature != null ? signature : signer(brut, secret, t),
    ...entetes
  };
  return req;
}
function reponse() {
  const r = { code: null, corps: null, entetes: {} };
  r.setHeader = (k, v) => { r.entetes[k.toLowerCase()] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.corps = b; return r; };
  return r;
}

async function appelerWebhook(handler, req) { const res = reponse(); await handler(req, res); return res; }

async function paiementEnAttente(env, etatMonde, plan = 'creator') {
  const { saspay, paiements } = await chargerLibs();
  const c = await paiements.creerPaiement(CFG_SB(env), saspay.configSaspay(), { ...CLIENT, plan });
  return c.id;
}

test('verifierSignature : valide, corps modifié, mauvais secret, horodatage trop vieux ou trop neuf, forme invalide', async () => {
  const { verifierSignature } = await import('../api/_lib/saspay-webhook.js?t=' + Date.now());
  const corps = Buffer.from('{"event":"transaction.success","data":{"id":"sp-123"}}');
  const ts = 1800000000;
  const maintenant = ts * 1000;
  const bon = signer(corps, SECRET, ts);
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon, timestamp: String(ts), secret: SECRET, maintenant }).ok, true);
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon.toUpperCase(), timestamp: String(ts), secret: SECRET, maintenant }).ok, true, 'hexadécimal en majuscules accepté');
  assert.equal(verifierSignature({ corpsBrut: Buffer.from(corps + ' '), signature: bon, timestamp: String(ts), secret: SECRET, maintenant }).raison, 'signature_invalide', 'un seul octet de plus change la signature');
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon, timestamp: String(ts), secret: 'autre', maintenant }).raison, 'signature_invalide');
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon.slice(2), timestamp: String(ts), secret: SECRET, maintenant }).raison, 'signature_invalide', 'longueur différente');
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon, timestamp: String(ts), secret: SECRET, maintenant: maintenant + 301 * 1000 }).raison, 'timestamp_hors_delai');
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon, timestamp: String(ts), secret: SECRET, maintenant: maintenant - 301 * 1000 }).raison, 'timestamp_hors_delai');
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon, timestamp: String(ts), secret: SECRET, maintenant: maintenant + 299 * 1000 }).ok, true, '299 s : encore accepté');
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon, timestamp: 'abc', secret: SECRET, maintenant }).raison, 'timestamp_invalide');
  assert.equal(verifierSignature({ corpsBrut: corps, signature: '', timestamp: String(ts), secret: SECRET, maintenant }).raison, 'en_tetes_absents');
  assert.equal(verifierSignature({ corpsBrut: corps, signature: bon, timestamp: String(ts), secret: '', maintenant }).raison, 'secret_absent');
});

test('événement signé « transaction.success » : le vrai statut est relu chez SasPay, l\'accès est créé UNE fois, même rejoué ou livré deux fois en même temps', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv({ ...env, SASPAY_WEBHOOK_SECRET: SECRET });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const id = await paiementEnAttente(env, etat);
    const evt = { event: 'transaction.success', data: { id: 'sp-123', status: 'SUCCESS', metadata: { paiement_id: id } } };

    const [r1, r2] = await Promise.all([appelerWebhook(handler, requete({ evenement: evt })), appelerWebhook(handler, requete({ evenement: evt }))]);
    assert.equal(r1.code, 200); assert.equal(r2.code, 200);
    assert.equal(etat.abonnes.length, 1, 'deux livraisons simultanées : un seul abonné');
    assert.equal(etat.paiements[0].statut, 'reussi');

    const r3 = await appelerWebhook(handler, requete({ evenement: evt }));
    assert.equal(r3.code, 200);
    assert.equal(etat.abonnes.length, 1, 'rejouer l\'événement ne recrée rien');
    assert.ok(etat.appelsSaspay.some(a => /\/verify\/$/.test(a.u)), 'le statut RÉEL a été relu chez SasPay');
  } finally { restaurer(); }
});

test('un événement parfaitement signé qui dit « success » ne suffit PAS : si SasPay répond PENDING, rien n\'est activé', async () => {
  const { etat, env } = monde({ statutSaspay: 'PENDING' });
  const restaurer = avecEnv({ ...env, SASPAY_WEBHOOK_SECRET: SECRET });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    await paiementEnAttente(env, etat);
    const res = await appelerWebhook(handler, requete({ evenement: { event: 'transaction.success', data: { id: 'sp-123' } } }));
    assert.equal(res.code, 200);
    assert.equal(etat.abonnes.length, 0, 'le webhook ne fait que déclencher une vérification, jamais une activation');
    assert.equal(etat.paiements[0].statut, 'en_attente');
  } finally { restaurer(); }
});

test('signature invalide, horodatage périmé, secret absent, corps illisible, mauvaise méthode : refus net, SasPay jamais appelé', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv({ ...env, SASPAY_WEBHOOK_SECRET: SECRET });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    await paiementEnAttente(env, etat);
    const avant = etat.appelsSaspay.length;
    const evt = { event: 'transaction.success', data: { id: 'sp-123' } };

    assert.equal((await appelerWebhook(handler, requete({ evenement: evt, signature: 'deadbeef'.repeat(8) }))).code, 401, 'mauvaise signature');
    assert.equal((await appelerWebhook(handler, requete({ evenement: evt, secret: 'autre-secret' }))).code, 401, 'signé avec un autre secret');
    assert.equal((await appelerWebhook(handler, requete({ evenement: evt, ts: Math.floor(Date.now() / 1000) - 600 }))).code, 401, 'rejoué 10 minutes plus tard');
    assert.equal((await appelerWebhook(handler, requete({ evenement: evt, entetes: { 'x-webhook-signature': '' } }))).code, 401, 'signature absente');
    assert.equal((await appelerWebhook(handler, requete({ evenement: evt, method: 'PUT' }))).code, 405, 'méthode inattendue');

    // Corps déjà consommé par un analyseur, sur un événement qui SE DIT paiement
    // (en-tête) : on ne peut pas vérifier la signature, on refuse (SasPay réessaiera).
    const deja = requete({ evenement: evt, entetes: { 'x-webhook-event': 'transaction.success' } });
    await new Promise(r => { deja.on('end', r); deja.resume(); });
    assert.equal((await appelerWebhook(handler, deja)).code, 400, 'corps déjà lu sur un événement de paiement : refusé');

    assert.equal(etat.appelsSaspay.length, avant, 'aucun de ces refus n\'a déclenché un appel à SasPay');
    assert.equal(etat.abonnes.length, 0);

    delete process.env.SASPAY_WEBHOOK_SECRET;
    assert.equal((await appelerWebhook(handler, requete({ evenement: evt }))).code, 503, 'secret non configuré : pas de traitement non signé');
  } finally { restaurer(); }
});

test('webhook.test valide la configuration sans rien toucher ; paiement inconnu ou autre événement : 2xx pour que SasPay ne réessaie pas', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv({ ...env, SASPAY_WEBHOOK_SECRET: SECRET });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const t = await appelerWebhook(handler, requete({ evenement: { event: 'webhook.test', data: {} } }));
    assert.deepEqual([t.code, t.corps.test, t.corps.signature], [200, true, 'valide'], 'le test dit si la signature est bonne');
    const mauvaise = await appelerWebhook(handler, requete({ evenement: { event: 'webhook.test', data: {} }, secret: 'autre' }));
    assert.deepEqual([mauvaise.code, mauvaise.corps.signature], [200, 'invalide_signature_invalide'], 'un test reste en 200 même mal signé, mais le dit');
    const inconnu = await appelerWebhook(handler, requete({ evenement: { event: 'transaction.success', data: { id: 'autre-produit-999' } } }));
    assert.equal(inconnu.code, 200);
    assert.equal(inconnu.corps.ignore, 'paiement_inconnu');
    const settle = await appelerWebhook(handler, requete({ evenement: { event: 'settlement.success', data: {} } }));
    assert.equal(settle.code, 200);
    assert.equal(settle.corps.ignore, 'evenement_non_traite');
    assert.equal(etat.abonnes.length, 0);
  } finally { restaurer(); }
});

test('SasPay injoignable pendant la relecture : 500 pour qu\'il réessaie, rien d\'activé ; au réessai, c\'est activé', async () => {
  const mondeEnPanne = monde({ statutSaspay: 'SUCCESS', verifyHttp: 502 });
  const restaurer = avecEnv({ ...mondeEnPanne.env, SASPAY_WEBHOOK_SECRET: SECRET });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const id = await paiementEnAttente(mondeEnPanne.env, mondeEnPanne.etat);
    const evt = { event: 'transaction.success', data: { id: 'sp-123' } };
    const raté = await appelerWebhook(handler, requete({ evenement: evt }));
    assert.equal(raté.code, 500);
    assert.equal(mondeEnPanne.etat.abonnes.length, 0);
    // SasPay revient : même paiement, nouveau passage.
    const fetchPanne = global.fetch;
    const sain = monde({ statutSaspay: 'SUCCESS' });
    sain.etat.paiements = mondeEnPanne.etat.paiements; // même base, SasPay rétabli
    const ok = await appelerWebhook(handler, requete({ evenement: evt }));
    assert.equal(ok.code, 200);
    assert.equal(sain.etat.abonnes.length, 1);
    assert.equal(sain.etat.paiements[0].id, id);
  } finally { restaurer(); }
});

test('retrouve NOTRE paiement par metadata.paiement_id quand l\'identifiant SasPay de l\'événement est différent', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv({ ...env, SASPAY_WEBHOOK_SECRET: SECRET });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const id = await paiementEnAttente(env, etat);
    const res = await appelerWebhook(handler, requete({ evenement: { event: 'transaction.success', data: { id: 'id-different-chez-saspay', metadata: { paiement_id: id } } } }));
    assert.equal(res.code, 200);
    assert.equal(etat.paiements[0].statut, 'reussi');
  } finally { restaurer(); }
});

test('comptabilité : montant net et montant débité sont enregistrés à part ; la création envoie metadata.paiement_id', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS', charged: '6200.00' });
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const c = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'creator' });
    assert.equal(etat.corpsCreation.metadata.paiement_id, c.id, 'notre identifiant est renvoyé dans les confirmations');
    await paiements.verifierEtActiver(CFG_SB(env), sp, c.id);
    assert.equal(etat.paiements[0].montant_debite, 6200);
    assert.equal(etat.paiements[0].montant_net, 5800);
  } finally { restaurer(); }
});

test('guide officiel : clé lue aussi sous le nom SASPAY_API_KEY, et messages d\'erreur de validation par champ lisibles', async () => {
  const { env } = monde();
  const restaurer = avecEnv({ ...env, SASPAY_SECRET_KEY: '', SASPAY_API_KEY: 'sk_test_ALIAS' });
  try {
    const { saspay } = await chargerLibs();
    const cfg = saspay.configSaspay();
    assert.equal(cfg.cle, 'sk_test_ALIAS');
    assert.equal(cfg.test, true);

    const fetchOrigine = global.fetch;
    const reponses = [
      [{ success: false, error: { message: 'Solde insuffisant', code: 'insufficient_balance' }, code: 422 }, 422],
      [{ phone: ['Numéro invalide.'], amount: ['Montant requis.'] }, 400]
    ];
    const messages = [];
    for (const [corps, statut] of reponses) {
      global.fetch = async () => ({ ok: false, status: statut, json: async () => corps });
      const r = await saspay.creerPaiementSoftpay(cfg, { montant: 6000, pays: 'BJ', reseau: 'mtn_bj', description: 'x', client: { email: 'a@b.co', prenom: 'A', nom: 'B', telephone: '+22997505050' } });
      messages.push(r.erreur);
    }
    global.fetch = fetchOrigine;
    assert.equal(messages[0], 'Solde insuffisant (insufficient_balance)');
    assert.match(messages[1], /phone : Numéro invalide\./);
    assert.match(messages[1], /amount : Montant requis\./);
  } finally { restaurer(); }
});

test('api/data.js : « voir les réseaux et les frais » est réservé au fondateur et ne renvoie jamais la clé', async () => {
  const { etat, env } = monde();
  const restaurer = avecEnv(env);
  const fetchBase = global.fetch;
  global.fetch = async (url, opts) => {
    if (String(url).endsWith('/pricing/my-rates/')) {
      return { ok: true, status: 200, json: async () => ({ success: true, data: { networks: [{ code: 'mtn_bj', fee: '1.5%', otp_required: false }] } }) };
    }
    return fetchBase(url, opts);
  };
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const lancer = async (code, partie) => {
      const res = reponse();
      await handler({ method: 'POST', headers: {}, query: {}, body: { resource: 'admin-stats', action: 'paiement-reseaux', partie, code_acces: code } }, res);
      return res;
    };
    assert.equal((await lancer('PAS-ADMIN', 'tarifs')).code, 403);
    const ok = await lancer('ADMIN-TEST', 'tarifs');
    assert.equal(ok.code, 200);
    assert.match(ok.corps.section.texte, /mtn_bj/);
    assert.equal((await lancer('ADMIN-TEST', 'nimporte')).code, 400, 'partie inconnue refusée');
    assert.ok(!JSON.stringify(ok.corps).includes('sk_test'));
  } finally { global.fetch = fetchBase; restaurer(); }
});

test('CRÉATION DU WEBHOOK chez SasPay : l\'adresse répond 200 à une visite, à un ping vide ou non JSON, même sans secret configuré, et ne traite rien', async () => {
  // SasPay teste l'adresse AVANT de donner le secret de signature : « cet
  // endpoint ne répond pas correctement » empêchait de créer le webhook.
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv({ ...env, SASPAY_WEBHOOK_SECRET: '' });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    await paiementEnAttente(env, etat);
    const avant = etat.appelsSaspay.length;

    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const r = await appelerWebhook(handler, requete({ evenement: {}, method }));
      assert.equal(r.code, 200, method);
    }
    const vide = await appelerWebhook(handler, requete({ corps: '', signature: 'x' }));
    assert.equal(vide.code, 200, 'ping à corps vide');
    const nonJson = await appelerWebhook(handler, requete({ corps: 'ping' }));
    assert.equal(nonJson.code, 200, 'ping non JSON');
    const test = await appelerWebhook(handler, requete({ evenement: { event: 'webhook.test', data: {} } }));
    assert.deepEqual([test.code, test.corps.test, test.corps.signature], [200, true, 'secret_non_configure'], 'sans secret : 200 et le dit');

    assert.equal(etat.appelsSaspay.length, avant, 'aucun de ces tests n\'a déclenché de vérification');
    assert.equal(etat.abonnes.length, 0, 'et rien n\'est activé');

    // Mais un vrai événement de paiement, lui, exige le secret.
    const reel = await appelerWebhook(handler, requete({ evenement: { event: 'transaction.success', data: { id: 'sp-123' } } }));
    assert.equal(reel.code, 503);
    assert.equal(etat.abonnes.length, 0);
  } finally { restaurer(); }
});
