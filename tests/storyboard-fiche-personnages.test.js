// Fiche des personnages d'un storyboard (js/storyboard.js, genererFichePersonnages) :
// UN appel avant les lots, avec recherche internet pour les personnes réelles
// nommées, puis la fiche est donnée à CHAQUE lot (cohérence d'un plan à l'autre).
// Jamais bloquante. Côté serveur, un mode léger hors quota mensuel (api/generate.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { demarrerServeur } = require('./helpers/serveur');
const { lancerNavigateur } = require('./helpers/navigateur');
const { poserMocksReseau } = require('./helpers/mocks');

const FICHE = { personnages: [
  { nom: 'Patrice Lumumba', reel: true, apparence: 'A Black Congolese man in his mid-30s with deep dark brown skin, round glasses and a thin moustache, wearing a 1960 suit.' },
  { nom: 'le journaliste', reel: false, apparence: 'A Black African man in his 40s with short coiled hair and a beige safari jacket.' }
] };

async function preparer(navigateur, baseUrl, comportementFiche) {
  const page = await navigateur.newPage();
  const erreursJs = [];
  page.on('pageerror', e => erreursJs.push(e.message));
  await poserMocksReseau(page);
  const appels = [];
  await page.unroute('**/api/generate');
  await page.route('**/api/generate', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    appels.push(body);
    const texte = JSON.stringify(body.messages || '');
    if (body.mode === 'storyboardFiche') return comportementFiche(route);
    if (texte.includes('MINIATURE')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ text: JSON.stringify({ miniature: 'cover 9:16' }) }] }) });
    }
    const nb = (texte.match(/\\n\d+\.\s/g) || []).length || 1;
    const visuels = Array.from({ length: nb }, (_, i) => 'visuel ' + i + ' 9:16');
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ text: JSON.stringify({ visuels }) }] }) });
  });
  await page.goto(baseUrl + '/index.html', { waitUntil: 'domcontentloaded' });
  return { page, appels, erreursJs };
}

const PLANS = Array.from({ length: 20 }, (_, i) => ({ text: i === 0 ? 'Patrice Lumumba prend la parole.' : 'Phrase ' + (i + 1) + ' du récit.', duree: '3 sec' }));
const lancerVisuels = (page) => page.evaluate(async (plans) => {
  const lots = [];
  await genererVisuelsParLots(plans.map(p => ({ ...p })), 'TikTok', (lot) => lots.push(lot.length));
  return lots;
}, PLANS);

test('fiche : un seul appel (recherche internet activée), donnée à CHAQUE lot, hors quota de génération', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, appels, erreursJs } = await preparer(navigateur, baseUrl, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ text: JSON.stringify(FICHE) }] }) }));
    const lots = await lancerVisuels(page);
    assert.deepEqual(lots, [15, 5], 'deux lots, comme avant');

    const fiches = appels.filter(a => a.mode === 'storyboardFiche');
    assert.equal(fiches.length, 1, 'UN seul appel de fiche pour tout le storyboard');
    assert.equal(fiches[0].web_search, true, 'la recherche internet est demandée');
    assert.ok(fiches[0].web_search_max_uses <= 2, 'au plus deux recherches');
    assert.match(JSON.stringify(fiches[0].messages), /Patrice Lumumba prend la parole/, 'la fiche lit le texte du storyboard');

    const lotsAppels = appels.filter(a => a.mode !== 'storyboardFiche' && !JSON.stringify(a.messages).includes('MINIATURE'));
    assert.equal(lotsAppels.length, 2);
    for (const a of lotsAppels) {
      const t = JSON.stringify(a.messages);
      assert.match(t, /FICHE DES PERSONNAGES/);
      assert.match(t, /Patrice Lumumba \(real person\)/, 'une personne réelle est marquée comme telle');
      assert.match(t, /round glasses and a thin moustache/, 'chaque lot reçoit la MÊME description');
      assert.match(t, /le journaliste/);
    }
    assert.ok(!lotsAppels.some(a => a.mode === 'storyboardFiche'));

    // Un second storyboard du MÊME texte (Régénérer) ne repaie pas la recherche.
    await lancerVisuels(page);
    assert.equal(appels.filter(a => a.mode === 'storyboardFiche').length, 1, 'fiche mise en cache pour le même texte');
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('fiche : en panne ou illisible, le storyboard se génère exactement comme avant (jamais bloquant)', async () => {
  for (const comportement of [
    (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { message: 'panne' } }) }),
    (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ text: 'pas du JSON du tout' }] }) }),
    (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ text: JSON.stringify({ personnages: [] }) }] }) })
  ]) {
    const { baseUrl, arreter } = await demarrerServeur();
    const navigateur = await lancerNavigateur();
    try {
      const { page, appels, erreursJs } = await preparer(navigateur, baseUrl, comportement);
      const lots = await lancerVisuels(page);
      assert.deepEqual(lots, [15, 5], 'les deux lots arrivent quand même');
      const lotsAppels = appels.filter(a => a.mode !== 'storyboardFiche' && !JSON.stringify(a.messages).includes('MINIATURE'));
      assert.equal(lotsAppels.length, 2);
      assert.ok(lotsAppels.every(a => !JSON.stringify(a.messages).includes('FICHE DES PERSONNAGES')), 'pas de fiche inventée');
      if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
    } finally { await navigateur.close(); await arreter(); }
  }
});

// ───── côté serveur ─────
function creerRes() {
  const res = { statutRecu: null, corpsRecu: null };
  res.status = (s) => { res.statutRecu = s; return res; };
  res.json = (b) => { res.corpsRecu = b; return res; };
  return res;
}

test('serveur : le mode storyboardFiche ne consomme AUCUNE génération du mois, borne les jetons et autorise la recherche web', async () => {
  const avant = { ...process.env };
  Object.assign(process.env, { SUPABASE_URL: 'https://exemple.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'cle-test', ANTHROPIC_API_KEY: 'cle-anthropic-test' });
  const refsDebitees = [];
  let corpsAnthropic = null;
  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('/rest/v1/abonnes')) return { ok: true, json: async () => [{ actif: true, plan: 'creator', jetons_audit: 0 }] };
    if (u.includes('/rest/v1/rpc/consommer_usage')) { refsDebitees.push(JSON.parse(opts.body).p_ref); return { ok: true, json: async () => true }; }
    if (u.includes('api.anthropic.com')) { corpsAnthropic = JSON.parse(opts.body); return { ok: true, status: 200, json: async () => ({ content: [{ text: '{"personnages":[]}' }], usage: { input_tokens: 5, output_tokens: 5 } }) }; }
    return { ok: true, json: async () => ({}) };
  };
  try {
    const { default: handler } = await import('../api/generate.js?t=' + Date.now());
    const res = creerRes();
    await handler({ method: 'POST', headers: {}, body: { mode: 'storyboardFiche', max_tokens: 16000, model: 'claude-sonnet-4-6', web_search: true, web_search_max_uses: 9, messages: [{ role: 'user', content: 'x' }], code_acces: 'CODE-CREATOR' } }, res);
    assert.equal(res.statutRecu, 200);
    assert.ok(refsDebitees.length >= 1, 'le filet journalier est bien posé');
    assert.ok(refsDebitees.every(r => !/creation/.test(r)), 'aucun slot de génération du mois débité : ' + refsDebitees.join(','));
    assert.ok(corpsAnthropic.max_tokens <= 1500, 'jetons plafonnés pour ce mode : ' + corpsAnthropic.max_tokens);
    assert.ok(Array.isArray(corpsAnthropic.tools) && corpsAnthropic.tools[0].name === 'web_search', 'la recherche web reste autorisée');
    assert.ok(corpsAnthropic.tools[0].max_uses <= 3);
    assert.ok(!/sonnet/.test(corpsAnthropic.model), 'jamais un modèle plus cher que celui par défaut');
  } finally { process.env = avant; }
});
