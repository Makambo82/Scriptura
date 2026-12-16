// Paiement en ligne OUVERT AUX CRÉATEURS (api/data.js, resource=paiement) :
// sans compte, en production. SasPay et Supabase simulés.
const test = require('node:test');
const assert = require('node:assert/strict');
const { monde, avecEnv, CLIENT, creerRes } = require('./helpers/faux-saspay');

// Le faux Supabase doit aussi répondre aux compteurs de limite (rpc consommer_usage).
function mondeAvecLimites(opts) {
  const m = monde(opts);
  const fetchBase = global.fetch;
  const compteurs = {};
  m.compteurs = compteurs;
  global.fetch = async (url, o = {}) => {
    const u = String(url);
    if (u.includes('/rest/v1/rpc/consommer_usage')) {
      const c = JSON.parse(o.body);
      compteurs[c.p_ref] = (compteurs[c.p_ref] || 0) + (c.p_increment || 1);
      return { ok: true, status: 200, json: async () => compteurs[c.p_ref] <= c.p_plafond };
    }
    return fetchBase(url, o);
  };
  return m;
}

async function appel(handler, corps, ip = '1.2.3.4') {
  const res = creerRes();
  res.setHeader = () => {};
  await handler({ method: 'POST', headers: { 'x-forwarded-for': ip }, query: {}, body: { resource: 'paiement', ...corps } }, res);
  return res.corpsRecu;
}
const FORMULAIRE = { plan: 'creator', prenom: 'Awa', telephone: '97505050', pays: 'BJ', reseau: 'mtn_bj' };

test('options : disponible avec les réseaux, prix décidés côté serveur ; coupé par l\'interrupteur ou sans clé : indisponible', async () => {
  const { env } = mondeAvecLimites();
  const restaurer = avecEnv(env);
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    let o = await appel(handler, { action: 'options' });
    assert.deepEqual([o.ok, o.disponible, o.fraisMode], [true, true, 'DEDUCTED']);
    assert.deepEqual(o.pays.map(p => p.code), ['BJ', 'CI'], 'seuls les pays francophones aux réseaux utilisables (Ghana écarté)');
    const bj = o.pays[0];
    assert.deepEqual([bj.nom, bj.devise, bj.indicatif], ['Bénin', 'XOF', '229']);
    assert.deepEqual(bj.reseaux.map(r => r.code), ['celtiis_bj', 'moov_bj', 'mtn_bj']);
    const ci = o.pays[1];
    const orange = ci.reseaux.find(r => r.code === 'orange_ci');
    assert.equal(orange.otp, true);
    assert.match(orange.otpInstructions, /#144\*82#/);
    assert.ok(!JSON.stringify(o).includes('tiers') && !JSON.stringify(o).includes('sk_test'), 'rien d\'interne ne sort');

    process.env.SASPAY_RESEAUX_EXCLUS = 'moov_bj';
    o = await appel(handler, { action: 'options' });
    assert.deepEqual(o.pays[0].reseaux.map(r => r.code), ['celtiis_bj', 'mtn_bj'], 'un réseau problématique se masque sans redéployer');
    delete process.env.SASPAY_RESEAUX_EXCLUS;

    process.env.SASPAY_DESACTIVER = '1';
    o = await appel(handler, { action: 'options' });
    assert.deepEqual([o.disponible, o.pays], [false, []]);
    assert.deepEqual(await appel(handler, { action: 'creer', ...FORMULAIRE }), { ok: false, erreur: 'paiement_indisponible' }, 'aucun détail technique côté public');
    assert.deepEqual(await appel(handler, { action: 'statut', id: '11111111-2222-3333-4444-555555555555' }), { ok: false, erreur: 'paiement_indisponible' });
    delete process.env.SASPAY_DESACTIVER;

    delete process.env.SASPAY_SECRET_KEY;
    assert.equal((await appel(handler, { action: 'options' })).disponible, false);
  } finally { restaurer(); }
});

test('parcours complet SANS COMPTE : création, attente, SUCCESS, code d\'accès ; seuls les champs utiles sont renvoyés', async () => {
  const { etat, env } = mondeAvecLimites({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv(env);
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const c = await appel(handler, { action: 'creer', ...FORMULAIRE, montant: 1, prix: 1 });
    assert.equal(c.ok, true);
    assert.equal(c.montant, 6000, 'le prix du serveur, jamais celui du navigateur');
    assert.equal(etat.corpsCreation.country, 'BJ');
    assert.equal(etat.corpsCreation.customer.phone, '+22997505050');
    assert.ok(!('code' in c) && !JSON.stringify(c).includes('sk_test'));

    const s = await appel(handler, { action: 'statut', id: c.id });
    assert.equal(s.statut, 'reussi');
    assert.match(s.code, /^AWA[A-Z]\d[A-Z]\d$/);
    assert.equal(s.plan, 'creator');
    assert.deepEqual(Object.keys(s).sort(), ['code', 'expireLe', 'jetons', 'montant', 'ok', 'plan', 'statut'].sort(), 'rien d\'interne ne fuit (ni id SasPay, ni téléphone, ni erreur)');
    assert.equal(etat.abonnes.length, 1);
  } finally { restaurer(); }
});

test('refus nets : réseau ou pays non proposé, plan ou numéro invalide, code jeton non renouvelable, jamais de rétrogradation', async () => {
  const { etat, env } = mondeAvecLimites();
  etat.abonnes.push({ code: 'PROX9Y8Z', plan: 'pro', expire_le: '2030-01-01', jetons_audit: 0 }, { code: 'JETONZ12', plan: 'jeton', expire_le: null, jetons_audit: 2 });
  const restaurer = avecEnv(env);
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, reseau: 'wave_sn' })).erreur, 'reseau_invalide');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, reseau: 'wave_ci' })).erreur, 'reseau_invalide', 'réseau d\'un autre pays');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, pays: 'SN', reseau: 'wave_sn' })).erreur, 'pays_invalide');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, pays: 'GH', reseau: 'mtn_gh' })).erreur, 'pays_invalide', 'pays hors Afrique francophone');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, pays: 'CI', reseau: 'orange_ci' })).erreur, 'otp_requis', 'OTP Orange exigé avant d\'encaisser');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, plan: 'gratuit' })).erreur, 'plan_invalide');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, telephone: '12' })).erreur, 'telephone_invalide');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, plan: 'creator', codeExistant: 'PROX9Y8Z' })).erreur, 'plan_inferieur', 'un paiement Creator ne rétrograde pas un code Pro');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, plan: 'pro', codeExistant: 'JETONZ12' })).erreur, 'code_jeton_non_renouvelable', 'refusé AVANT d\'encaisser');
    assert.equal(etat.paiements.length, 0, 'aucun de ces refus n\'a créé de paiement');
    assert.equal(etat.appelsSaspay.filter(a => /softpay|verify/.test(a.u)).length, 0, 'ni encaissé chez SasPay (lire le catalogue reste permis)');
    // Un pays valide avec son réseau : indicatif et devise du pays.
    const ok = await appel(handler, { action: 'creer', ...FORMULAIRE, pays: 'CI', reseau: 'wave_ci', telephone: '07 07 07 07 07' });
    assert.equal(ok.ok, true);
    assert.equal(etat.corpsCreation.country, 'CI');
    assert.equal(etat.corpsCreation.customer.phone, '+2250707070707');
    const orangeOk = await appel(handler, { action: 'creer', ...FORMULAIRE, pays: 'CI', reseau: 'orange_ci', otp: '123456' });
    assert.equal(orangeOk.ok, true);
    assert.equal(etat.corpsCreation.otp, '123456');
    // Pro peut renouveler son propre code Pro ; Creator peut passer Pro.
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE, plan: 'pro', codeExistant: 'PROX9Y8Z' })).ok, true);
  } finally { restaurer(); }
});

test('filets anti-abus : 12 paiements par IP et par jour, 5 par numéro, sans jamais écrire un numéro en clair dans les compteurs', async () => {
  const { etat, compteurs, env } = mondeAvecLimites();
  const restaurer = avecEnv(env);
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    // Même numéro : le 6e est refusé, depuis des IP différentes.
    const resultats = [];
    for (let i = 0; i < 6; i++) resultats.push((await appel(handler, { action: 'creer', ...FORMULAIRE }, '10.0.0.' + (i + 1))).ok);
    assert.deepEqual(resultats, [true, true, true, true, true, false], 'un numéro ne peut pas être harcelé');
    assert.equal((await appel(handler, { action: 'creer', ...FORMULAIRE }, '10.0.0.9')).erreur, 'trop_de_tentatives');
    assert.ok(Object.keys(compteurs).every(k => !k.includes('97505050')), 'le numéro n\'apparaît jamais en clair : ' + Object.keys(compteurs).join(' | '));

    // Même IP, numéros différents : plafond de 12.
    let refus = null;
    for (let i = 0; i < 14; i++) {
      const r = await appel(handler, { action: 'creer', ...FORMULAIRE, telephone: '9700' + String(1000 + i) }, '9.9.9.9');
      if (!r.ok && refus === null) refus = i;
    }
    assert.equal(refus, 12, 'le 13e paiement d\'une même IP est refusé');
  } finally { restaurer(); }
});

test('le statut d\'un paiement inconnu ou mal formé est refusé proprement ; GET refusé', async () => {
  const { env } = mondeAvecLimites();
  const restaurer = avecEnv(env);
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    assert.equal((await appel(handler, { action: 'statut', id: 'pas-un-uuid' })).erreur, 'identifiant_invalide');
    assert.equal((await appel(handler, { action: 'statut', id: '11111111-2222-3333-4444-555555555555' })).erreur, 'paiement_introuvable');
    assert.equal((await appel(handler, { action: 'statut' })).ok, false);
    assert.equal((await appel(handler, { action: 'nimporte' })).erreur, 'action_inconnue');
    const res = creerRes(); res.setHeader = () => {};
    await handler({ method: 'GET', headers: {}, query: { resource: 'paiement' } }, res);
    assert.equal(res.statutRecu, 405);
  } finally { restaurer(); }
});
