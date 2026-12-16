// La fonction « Tendances de ma niche » est retirée (la recherche TikTok de
// TikHub ne répond plus, 0 vidéo). Verrou : aucune trace côté créateur, aucun
// quota ni offre qui la promette, et les anciennes analyses déjà enregistrées
// ne plantent ni n'encombrent l'historique.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { demarrerServeur } = require('./helpers/serveur');
const { lancerNavigateur } = require('./helpers/navigateur');
const { poserMocksReseau } = require('./helpers/mocks');

const lire = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('plus aucun fichier, route ni promesse « Tendances » (offres, accueil, quotas)', () => {
  for (const f of ['js/tendances.js', 'api/tendances.js', 'debug-tendances.html']) assert.ok(!fs.existsSync(path.join(__dirname, '..', f)), f + ' doit être supprimé');
  const html = lire('index.html');
  assert.ok(!/ouvrirTendances|tendancesFlow|js\/tendances\.js|Tendances de ma niche/.test(html), 'rien dans index.html');
  assert.ok(!/Tendances/.test(lire('js/abonnement.js')), 'les offres ne promettent plus Tendances');
  assert.ok(!/tendances/.test(lire('api/_lib/acces.js').replace(/recherche de tendances/g, '')), 'plus de quota serveur');
  const vercel = JSON.parse(lire('vercel.json'));
  assert.ok(!JSON.stringify(vercel).includes('tendances'));
  const fonctions = fs.readdirSync(path.join(__dirname, '..', 'api')).filter(f => f.endsWith('.js'));
  assert.equal(fonctions.length, 11, 'une fonction Vercel de libérée (limite Hobby : 12) : ' + fonctions.join(', '));
});

test('l\'accueil et les offres se chargent sans erreur, sans bouton Tendances ; l\'ancienne adresse /tendances ne casse rien', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const page = await navigateur.newPage({ viewport: { width: 414, height: 900 } });
    const erreurs = [];
    page.on('pageerror', e => erreurs.push(e.message));
    await poserMocksReseau(page);
    await page.goto(baseUrl + '/tendances', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.goto(baseUrl + '/index.html', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.hero-mode-btn', { state: 'attached' });
    const textes = await page.evaluate(() => [...document.querySelectorAll('.hero-mode-btn')].map(b => b.textContent));
    assert.ok(textes.length >= 5);
    assert.ok(!textes.some(t => /Tendances/i.test(t)), 'plus de carte Tendances');
    assert.equal(await page.evaluate(() => typeof ouvrirTendances), 'undefined');
    assert.ok(!/Tendances/.test(await page.evaluate(() => document.body.innerText)), 'aucun texte visible ne parle de Tendances');
    assert.equal(erreurs.length, 0, erreurs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('historique : une ancienne analyse Tendances est masquée de la liste (jamais d\'écran cassé)', () => {
  const h = lire('js/historique.js');
  assert.equal((h.match(/g\.mode !== 'serie' && g\.mode !== 'tendances'/g) || []).length, 2);
  assert.ok(!/afficherTendancesResultat/.test(h));
});
