// Catalogue pays → réseaux de paiement, construit sur le format RÉEL de
// GET /pricing/my-rates/ de SasPay (relevé avec le compte du propriétaire).
const test = require('node:test');
const assert = require('node:assert/strict');
const { ligneTarif } = require('./helpers/faux-saspay');

const L = ligneTarif;
// Extrait fidèle des données SasPay : Bénin, Côte d'Ivoire, Burkina (OTP), Mali (grille vide),
// Guinée (GNF), pays hors Afrique francophone, crypto, RDC en USD, réseau fermé.
const LIGNES = [
  L('BF', 'Burkina Faso', 'XOF', 'moov_bf', 'Moov Burkina'),
  L('BF', 'Burkina Faso', 'XOF', 'orange_bf', 'Orange Burkina', { otp: true, consigne: 'Composez *144*4*6*{amount}# pour générer le code.' }),
  L('BJ', 'Bénin', 'XOF', 'celtiis_bj', 'Celtiis Cash Bénin'),
  L('BJ', 'Bénin', 'XOF', 'mtn_bj', 'MTN Bénin'),
  L('BJ', 'Bénin', 'XOF', 'moov_bj', 'Moov Bénin'),
  L('CI', "Côte d'Ivoire", 'XOF', 'djamo_ci', 'Djamo'),
  L('CI', "Côte d'Ivoire", 'XOF', 'mtn_ci', 'MTN MoMo CI'),
  L('CI', "Côte d'Ivoire", 'XOF', 'moov_ci', 'Moov Money CI'),
  L('CI', "Côte d'Ivoire", 'XOF', 'orange_ci', 'Orange Money CI', { otp: true, consigne: 'composez #144*82# puis option 2' }),
  L('CI', "Côte d'Ivoire", 'XOF', 'wave_ci', 'Wave CI'),
  L('CM', 'Cameroun', 'XAF', 'mtn_cm', 'MTN Cameroun'),
  L('GN', 'Guinée', 'GNF', 'mtn_gn', 'MTN Guinée'),
  L('ML', 'Mali', 'XOF', 'mobi_cash_ml', 'Mobi Cash', { tiers: false }),
  L('ML', 'Mali', 'XOF', 'orange_ml', 'Orange Mali'),
  L('SN', 'Sénégal', 'XOF', 'wave_sn', 'Wave Sénégal', { dispo: false }),
  L('GH', 'Ghana', 'GHS', 'mtn_gh', 'MTN Ghana'),
  L('KE', 'Kenya', 'KES', 'mpesa_ke', 'M-Pesa'),
  L('NG', 'Nigeria', 'NGN', 'bank_ng', 'Banque'),
  L('XC', 'RDC (USD)', 'USD', 'orange_cd_usd', 'Orange USD'),
  L('XY', 'Crypto', 'USDT', 'usdt', 'USDT')
];

async function charger() {
  return import('../api/_lib/saspay-catalogue.js?t=' + Date.now() + Math.random());
}
function avecEnv(env) { const avant = { ...process.env }; Object.assign(process.env, env); return () => { process.env = avant; }; }

test('catalogue : pays francophones aux réseaux réellement ouverts, triés, FCFA à parité, pays hors zone écartés', async () => {
  const { construireCatalogue } = await charger();
  const c = construireCatalogue(LIGNES, { exclus: new Set(), taux: {} });
  assert.deepEqual(c.map(p => p.code), ['BJ', 'BF', 'CM', 'CI', 'ML'], 'Bénin, Burkina, Cameroun, Côte d\'Ivoire, Mali : Guinée sans taux, Sénégal fermé, Ghana/Kenya/Nigeria/RDC/crypto hors zone ou sans prix');
  const par = Object.fromEntries(c.map(p => [p.code, p]));
  assert.deepEqual(par.BJ.reseaux.map(r => r.code), ['celtiis_bj', 'moov_bj', 'mtn_bj']);
  assert.deepEqual([par.BJ.devise, par.BJ.indicatif, par.BJ.taux], ['XOF', '229', 1]);
  assert.deepEqual(par.CM.reseaux.map(r => r.code), ['mtn_cm']);
  assert.deepEqual([par.CM.devise, par.CM.indicatif], ['XAF', '237'], 'XAF aussi à parité avec le FCFA');
  assert.deepEqual(par.CI.reseaux.map(r => r.code), ['djamo_ci', 'moov_ci', 'mtn_ci', 'orange_ci', 'wave_ci']);
  assert.deepEqual(par.ML.reseaux.map(r => r.code), ['orange_ml'], 'Mobi Cash : grille de frais vide = pas encore ouvert');
});

test('OTP : seuls Orange (CI, Burkina) l\'exigent, avec la consigne de SasPay ; jamais de consigne sur un réseau sans OTP', async () => {
  const { construireCatalogue } = await charger();
  const c = construireCatalogue(LIGNES, { exclus: new Set(), taux: {} });
  const tous = c.flatMap(p => p.reseaux.map(r => ({ pays: p.code, ...r })));
  assert.deepEqual(tous.filter(r => r.otp).map(r => r.code).sort(), ['orange_bf', 'orange_ci']);
  assert.match(tous.find(r => r.code === 'orange_bf').otpInstructions, /\{amount\}/);
  assert.ok(tous.filter(r => !r.otp).every(r => r.otpInstructions === ''));
});

test('autre monnaie : la Guinée n\'est proposée qu\'avec un taux (SASPAY_TAUX), prix arrondi à la centaine', async () => {
  const { construireCatalogue, prixEnDevise, tauxConfigures } = await charger();
  const restaurer = avecEnv({ SASPAY_TAUX: 'GNF:15.5, XXX, usd:2, KES:abc, CDF:-3, USD:0.0016' });
  try {
    assert.deepEqual(tauxConfigures(), { GNF: 15.5 }, 'seules les entrées valides comptent ; un taux inférieur à 1 (USD) est refusé : il donnerait des prix à virgule');
    const c = construireCatalogue(LIGNES, { exclus: new Set(), taux: tauxConfigures() });
    const gn = c.find(p => p.code === 'GN');
    assert.ok(gn, 'Guinée proposée avec son taux');
    assert.equal(gn.devise, 'GNF');
    assert.equal(prixEnDevise(6000, gn), 93000);
    assert.equal(prixEnDevise(2500, gn), 38800);
    assert.equal(prixEnDevise(6000, { devise: 'XOF', taux: 1 }), 6000);
    assert.equal(prixEnDevise(6000, { devise: 'XAF', taux: 1 }), 6000);
    assert.equal(prixEnDevise(6000, { devise: 'GNF' }), null, 'pas de taux, pas de prix');
    assert.equal(prixEnDevise(6000, null), null);
  } finally { restaurer(); }
});

test('exclusions : SASPAY_RESEAUX_EXCLUS masque un réseau, un pays sans réseau restant disparaît', async () => {
  const { construireCatalogue } = await charger();
  const restaurer = avecEnv({ SASPAY_RESEAUX_EXCLUS: ' Wave_CI , orange_ml, mtn_cm' });
  try {
    const c = construireCatalogue(LIGNES, { taux: {} });
    assert.ok(!c.find(p => p.code === 'CI').reseaux.some(r => r.code === 'wave_ci'));
    assert.ok(!c.some(p => p.code === 'ML'), 'Mali n\'a plus de réseau');
    assert.ok(!c.some(p => p.code === 'CM'));
  } finally { restaurer(); }
});

test('données malformées : lignes vides, codes bizarres, doublons, JSON inattendu ne cassent rien', async () => {
  const { construireCatalogue } = await charger();
  assert.deepEqual(construireCatalogue(null), []);
  assert.deepEqual(construireCatalogue({}), []);
  assert.deepEqual(construireCatalogue([null, 5, 'x', {}, { country_code: 'BJ' }, { country_code: 'BJ', network_code: 'MTN BJ !', payin: { available: true, tiers: [1] }, currency: 'XOF' }]), []);
  const c = construireCatalogue([L('BJ', 'Bénin', 'XOF', 'mtn_bj', 'MTN'), L('BJ', 'Bénin', 'XOF', 'mtn_bj', 'MTN bis'), L('bj', 'Bénin', 'XOF', 'MOOV_BJ', 'Moov')], { exclus: new Set(), taux: {} });
  assert.deepEqual(c[0].reseaux.map(r => r.code), ['moov_bj', 'mtn_bj'], 'doublon ignoré, casse normalisée');
});

test('mode des frais : le client paie le prix affiché (DEDUCTED) sauf choix contraire du propriétaire', async () => {
  const { modeFrais } = await charger();
  assert.equal(modeFrais(), 'DEDUCTED');
  let r = avecEnv({ SASPAY_FRAIS: 'add_on' }); assert.equal(modeFrais(), 'ADD_ON'); r();
  r = avecEnv({ SASPAY_FRAIS: 'nimporte' }); assert.equal(modeFrais(), 'DEDUCTED'); r();
});

test('téléphone : indicatif du pays choisi ajouté, zéros de tête gardés, formats courants acceptés, déchets refusés', async () => {
  const { normaliserTelephonePays: n } = await charger();
  assert.equal(n('97 50 50 50', '229'), '+22997505050');
  assert.equal(n('01 97 50 50 50', '229'), '+2290197505050', 'les numéros béninois à 10 chiffres gardent leur 01');
  assert.equal(n('07.07.07.07.07', '225'), '+2250707070707');
  assert.equal(n('+225 07 07 07 07 07', '225'), '+2250707070707');
  assert.equal(n('00225 0707070707', '225'), '+2250707070707');
  assert.equal(n('22997505050', '229'), '+22997505050', 'déjà précédé de l\'indicatif');
  assert.equal(n('(229) 97-50-50-50', '229'), '+22997505050');
  for (const mauvais of ['', '12', 'abcdefgh', '+', '1234567890123456789', null, undefined]) assert.equal(n(mauvais, '229'), null, String(mauvais));
});

test('catalogue en direct : cache de 10 min, secours si SasPay tombe, null si rien de connu', async () => {
  const lib = await charger();
  const restaurer = avecEnv({ SASPAY_SECRET_KEY: 'sk_live_x', SASPAY_CATALOGUE_SANS_CACHE: '' });
  const fetchAvant = global.fetch;
  let appels = 0, panne = false;
  global.fetch = async (url) => {
    appels++;
    if (panne) return { ok: false, status: 502, json: async () => ({}), text: async () => '' };
    return { ok: true, status: 200, json: async () => ({ success: true, data: LIGNES }), text: async () => '' };
  };
  try {
    const { configSaspay } = await import('../api/_lib/saspay.js?t=' + Date.now());
    const cfg = configSaspay();
    lib._viderCacheCatalogue();
    panne = true;
    assert.equal(await lib.catalogueDePaiement(cfg), null, 'rien de connu et SasPay en panne');
    panne = false;
    const a = await lib.catalogueDePaiement(cfg);
    assert.ok(a.length >= 4);
    const n = appels;
    await lib.catalogueDePaiement(cfg);
    assert.equal(appels, n, 'deuxième lecture servie par le cache');
    panne = true;
    assert.deepEqual(await lib.catalogueDePaiement(cfg, { forcer: true }), a, 'SasPay tombe : le dernier catalogue connu sert de secours');
  } finally { global.fetch = fetchAvant; restaurer(); lib._viderCacheCatalogue(); }
});
