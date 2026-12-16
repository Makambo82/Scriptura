// Paiement en ligne SasPay (api/_lib/saspay.js, api/_lib/paiements.js, actions
// paiement-* de api/data.js). SasPay et Supabase sont SIMULÉS (aucun argent,
// aucun appel réel). Ce qu'on verrouille : le prix vient du serveur, la clé ne
// sort jamais, rien n'est activé sans « SUCCESS », et une activation n'a lieu
// qu'UNE fois même sous deux requêtes simultanées.
const test = require('node:test');
const assert = require('node:assert/strict');

const { CLE_SECRETE, creerRes, monde, chargerLibs, avecEnv, CLIENT, CFG_SB } = require('./helpers/faux-saspay');

test('le prix est décidé par le serveur : un montant envoyé par le navigateur est ignoré, plan et quantité vérifiés', async () => {
  const { etat, env } = monde();
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const r = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'pro', montant: 1, prix: 1, amount: 1 });
    assert.equal(r.ok, true);
    assert.equal(etat.corpsCreation.amount, '10000.00', 'Pro = 10 000 FCFA, jamais le « 1 » du client');
    assert.equal(etat.corpsCreation.currency, 'XOF');
    assert.equal(etat.paiements[0].montant, 10000);

    const creator = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'creator' });
    assert.equal(etat.corpsCreation.amount, '6000.00');
    assert.equal(creator.montant, 6000);

    const jetons = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'jeton', qte: 3 });
    assert.equal(etat.corpsCreation.amount, '9000.00', '3 jetons pour un visiteur sans abonnement');

    for (const faux of [{ plan: 'jeton', qte: 99 }, { plan: 'gratuit' }, { plan: 'creator', telephone: '12' }, { plan: 'creator', email: 'pas-un-email' }, { plan: 'creator', reseau: 'MTN BJ; drop' }]) {
      const mauvais = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, ...faux });
      assert.equal(mauvais.ok, false, JSON.stringify(faux) + ' doit être refusé');
    }
  } finally { restaurer(); }
});

test('un abonné Creator paie les jetons moins cher, un Pro n\'en achète pas', async () => {
  const { etat, env } = monde();
  etat.abonnes.push({ code: 'KOFIA1B2', plan: 'creator', expire_le: '2030-01-01', jetons_audit: 0 }, { code: 'PROX9Y8Z', plan: 'pro', expire_le: '2030-01-01', jetons_audit: 0 });
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'jeton', qte: 2, codeExistant: 'kofia1b2' });
    assert.equal(etat.corpsCreation.amount, '4000.00');
    const pro = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'jeton', qte: 1, codeExistant: 'PROX9Y8Z' });
    assert.equal(pro.erreur, 'pack_non_propose_au_pro');
    const inconnu = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'jeton', qte: 1, codeExistant: 'INCONNU' });
    assert.equal(inconnu.erreur, 'code_introuvable');
  } finally { restaurer(); }
});

test('la clé SasPay part dans l\'en-tête vers SasPay SEULEMENT, la clé d\'idempotence est l\'identifiant du paiement, et rien ne la renvoie', async () => {
  const { etat, env } = monde();
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const r = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'creator' });
    assert.equal(etat.entetesCreation.Authorization, 'Bearer ' + CLIENT_KEY());
    assert.equal(etat.entetesCreation['Idempotency-Key'], r.id, 'une nouvelle tentative réseau ne double jamais le débit');
    assert.ok(!JSON.stringify(r).includes('sk_test'), 'la clé n\'est jamais dans la réponse');
    assert.ok(!JSON.stringify(etat.paiements).includes('sk_test'), 'ni en base');
    assert.ok(!JSON.stringify(etat.corpsCreation).includes('sk_test'), 'ni dans le corps envoyé');
    // Le téléphone n'est jamais stocké en clair.
    assert.equal(etat.paiements[0].telephone_masque, '+229***050');
    assert.ok(!JSON.stringify(etat.paiements).includes('97505050'));
  } finally { restaurer(); }
});
function CLIENT_KEY() { return CLE_SECRETE; }

test('un refus de SasPay est signalé sans activer quoi que ce soit, avec le message de SasPay', async () => {
  const { etat, env } = monde({ refusCreation: 'Réseau non disponible pour ce pays.' });
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const r = await paiements.creerPaiement(CFG_SB(env), saspay.configSaspay(), { ...CLIENT, plan: 'creator' });
    assert.equal(r.ok, false);
    assert.equal(r.erreur, 'saspay_refuse');
    assert.match(r.detail, /Réseau non disponible/);
    assert.equal(etat.paiements[0].statut, 'echoue');
    assert.equal(etat.abonnes.length, 0);
  } finally { restaurer(); }
});

test('SUCCESS : le code d\'accès est créé UNE fois, avec le plan et 30 jours ; relire ne recrée rien', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS', montantSaspay: '6000.00' });
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const c = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'creator' });
    const a = await paiements.verifierEtActiver(CFG_SB(env), sp, c.id);
    assert.equal(a.statut, 'reussi');
    assert.match(a.code, /^AWA[A-Z]\d[A-Z]\d$/, 'format PRÉNOM + lettre chiffre lettre chiffre : ' + a.code);
    assert.equal(etat.abonnes.length, 1);
    assert.equal(etat.abonnes[0].plan, 'creator');
    assert.equal(etat.abonnes[0].actif, true);
    const dans30 = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0];
    assert.equal(etat.abonnes[0].expire_le, dans30);

    const encore = await paiements.verifierEtActiver(CFG_SB(env), sp, c.id);
    assert.equal(encore.code, a.code);
    assert.equal(etat.abonnes.length, 1, 'relire ne crée pas un second abonné');
  } finally { restaurer(); }
});

test('DEUX vérifications SIMULTANÉES d\'un paiement réussi : un seul code, un seul abonné', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const c = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'pro' });
    const [r1, r2] = await Promise.all([paiements.verifierEtActiver(CFG_SB(env), sp, c.id), paiements.verifierEtActiver(CFG_SB(env), sp, c.id)]);
    assert.equal(etat.abonnes.length, 1, 'deux requêtes en même temps ne créent qu\'UN abonné');
    const avecCode = [r1, r2].filter(r => r.code);
    assert.ok(avecCode.length >= 1);
    assert.ok(avecCode.every(r => r.code === etat.abonnes[0].code));
  } finally { restaurer(); }
});

test('PENDING : rien n\'est activé. Échec : rien n\'est activé non plus', async () => {
  for (const statut of ['PENDING', 'PROCESSING', 'FAILED', 'CANCELLED', 'EXPIRED']) {
    const { etat, env } = monde({ statutSaspay: statut });
    const restaurer = avecEnv(env);
    try {
      const { saspay, paiements } = await chargerLibs();
      const sp = saspay.configSaspay();
      const c = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'creator' });
      const r = await paiements.verifierEtActiver(CFG_SB(env), sp, c.id);
      assert.equal(etat.abonnes.length, 0, statut + ' : aucun accès ne doit être créé');
      assert.equal(r.code, null);
      assert.equal(r.statut, ['FAILED', 'CANCELLED', 'EXPIRED'].includes(statut) ? 'echoue' : 'en_attente');
    } finally { restaurer(); }
  }
});

test('montant ou devise inattendus chez SasPay : anomalie, aucun accès', async () => {
  for (const cas of [{ montantSaspay: '100.00' }, { deviseSaspay: 'USD' }]) {
    const { etat, env } = monde({ statutSaspay: 'SUCCESS', ...cas });
    const restaurer = avecEnv(env);
    try {
      const { saspay, paiements } = await chargerLibs();
      const sp = saspay.configSaspay();
      const c = await paiements.creerPaiement(CFG_SB(env), sp, { ...CLIENT, plan: 'creator' });
      const r = await paiements.verifierEtActiver(CFG_SB(env), sp, c.id);
      assert.equal(r.statut, 'anomalie', JSON.stringify(cas));
      assert.equal(etat.abonnes.length, 0);
    } finally { restaurer(); }
  }
});

test('renouvellement : repart de la fin si l\'abonnement court encore, d\'aujourd\'hui s\'il est expiré ; jetons additionnés sur la même ligne', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const futur = new Date(Date.now() + 10 * 24 * 3600 * 1000).toISOString().split('T')[0];
  etat.abonnes.push({ code: 'COURANT', plan: 'creator', expire_le: futur, actif: true, jetons_audit: 0 },
    { code: 'EXPIRE', plan: 'creator', expire_le: '2020-01-01', actif: false, jetons_audit: 0 },
    { code: 'JETONS1', plan: 'creator', expire_le: futur, actif: true, jetons_audit: 2 });
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const cfg = CFG_SB(env);
    let c = await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator', codeExistant: 'COURANT' });
    await paiements.verifierEtActiver(cfg, sp, c.id);
    const attendu = new Date(new Date(futur + 'T00:00:00').getTime() + 30 * 24 * 3600 * 1000).toISOString().split('T')[0];
    assert.equal(etat.abonnes.find(a => a.code === 'COURANT').expire_le, attendu, 'les 10 jours déjà payés ne sont pas perdus');

    c = await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'pro', codeExistant: 'EXPIRE' });
    await paiements.verifierEtActiver(cfg, sp, c.id);
    const ex = etat.abonnes.find(a => a.code === 'EXPIRE');
    assert.equal(ex.actif, true, 'le code est réactivé');
    assert.equal(ex.plan, 'pro');
    assert.equal(etat.abonnes.length, 3, 'aucune nouvelle ligne pour un renouvellement');

    c = await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'jeton', qte: 3, codeExistant: 'JETONS1' });
    const a = await paiements.verifierEtActiver(cfg, sp, c.id);
    assert.equal(etat.abonnes.find(a2 => a2.code === 'JETONS1').jetons_audit, 5, '2 + 3');
    assert.equal(a.jetons, 5);
  } finally { restaurer(); }
});

test('activation qui échoue après un vrai paiement : la réservation est libérée, un nouvel essai réussit', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const cfg = CFG_SB(env);
    const c = await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator' });
    const fetchSain = global.fetch;
    global.fetch = async (url, opts = {}) => {
      if (String(url).includes('/rest/v1/abonnes') && (opts.method || 'GET') === 'POST') return { ok: false, status: 500, json: async () => ({}) };
      return fetchSain(url, opts);
    };
    const raté = await paiements.verifierEtActiver(cfg, sp, c.id);
    assert.equal(raté.ok, false);
    assert.equal(raté.erreur, 'activation_echouee');
    assert.equal(etat.paiements[0].active_le, null, 'réservation libérée : le client qui a payé n\'est pas bloqué');
    global.fetch = fetchSain;
    const ok = await paiements.verifierEtActiver(cfg, sp, c.id);
    assert.equal(ok.statut, 'reussi');
    assert.equal(etat.abonnes.length, 1);
  } finally { restaurer(); }
});

test('api/data.js : les actions paiement-* sont réservées au fondateur, et état/erreur sans clé', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  etat.abonnes.length = 0;
  const restaurer = avecEnv(env);
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    // Pas admin : refus net, rien d'envoyé à SasPay.
    let res = creerRes();
    await handler({ method: 'POST', body: { resource: 'admin-stats', action: 'paiement-creer', code_acces: 'PAS-ADMIN', plan: 'creator', ...CLIENT }, headers: {}, query: {} }, res);
    assert.equal(res.statutRecu, 403);
    assert.equal(etat.appelsSaspay.length, 0, 'un non-fondateur ne déclenche AUCUN appel SasPay');

    // Admin : état, création, statut, puis le code.
    res = creerRes();
    await handler({ method: 'POST', body: { resource: 'admin-stats', action: 'paiement-etat', code_acces: 'ADMIN-TEST' }, headers: {}, query: {} }, res);
    assert.deepEqual(res.corpsRecu, { ok: true, configure: true, mode: 'test', desactive: false });
    assert.ok(!JSON.stringify(res.corpsRecu).includes('sk_test'));

    res = creerRes();
    await handler({ method: 'POST', body: { resource: 'admin-stats', action: 'paiement-creer', code_acces: 'ADMIN-TEST', plan: 'creator', ...CLIENT }, headers: {}, query: {} }, res);
    assert.equal(res.corpsRecu.ok, true);
    const id = res.corpsRecu.id;
    res = creerRes();
    await handler({ method: 'POST', body: { resource: 'admin-stats', action: 'paiement-statut', code_acces: 'ADMIN-TEST', id }, headers: {}, query: {} }, res);
    assert.equal(res.corpsRecu.statut, 'reussi');
    assert.ok(res.corpsRecu.code);
    assert.ok(!JSON.stringify(res.corpsRecu).includes('sk_test'));

    // Clé absente : message net, pas d'exception.
    delete process.env.SASPAY_SECRET_KEY;
    res = creerRes();
    await handler({ method: 'POST', body: { resource: 'admin-stats', action: 'paiement-creer', code_acces: 'ADMIN-TEST', plan: 'creator', ...CLIENT }, headers: {}, query: {} }, res);
    assert.deepEqual(res.corpsRecu, { ok: false, erreur: 'saspay_non_configure' });
    res = creerRes();
    await handler({ method: 'POST', body: { resource: 'admin-stats', action: 'paiement-etat', code_acces: 'ADMIN-TEST' }, headers: {}, query: {} }, res);
    assert.deepEqual(res.corpsRecu, { ok: true, configure: false, mode: null, desactive: false });
  } finally { restaurer(); }
});

test('vercel : toujours 12 fonctions au plus (aucun nouveau fichier dans api/)', () => {
  const fs = require('fs'), path = require('path');
  const n = fs.readdirSync(path.join(__dirname, '..', 'api')).filter(f => f.endsWith('.js')).length;
  assert.ok(n <= 12, 'plus de 12 fonctions : Vercel Hobby refuse le déploiement (' + n + ')');
});

test('lecture de la documentation officielle : les champs du paiement direct sont extraits (références résolues, cycles sans boucle infinie), les exemples écartés', async () => {
  const { env } = monde();
  const restaurer = avecEnv(env);
  const spec = {
    paths: {
      '/payments/softpay/': { post: { summary: 'Initier un paiement direct', requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Softpay' } } } } } },
      '/countries/': { get: { responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Pays' } } } } } } },
      '/payments/{payment_id}/confirm-otp/': { post: { summary: 'Confirmer le code SMS', requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['otp'], properties: { otp: { type: 'string' } } } } } }, responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string' } } } } } } } } },
      '/payments/{payment_id}/verify/': { get: { responses: { 200: { content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', enum: ['PENDING', 'SUCCESS', 'FAILED'] } } } } } } } } }
    },
    components: { schemas: {
      Softpay: { type: 'object', required: ['amount', 'customer'], properties: { amount: { type: 'string', example: '2500.00' }, customer: { $ref: '#/components/schemas/Client' } } },
      Client: { type: 'object', required: ['phone'], properties: { phone: { type: 'string' }, email: { type: 'string' }, parent: { $ref: '#/components/schemas/Client' } } },
      Pays: { type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, networks: { type: 'array' } } } }
    } }
  };
  const fetchOrigine = global.fetch;
  global.fetch = async (url) => String(url).includes('openapi.json') ? { ok: true, status: 200, json: async () => spec } : fetchOrigine(url);
  try {
    const { saspay } = await chargerLibs();
    const d = await saspay.lireDocumentation();
    assert.equal(d.ok, true);
    assert.deepEqual(d.softpay.corps.required, ['amount', 'customer']);
    assert.deepEqual(d.softpay.corps.properties.customer.required, ['phone'], 'la référence au schéma Client est résolue');
    assert.ok(!('example' in d.softpay.corps.properties.amount), 'les exemples sont écartés');
    assert.deepEqual(d.softpay.corps.properties.customer.properties.parent, { $ref: '#/components/schemas/Client' }, 'une référence circulaire s\'arrête proprement');
    assert.equal(d.pays.type, 'array');
    // Étape du code SMS : requête et réponse de confirm-otp, trouvées malgré le nom du paramètre.
    assert.equal(d.confirmerOtp.chemin, '/payments/{payment_id}/confirm-otp/');
    assert.deepEqual(d.confirmerOtp.requete.corps.required, ['otp']);
    assert.equal(d.confirmerOtp.reponse.properties.status.type, 'string');
    assert.deepEqual(d.reponseVerification.properties.status.enum, ['PENDING', 'SUCCESS', 'FAILED']);

    global.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const ko = await saspay.lireDocumentation();
    assert.equal(ko.ok, false);
    assert.match(ko.erreur, /404/);
    global.fetch = async () => { throw new Error('réseau'); };
    assert.equal((await saspay.lireDocumentation()).ok, false);
  } finally { global.fetch = fetchOrigine; restaurer(); }
});

test('« Voir les pays, réseaux et frais » : trois lectures séparées, si l\'une échoue les autres s\'affichent, une exception n\'est jamais un 500, aucune clé renvoyée', async () => {
  const { env } = monde();
  const restaurer = avecEnv(env);
  const fetchBase = global.fetch;
  let docEnPanne = false;
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.endsWith('/countries/')) return { ok: true, status: 200, json: async () => ({ success: true, data: [{ code: 'BJ', networks: ['mtn_bj'] }] }) };
    if (u.endsWith('/pricing/my-rates/')) return { ok: false, status: 403, json: async () => ({ success: false, error: { message: 'Compte non vérifié' } }) };
    if (u.includes('openapi.json')) { if (docEnPanne) throw new Error('boum'); return { ok: true, status: 200, json: async () => ({ paths: {} }) }; }
    return fetchBase(url, opts);
  };
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const lire = async (partie) => {
      const res = creerRes();
      await handler({ method: 'POST', headers: {}, query: {}, body: { resource: 'admin-stats', action: 'paiement-reseaux', partie, code_acces: 'ADMIN-TEST' } }, res);
      return res;
    };
    const pays = await lire('pays');
    assert.equal(pays.statutRecu, 200);
    assert.match(pays.corpsRecu.section.texte, /mtn_bj/, 'les pays s\'affichent');
    const tarifs = await lire('tarifs');
    assert.match(tarifs.corpsRecu.section.texte, /Indisponible : Compte non vérifié/, 'le refus des tarifs est dit, sans empêcher le reste');
    const doc = await lire('doc');
    assert.equal(doc.corpsRecu.ok, true);
    docEnPanne = true;
    const panne = await lire('doc');
    assert.equal(panne.statutRecu, 200, 'une panne de la documentation n\'est jamais un 500');
    assert.match(panne.corpsRecu.section.texte, /Indisponible/);
    for (const r of [pays, tarifs, doc, panne]) assert.ok(!JSON.stringify(r.corpsRecu).includes('sk_test'));
  } finally { global.fetch = fetchBase; restaurer(); }
});

test('multi-pays : pays et réseau viennent du catalogue SasPay, jamais d\'une valeur libre ; devise, pays, frais DEDUCTED et métadonnées partent à SasPay', async () => {
  const { etat, env } = monde();
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const cfg = CFG_SB(env);
    const ci = await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator', pays: 'ci', reseau: 'WAVE_CI', telephone: '07 07 07 07 07' });
    assert.equal(ci.ok, true, JSON.stringify(ci));
    assert.equal(etat.corpsCreation.country, 'CI');
    assert.equal(etat.corpsCreation.network, 'wave_ci');
    assert.equal(etat.corpsCreation.currency, 'XOF');
    assert.equal(etat.corpsCreation.customer.phone, '+225' + '0707070707', 'l\'indicatif du pays choisi est ajouté, les zéros de tête sont conservés');
    assert.equal(etat.corpsCreation.fee_charge_mode, 'DEDUCTED', 'le client paie exactement le prix affiché');
    assert.ok(!('otp' in etat.corpsCreation), 'pas d\'OTP sur un réseau qui n\'en exige pas');
    assert.equal(etat.paiements[0].pays, 'CI');
    assert.equal(etat.paiements[0].devise, 'XOF');

    // Un réseau d'un AUTRE pays, un pays absent du catalogue : refusés avant d'encaisser.
    const avant = etat.appelsSaspay.length;
    assert.equal((await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator', pays: 'BJ', reseau: 'wave_ci' })).erreur, 'reseau_invalide');
    assert.equal((await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator', pays: 'SN', reseau: 'wave_sn' })).erreur, 'pays_invalide');
    assert.equal((await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator', catalogue: [] })).erreur, 'pays_invalide', 'sans catalogue : rien n\'est possible');
    assert.equal(etat.appelsSaspay.length, avant, 'aucun appel à SasPay pour ces refus');

    // Mode de frais ADD_ON si le propriétaire le choisit.
    process.env.SASPAY_FRAIS = 'ADD_ON';
    await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator' });
    assert.equal(etat.corpsCreation.fee_charge_mode, 'ADD_ON');
  } finally { restaurer(); }
});

test('OTP préalable (Orange Money CI et Burkina) : exigé AVANT d\'encaisser, transmis à SasPay, jamais envoyé sur un réseau qui n\'en veut pas', async () => {
  const { etat, env } = monde();
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const cfg = CFG_SB(env);
    const base = { ...CLIENT, plan: 'creator', pays: 'CI', reseau: 'orange_ci', telephone: '07 07 07 07 07' };
    for (const mauvais of ['', '  ', 'ab', 'code trop long pour un otp', 'a;b']) {
      assert.equal((await paiements.creerPaiement(cfg, sp, { ...base, otp: mauvais })).erreur, 'otp_requis', JSON.stringify(mauvais));
    }
    assert.equal(etat.appelsSaspay.length, 0, 'rien n\'est envoyé à SasPay sans le code');
    assert.equal(etat.paiements.length, 0, 'ni enregistré');
    const ok = await paiements.creerPaiement(cfg, sp, { ...base, otp: ' 482913 ' });
    assert.equal(ok.ok, true);
    assert.equal(etat.corpsCreation.otp, '482913');
    await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator', otp: '123456' });
    assert.ok(!('otp' in etat.corpsCreation), 'un OTP envoyé sur MTN Bénin est ignoré');
  } finally { restaurer(); }
});

test('SasPay exige e-mail, prénom et nom : le créateur n\'a qu\'un prénom et un téléphone, le reste est neutre ; e-mail joignable si SASPAY_EMAIL_CLIENT est défini', async () => {
  const { etat, env } = monde();
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const cfg = CFG_SB(env);
    const seulement = { plan: 'creator', prenom: 'Awa', telephone: '97505050', pays: 'BJ', reseau: 'mtn_bj', catalogue: CLIENT.catalogue };
    const a = await paiements.creerPaiement(cfg, sp, seulement);
    assert.equal(a.ok, true);
    const c = etat.corpsCreation.customer;
    assert.deepEqual([c.first_name, c.last_name, c.phone], ['AWA', 'Client', '+22997505050']);
    assert.match(c.email, /^client\+pay[0-9a-f]{8}@example\.com$/, 'e-mail neutre et unique par paiement : ' + c.email);

    process.env.SASPAY_EMAIL_CLIENT = 'patron+ancien@gmail.com';
    await paiements.creerPaiement(cfg, sp, seulement);
    assert.match(etat.corpsCreation.customer.email, /^patron\+pay[0-9a-f]{8}@gmail\.com$/, 'les reçus arrivent chez le propriétaire');
    delete process.env.SASPAY_EMAIL_CLIENT;

    await paiements.creerPaiement(cfg, sp, { ...seulement, email: 'awa@vrai-mail.com' });
    assert.equal(etat.corpsCreation.customer.email, 'awa@vrai-mail.com', 'un e-mail donné par le créateur est respecté');
    assert.equal((await paiements.creerPaiement(cfg, sp, { ...seulement, email: 'pas un mail' })).erreur, 'email_invalide');
  } finally { restaurer(); }
});

test('autre monnaie que le FCFA : proposée seulement avec un taux, prix converti et arrondi, vérifié dans cette devise', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS', deviseSaspay: 'GNF', montantSaspay: '90000.00' });
  const restaurer = avecEnv(env);
  try {
    const { saspay, paiements } = await chargerLibs();
    const sp = saspay.configSaspay();
    const cfg = CFG_SB(env);
    const gn = [{ code: 'GN', nom: 'Guinée', devise: 'GNF', indicatif: '224', taux: 15, reseaux: [{ code: 'mtn_gn', nom: 'MTN MoMo Guinea', otp: false, otpInstructions: '' }] }];
    const c = await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator', pays: 'GN', reseau: 'mtn_gn', telephone: '620000000', catalogue: gn });
    assert.equal(c.ok, true, JSON.stringify(c));
    assert.equal(etat.corpsCreation.currency, 'GNF');
    assert.equal(etat.corpsCreation.amount, '90000.00', '6 000 FCFA x 15');
    assert.equal(etat.corpsCreation.customer.phone, '+224620000000');
    assert.equal(c.devise, 'GNF');
    const act = await paiements.verifierEtActiver(cfg, sp, c.id);
    assert.equal(act.statut, 'reussi', 'le montant payé est comparé dans SA devise, pas en FCFA');
    // Sans taux : pas de prix honnête.
    const sansTaux = [{ ...gn[0], taux: null }];
    assert.equal((await paiements.creerPaiement(cfg, sp, { ...CLIENT, plan: 'creator', pays: 'GN', reseau: 'mtn_gn', catalogue: sansTaux })).erreur, 'devise_non_prise_en_charge');
  } finally { restaurer(); }
});
