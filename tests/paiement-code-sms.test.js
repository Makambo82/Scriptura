// Réseaux qui envoient un code par SMS APRÈS la demande de paiement (Wizall
// Sénégal, Coris Bénin) : le client le saisit dans l'app, on le confirme chez
// SasPay (POST /payments/{id}/confirm-otp/, corps { otp }), puis on RELIT le
// vrai statut. Code faux ou expiré : erreur nette, rien d'activé, on peut
// corriger ou redemander un code.
const test = require('node:test');
const assert = require('node:assert/strict');
const { monde, avecEnv, creerRes, CLE_SECRETE } = require('./helpers/faux-saspay');

function mondeAvecLimites(opts) {
  const m = monde(opts);
  const fetchBase = global.fetch;
  const compteurs = {};
  m.compteurs = compteurs;
  global.fetch = async (url, o = {}) => {
    if (String(url).includes('/rest/v1/rpc/consommer_usage')) {
      const c = JSON.parse(o.body);
      compteurs[c.p_ref] = (compteurs[c.p_ref] || 0) + (c.p_increment || 1);
      return { ok: true, status: 200, json: async () => compteurs[c.p_ref] <= c.p_plafond };
    }
    return fetchBase(url, o);
  };
  return m;
}
async function appel(handler, corps, ip = '1.2.3.4') {
  const res = creerRes(); res.setHeader = () => {};
  await handler({ method: 'POST', headers: { 'x-forwarded-for': ip }, query: {}, body: { resource: 'paiement', ...corps } }, res);
  return res.corpsRecu;
}
const WIZALL = { action: 'creer', plan: 'creator', prenom: 'Awa', telephone: '77 123 45 67', pays: 'SN', reseau: 'wizall_sn' };

test('catalogue : Wizall et Coris sont marqués « code SMS », les autres non ; réglable par SASPAY_RESEAUX_OTP_SMS', async () => {
  const { reseauDemandeCodeSms } = await import('../api/_lib/saspay-catalogue.js?t=' + Date.now());
  assert.equal(reseauDemandeCodeSms('wizall_sn'), true);
  assert.equal(reseauDemandeCodeSms('coris_bj'), true);
  assert.equal(reseauDemandeCodeSms('WIZALL_SN'), true);
  for (const non of ['mtn_bj', 'orange_ci', 'wave_sn', '', null]) assert.equal(reseauDemandeCodeSms(non), false, String(non));
  let r = avecEnv({ SASPAY_RESEAUX_OTP_SMS: ' wave , ' }); assert.equal(reseauDemandeCodeSms('wave_sn'), true); assert.equal(reseauDemandeCodeSms('wizall_sn'), false); r();
  r = avecEnv({ SASPAY_RESEAUX_OTP_SMS: '' }); assert.equal(reseauDemandeCodeSms('wizall_sn'), false, 'liste vide : plus aucun'); r();
});

test('signal de SasPay : les formes probables de « code SMS attendu » sont reconnues, le reste ignoré', async () => {
  const { indiceCodeSms } = await import('../api/_lib/saspay.js?t=' + Date.now());
  for (const oui of [{ status: 'PENDING_OTP' }, { status: 'awaiting_otp' }, { otp_required: true }, { requires_otp: true }, { otp_sent: true }, { next_action: 'confirm_otp' }]) assert.equal(indiceCodeSms(oui), true, JSON.stringify(oui));
  for (const non of [{ status: 'PENDING' }, { otp_required: false }, {}, null, 'x', { next_action: 'redirect' }]) assert.equal(indiceCodeSms(non), false, JSON.stringify(non));
});

test('options : le réseau « code SMS » est signalé au navigateur ; création : codeSms vrai pour Wizall, faux pour MTN', async () => {
  const { etat, env } = mondeAvecLimites({ avecSenegal: true, codeSmsValide: '123456' });
  const restaurer = avecEnv({ ...env, SASPAY_ACTIVER_CODE_SMS: '1' });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const o = await appel(handler, { action: 'options' });
    const sn = o.pays.find(p => p.code === 'SN');
    assert.deepEqual(sn.reseaux.map(r => [r.code, r.otpSms]), [['wave_sn', false], ['wizall_sn', true]]);
    assert.ok(o.pays.filter(p => p.code !== 'SN').every(p => p.reseaux.every(r => r.otpSms === false)));
    const c = await appel(handler, WIZALL);
    assert.equal(c.ok, true);
    assert.equal(c.codeSms, true);
    const mtn = await appel(handler, { action: 'creer', plan: 'creator', prenom: 'Awa', telephone: '97505050', pays: 'BJ', reseau: 'mtn_bj' });
    assert.equal(mtn.codeSms, false);
    assert.ok(!JSON.stringify(c).includes(CLE_SECRETE));
    assert.equal(etat.paiements.length, 2);
  } finally { restaurer(); }
});

test('signal SasPay sur un réseau non listé : codeSms vrai aussi', async () => {
  const { env } = mondeAvecLimites({ signalOtp: true });
  const restaurer = avecEnv({ ...env, SASPAY_ACTIVER_CODE_SMS: '1' });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const c = await appel(handler, { action: 'creer', plan: 'creator', prenom: 'Awa', telephone: '97505050', pays: 'BJ', reseau: 'mtn_bj' });
    assert.equal(c.codeSms, true, 'le signal de SasPay suffit');
  } finally { restaurer(); }
});

test('parcours : code faux refusé (rien activé), bon code accepté, accès ouvert une seule fois, aucune confirmation répétée une fois fini', async () => {
  const { etat, env } = mondeAvecLimites({ avecSenegal: true, codeSmsValide: '123456' });
  const restaurer = avecEnv({ ...env, SASPAY_ACTIVER_CODE_SMS: '1' });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const c = await appel(handler, WIZALL);
    assert.equal((await appel(handler, { action: 'statut', id: c.id })).statut, 'en_attente', 'tant que le code n\'est pas confirmé : en attente, jamais activé');

    const faux = await appel(handler, { action: 'confirmer-code', id: c.id, otp: '000000' });
    assert.equal(faux.ok, false);
    assert.equal(faux.erreur, 'otp_refuse');
    assert.match(faux.detail, /invalide ou expiré/);
    assert.equal(etat.abonnes.length, 0, 'un code refusé n\'active rien');
    assert.equal(etat.paiements[0].statut, 'en_attente', 'le paiement reste en attente : on peut corriger');

    const bon = await appel(handler, { action: 'confirmer-code', id: c.id, otp: ' 123 456 ' });
    assert.equal(bon.ok, true, JSON.stringify(bon));
    assert.equal(bon.statut, 'reussi');
    assert.match(bon.code, /^AWA[A-Z]\d[A-Z]\d$/);
    assert.deepEqual(etat.confirmations, [{ otp: '000000' }, { otp: '123456' }], 'les espaces du SMS sont retirés, corps exact { otp }');
    assert.equal(etat.abonnes.length, 1);
    assert.deepEqual(Object.keys(bon).sort(), ['code', 'expireLe', 'jetons', 'montant', 'ok', 'plan', 'statut'].sort(), 'rien d\'interne ne fuit');

    // Fini : un nouvel envoi ne rappelle pas SasPay et ne recrée pas de code.
    const avant = etat.confirmations.length;
    const encore = await appel(handler, { action: 'confirmer-code', id: c.id, otp: '123456' });
    assert.equal(encore.statut, 'reussi');
    assert.equal(encore.code, bon.code);
    assert.equal(etat.confirmations.length, avant);
    assert.equal(etat.abonnes.length, 1);
  } finally { restaurer(); }
});

test('refus avant tout appel à SasPay : format de code, identifiant, paiement inconnu ; une panne de SasPay n\'est jamais prise pour un mauvais code', async () => {
  const { etat, env } = mondeAvecLimites({ avecSenegal: true, codeSmsValide: '123456' });
  const restaurer = avecEnv({ ...env, SASPAY_ACTIVER_CODE_SMS: '1' });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const c = await appel(handler, WIZALL);
    for (const mauvais of ['', '12', 'a'.repeat(11), '12;34', '<b>', undefined]) {
      assert.equal((await appel(handler, { action: 'confirmer-code', id: c.id, otp: mauvais })).erreur, 'code_sms_invalide', String(mauvais));
    }
    assert.equal((await appel(handler, { action: 'confirmer-code', id: 'pas-un-uuid', otp: '123456' })).erreur, 'identifiant_invalide');
    assert.equal((await appel(handler, { action: 'confirmer-code', id: '11111111-2222-3333-4444-555555555555', otp: '123456' })).erreur, 'paiement_introuvable');
    assert.equal(etat.confirmations.length, 0, 'aucun de ces refus n\'a atteint SasPay');
  } finally { restaurer(); }

  const m2 = mondeAvecLimites({ avecSenegal: true, codeSmsValide: '123456', confirmHttp: 503 });
  const r2 = avecEnv({ ...m2.env, SASPAY_ACTIVER_CODE_SMS: '1' });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const c = await appel(handler, WIZALL);
    const pane = await appel(handler, { action: 'confirmer-code', id: c.id, otp: '123456' });
    assert.equal(pane.erreur, 'indisponible', 'SasPay en panne : pas « code incorrect »');
    assert.equal(m2.etat.paiements[0].statut, 'en_attente');
  } finally { r2(); }
});

test('anti-devinette : 8 essais par paiement, puis refus net sans appeler SasPay', async () => {
  const { etat, env } = mondeAvecLimites({ avecSenegal: true, codeSmsValide: '123456' });
  const restaurer = avecEnv({ ...env, SASPAY_ACTIVER_CODE_SMS: '1' });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const c = await appel(handler, WIZALL);
    const erreurs = [];
    for (let i = 0; i < 10; i++) erreurs.push((await appel(handler, { action: 'confirmer-code', id: c.id, otp: String(100000 + i) })).erreur);
    assert.deepEqual(erreurs, Array(8).fill('otp_refuse').concat(['trop_de_tentatives_code', 'trop_de_tentatives_code']));
    assert.equal(etat.confirmations.length, 8, 'au-delà du plafond, SasPay n\'est plus sollicité');
    // Un autre paiement n'est pas pénalisé par celui-ci.
    const c2 = await appel(handler, { ...WIZALL, telephone: '77 765 43 21' }, '9.9.9.9');
    assert.equal((await appel(handler, { action: 'confirmer-code', id: c2.id, otp: '123456' }, '9.9.9.9')).ok, true);
  } finally { restaurer(); }
});

test('par défaut Wizall et Coris sont MASQUÉS (tant qu\'aucun test réel n\'a été fait) : absents du menu, création refusée ; SASPAY_ACTIVER_CODE_SMS=1 les rend disponibles', async () => {
  const { etat, env } = mondeAvecLimites({ avecSenegal: true, codeSmsValide: '123456' });
  // Un réseau Coris au Bénin dans la liste de SasPay.
  const fetchBase = global.fetch;
  global.fetch = async (url, o = {}) => {
    const rep = await fetchBase(url, o);
    if (String(url).endsWith('/pricing/my-rates/')) {
      const j = await rep.json();
      const { ligneTarif } = require('./helpers/faux-saspay');
      j.data.push(ligneTarif('BJ', 'Bénin', 'XOF', 'coris_bj', 'Coris Money Bénin'));
      return { ok: true, status: 200, json: async () => j };
    }
    return rep;
  };
  const restaurer = avecEnv(env);
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    let o = await appel(handler, { action: 'options' });
    const codes = o.pays.flatMap(p => p.reseaux.map(r => r.code));
    assert.ok(codes.includes('wave_sn') && codes.includes('mtn_bj'), 'les autres réseaux restent proposés');
    assert.ok(!codes.includes('wizall_sn') && !codes.includes('coris_bj'), 'masqués : ' + codes.join(','));
    assert.deepEqual(o.pays.find(p => p.code === 'SN').reseaux.map(r => r.code), ['wave_sn']);
    assert.equal((await appel(handler, WIZALL)).erreur, 'reseau_invalide', 'même en forçant la requête');
    assert.equal(etat.paiements.length, 0);

    process.env.SASPAY_ACTIVER_CODE_SMS = '1';
    o = await appel(handler, { action: 'options' });
    const codes2 = o.pays.flatMap(p => p.reseaux.map(r => r.code));
    assert.ok(codes2.includes('wizall_sn') && codes2.includes('coris_bj'));
    assert.equal((await appel(handler, WIZALL)).ok, true);
  } finally { global.fetch = fetchBase; restaurer(); }
});
