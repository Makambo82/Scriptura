// Signal quotidien qui garde le projet Supabase (plan gratuit) éveillé :
// /api/data?resource=ping, appelé par le cron de vercel.json. Clé publique
// seulement, une lecture, aucune écriture, jamais la clé service_role.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function appeler(handler, req) {
  return new Promise(resolve => {
    const entetes = {};
    const res = {
      setHeader: (k, v) => { entetes[k.toLowerCase()] = v; },
      status(code) { this.code = code; return this; },
      json(corps) { resolve({ code: this.code, corps, entetes }); }
    };
    handler(req, res);
  });
}

async function avecEnv(env, fetchSimule, fn) {
  const sauve = {}; const clefs = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  clefs.forEach(k => { sauve[k] = process.env[k]; delete process.env[k]; });
  Object.assign(process.env, env);
  const fetchOrigine = global.fetch;
  const appels = [];
  global.fetch = async (url, opts) => { appels.push({ url, opts }); return fetchSimule(url, opts); };
  try { return await fn(appels); }
  finally {
    global.fetch = fetchOrigine;
    clefs.forEach(k => { if (sauve[k] === undefined) delete process.env[k]; else process.env[k] = sauve[k]; });
  }
}

const ENV = { SUPABASE_URL: 'https://projet.supabase.co/', SUPABASE_ANON_KEY: 'cle-publique-test', SUPABASE_SERVICE_ROLE_KEY: 'cle-secrete-ne-jamais-utiliser' };

test('ping : une seule lecture avec la clé publique, jamais la clé secrète, aucune écriture', async () => {
  const { default: handler } = await import('../api/data.js');
  await avecEnv(ENV, async () => ({ status: 401, ok: false, json: async () => ({}) }), async (appels) => {
    const r = await appeler(handler, { method: 'GET', query: { resource: 'ping' } });
    assert.equal(r.code, 200);
    assert.deepEqual(r.corps, { ok: true, base: 401 }, '401 (tables fermées au rôle anon) = la base a bien répondu');
    assert.equal(r.entetes['cache-control'], 'no-store');
    assert.equal(appels.length, 1, 'un seul appel');
    const a = appels[0];
    assert.equal(a.url, 'https://projet.supabase.co/rest/v1/generations?select=id&limit=1', 'slash final retiré, une ligne lue');
    assert.equal((a.opts.method || 'GET').toUpperCase(), 'GET', 'lecture seule');
    assert.equal(a.opts.body, undefined, 'rien d\'écrit');
    assert.equal(a.opts.headers.apikey, 'cle-publique-test');
    assert.ok(!JSON.stringify(a.opts.headers).includes('cle-secrete'), 'la clé service_role ne sort jamais');
  });
});

test('ping : 200 et 403 sont bons, un 5xx de Supabase ou une panne réseau ne le sont pas', async () => {
  const { default: handler } = await import('../api/data.js');
  for (const [statut, attendu] of [[200, true], [403, true], [500, false]]) {
    await avecEnv(ENV, async () => ({ status: statut }), async () => {
      const r = await appeler(handler, { method: 'GET', query: { resource: 'ping' } });
      assert.equal(r.code, 200);
      assert.deepEqual(r.corps, { ok: attendu, base: statut });
    });
  }
  await avecEnv(ENV, async () => { throw new Error('réseau'); }, async () => {
    const r = await appeler(handler, { method: 'GET', query: { resource: 'ping' } });
    assert.equal(r.code, 502);
    assert.deepEqual(r.corps, { ok: false, raison: 'base_injoignable' });
  });
});

test('ping : variable absente = configuration_absente sans appel réseau ; POST refusé', async () => {
  const { default: handler } = await import('../api/data.js');
  await avecEnv({ SUPABASE_URL: 'https://projet.supabase.co' }, async () => ({ status: 200 }), async (appels) => {
    const r = await appeler(handler, { method: 'GET', query: { resource: 'ping' } });
    assert.equal(r.code, 500);
    assert.deepEqual(r.corps, { ok: false, raison: 'configuration_absente' });
    assert.equal(appels.length, 0);
  });
  await avecEnv(ENV, async () => ({ status: 200 }), async (appels) => {
    const r = await appeler(handler, { method: 'POST', query: {}, body: { resource: 'ping' } });
    assert.equal(r.code, 405);
    assert.equal(appels.length, 0);
  });
});

test('vercel.json : le cron quotidien vise la route ping, et il y a toujours 12 fonctions au plus', () => {
  const racine = path.join(__dirname, '..');
  const conf = JSON.parse(fs.readFileSync(path.join(racine, 'vercel.json'), 'utf8'));
  const cron = (conf.crons || []).find(c => c.path === '/api/data?resource=ping');
  assert.ok(cron, 'cron ping déclaré');
  assert.match(cron.schedule, /^\d{1,2} \d{1,2} \* \* \*$/, 'une fois par jour (plafond Vercel Hobby)');
  assert.ok((conf.crons || []).some(c => c.path === '/api/cron-nettoyage-montages'), 'le cron existant est intact');
  const fonctions = fs.readdirSync(path.join(racine, 'api')).filter(f => f.endsWith('.js'));
  assert.ok(fonctions.length <= 12, 'plus de 12 fonctions : Vercel Hobby refuse le déploiement (' + fonctions.length + ')');
  assert.ok(!fonctions.includes('ping.js'), 'ping.js serait une 13e fonction');
});
