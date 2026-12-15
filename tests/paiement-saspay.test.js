// Paiement en ligne SasPay (api/_lib/saspay.js, api/_lib/paiements.js, actions
// paiement-* de api/data.js). SasPay et Supabase sont SIMULÉS (aucun argent,
// aucun appel réel). Ce qu'on verrouille : le prix vient du serveur, la clé ne
// sort jamais, rien n'est activé sans « SUCCESS », et une activation n'a lieu
// qu'UNE fois même sous deux requêtes simultanées.
const test = require('node:test');
const assert = require('node:assert/strict');

const CLE_SECRETE = 'sk_test_CLE_TRES_SECRETE_123';

function creerRes() {
  const res = { statutRecu: null, corpsRecu: null };
  res.status = (s) => { res.statutRecu = s; return res; };
  res.json = (b) => { res.corpsRecu = b; return res; };
  return res;
}

// Faux Supabase (tables paiements + abonnes en mémoire) et faux SasPay.
function monde({ statutSaspay = 'SUCCESS', montantSaspay, deviseSaspay, refusCreation = null } = {}) {
  const etat = { paiements: [], abonnes: [], appelsSaspay: [], corpsCreation: null, entetesCreation: null };
  const cfgSupabase = { SUPABASE_URL: 'https://exemple.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'cle-service-role-test', SASPAY_SECRET_KEY: CLE_SECRETE, CODE_ADMIN: 'ADMIN-TEST' };
  const rep = (corps, ok = true, status = 200) => ({ ok, status, json: async () => corps });

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const methode = (opts.method || 'GET').toUpperCase();
    const corps = opts.body ? JSON.parse(opts.body) : null;

    if (u.startsWith('https://api.saspay.me')) {
      etat.appelsSaspay.push({ u, methode, entetes: opts.headers || {}, corps });
      if (u.endsWith('/payments/softpay/')) {
        etat.corpsCreation = corps; etat.entetesCreation = opts.headers;
        if (refusCreation) return rep({ success: false, message: refusCreation }, false, 400);
        return rep({ success: true, code: 201, data: { id: 'sp-123', status: 'PENDING', checkout_url: '', instructions: '' } }, true, 201);
      }
      if (/\/payments\/sp-123\/verify\/$/.test(u)) {
        const d = { id: 'sp-123', status: statutSaspay, net_amount: '5800.00', currency: deviseSaspay || 'XOF' };
        if (montantSaspay != null) d.amount = String(montantSaspay);
        return rep({ success: true, code: 200, data: d });
      }
      return rep({ success: false }, false, 404);
    }

    if (u.includes('/rest/v1/abonnes')) {
      const code = decodeURIComponent((/code=ilike\.([^&]+)/.exec(u) || [])[1] || '');
      if (methode === 'GET') return rep(etat.abonnes.filter(a => a.code.toLowerCase() === code.toLowerCase()));
      if (methode === 'POST') { etat.abonnes.push(corps); return rep(null, true, 201); }
      if (methode === 'PATCH') { etat.abonnes.filter(a => a.code.toLowerCase() === code.toLowerCase()).forEach(a => Object.assign(a, corps)); return rep(null, true, 204); }
    }

    if (u.includes('/rest/v1/paiements')) {
      const id = (/[?&]id=eq\.([^&]+)/.exec(u) || [])[1];
      if (methode === 'POST') { etat.paiements.push({ active_le: null, code_acces: null, saspay_id: null, ...corps }); return rep(null, true, 201); }
      if (methode === 'GET') return rep(etat.paiements.filter(p => p.id === id));
      if (methode === 'PATCH') {
        const cible = etat.paiements.filter(p => p.id === id
          && (!/statut=eq\.en_attente/.test(u) || p.statut === 'en_attente')
          && (!/code_acces=is\.null/.test(u) || p.code_acces == null)
          && (!/or=\(active_le\.is\.null/.test(u) || p.active_le == null || new Date(p.active_le) < new Date(Date.now() - 2 * 60 * 1000))
          && (!/active_le=is\.null/.test(u) || /or=/.test(u) || p.active_le == null));
        cible.forEach(p => Object.assign(p, corps));
        return rep(/return=representation/.test(opts.headers.Prefer || '') ? cible.map(p => ({ ...p })) : null, true, 200);
      }
    }
    return rep({}, true, 200);
  };
  return { etat, env: cfgSupabase };
}

async function chargerLibs() {
  const bust = '?t=' + Date.now() + Math.random();
  const saspay = await import('../api/_lib/saspay.js' + bust);
  const paiements = await import('../api/_lib/paiements.js' + bust);
  return { saspay, paiements };
}
function avecEnv(env) { const avant = { ...process.env }; Object.assign(process.env, env); return () => { process.env = avant; }; }

const CLIENT = { prenom: 'Awa', nom: 'Sossou', email: 'awa@example.com', telephone: '+22997505050', reseau: 'mtn_bj', pays: 'BJ' };
const CFG_SB = (env) => ({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });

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

    for (const faux of [{ plan: 'jeton', qte: 99 }, { plan: 'gratuit' }, { plan: 'creator', telephone: '0597505050' }, { plan: 'creator', email: 'pas-un-email' }, { plan: 'creator', reseau: 'MTN BJ; drop' }]) {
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
    assert.deepEqual(res.corpsRecu, { ok: true, configure: true, mode: 'test' });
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
    assert.deepEqual(res.corpsRecu, { ok: true, configure: false, mode: null });
  } finally { restaurer(); }
});

test('vercel : toujours 12 fonctions au plus (aucun nouveau fichier dans api/)', () => {
  const fs = require('fs'), path = require('path');
  const n = fs.readdirSync(path.join(__dirname, '..', 'api')).filter(f => f.endsWith('.js')).length;
  assert.ok(n <= 12, 'plus de 12 fonctions : Vercel Hobby refuse le déploiement (' + n + ')');
});

test('PRODUCTION VERROUILLÉE : une clé sk_live_ ne débite personne tant que SASPAY_AUTORISER_PRODUCTION n\'est pas à 1', async () => {
  const { etat, env } = monde({ statutSaspay: 'SUCCESS' });
  const restaurer = avecEnv({ ...env, SASPAY_SECRET_KEY: 'sk_live_VRAIE_CLE_PRODUCTION' });
  try {
    const { default: handler } = await import('../api/data.js?t=' + Date.now());
    const appel = async (action, extra) => {
      const res = creerRes();
      await handler({ method: 'POST', body: { resource: 'admin-stats', action, code_acces: 'ADMIN-TEST', ...extra }, headers: {}, query: {} }, res);
      return res.corpsRecu;
    };

    // Verrouillée par défaut : l'état le dit, création et statut sont refusés, SasPay n'est jamais appelé.
    assert.deepEqual(await appel('paiement-etat'), { ok: true, configure: true, mode: 'live_verrouille' });
    assert.deepEqual(await appel('paiement-creer', { plan: 'creator', ...CLIENT }), { ok: false, erreur: 'production_verrouillee' });
    assert.deepEqual(await appel('paiement-statut', { id: '11111111-2222-3333-4444-555555555555' }), { ok: false, erreur: 'production_verrouillee' });
    assert.equal(etat.appelsSaspay.length, 0, 'aucun appel à SasPay avec une clé de production non autorisée');
    assert.equal(etat.paiements.length, 0, 'et rien n\'est même enregistré');

    // Autorisée volontairement : ça repart, en « live ».
    process.env.SASPAY_AUTORISER_PRODUCTION = '1';
    assert.deepEqual(await appel('paiement-etat'), { ok: true, configure: true, mode: 'live' });
    const c = await appel('paiement-creer', { plan: 'creator', ...CLIENT });
    assert.equal(c.ok, true);
    assert.equal(etat.paiements[0].mode, 'live');

    // Une valeur autre que « 1 » n'autorise rien.
    process.env.SASPAY_AUTORISER_PRODUCTION = 'true';
    assert.equal((await appel('paiement-etat')).mode, 'live_verrouille');
  } finally { restaurer(); }
});
