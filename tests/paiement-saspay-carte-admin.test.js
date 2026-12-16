// Carte « Paiement SasPay » du Tableau de bord (js/admin-paiement.js) : banc
// d'essai réservé au fondateur. Le serveur est simulé.
const test = require('node:test');
const assert = require('node:assert/strict');
const { demarrerServeur } = require('./helpers/serveur');
const { lancerNavigateur } = require('./helpers/navigateur');
const { poserMocksReseau } = require('./helpers/mocks');

async function ouvrir(navigateur, baseUrl, data) {
  const page = await navigateur.newPage({ viewport: { width: 414, height: 900 } });
  const erreursJs = [];
  page.on('pageerror', e => erreursJs.push(e.message));
  await poserMocksReseau(page, { data });
  await page.goto(baseUrl + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const zone = document.createElement('div');
    zone.id = 'zoneTestPaiement';
    zone.innerHTML = carteSaspayHTML();
    document.body.appendChild(zone);
  });
  return { page, erreursJs };
}
const remplir = (page) => page.evaluate(() => {
  document.getElementById('paiementPrenom').value = 'Awa';
  document.getElementById('paiementNom').value = 'Sossou';
  document.getElementById('paiementEmail').value = 'awa@example.com';
  document.getElementById('paiementTel').value = '+22997505050';
});

test('mode test affiché, paiement lancé, suivi jusqu\'au code d\'accès ; le prix n\'est jamais envoyé', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const envoyes = [];
    let nbStatuts = 0;
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (body) => {
      if (body.resource !== 'admin-stats') return undefined;
      envoyes.push(body);
      if (body.action === 'paiement-etat') return { ok: true, configure: true, mode: 'test' };
      if (body.action === 'paiement-creer') return { ok: true, id: '11111111-2222-3333-4444-555555555555', statut: 'pending', lien: null, montant: 10000, devise: 'XOF' };
      if (body.action === 'paiement-statut') { nbStatuts++; return nbStatuts < 2 ? { ok: true, statut: 'en_attente', code: null } : { ok: true, statut: 'reussi', code: 'AWAK7M2', expireLe: '2027-01-30' }; }
      return undefined;
    });
    await page.evaluate(() => chargerEtatPaiement());
    await page.waitForFunction(() => /mode test/.test(document.getElementById('carteSaspay').textContent));

    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('paiementQte')).display), 'none', 'le choix du nombre de jetons est caché tant qu\'on n\'a pas choisi « Jetons »');
    await page.click('[data-paiement-plan="jeton"]');
    assert.notEqual(await page.evaluate(() => getComputedStyle(document.getElementById('paiementQte')).display), 'none');
    await page.click('[data-paiement-qte="3"]');
    await page.click('[data-paiement-plan="pro"]');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('paiementQte')).display), 'none', 'et se recache pour un abonnement');
    await page.click('[data-paiement-plan="pro"]');
    await remplir(page);
    await page.click('#paiementBtn');
    await page.waitForFunction(() => /10000 XOF/.test(document.getElementById('paiementResultat').textContent), null, { timeout: 5000 });
    assert.match(await page.evaluate(() => document.getElementById('paiementResultat').textContent), /Demande envoyée sur le téléphone/);
    await page.waitForFunction(() => /Paiement réussi/.test(document.getElementById('paiementResultat').textContent), null, { timeout: 15000 });
    const final = await page.evaluate(() => document.getElementById('paiementResultat').textContent);
    assert.match(final, /AWAK7M2/);
    assert.match(final, /2027-01-30/);
    assert.ok(!/—/.test(await page.evaluate(() => document.getElementById('carteSaspay').textContent)), 'jamais de tiret cadratin');

    const creation = envoyes.find(b => b.action === 'paiement-creer');
    assert.equal(creation.plan, 'pro');
    assert.equal(creation.pays, 'BJ');
    assert.ok(!('montant' in creation) && !('prix' in creation) && !('amount' in creation), 'aucun prix envoyé par le navigateur');
    assert.equal(await page.evaluate(() => document.getElementById('paiementBtn').disabled), false, 'le bouton se libère à la fin');
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('clé non configurée, refus de SasPay, paiement échoué : message clair, aucun code affiché, bouton libéré', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    let mode = 'non_configure';
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (body) => {
      if (body.resource !== 'admin-stats') return undefined;
      if (body.action === 'paiement-etat') return { ok: true, configure: false, mode: null };
      if (body.action === 'paiement-creer') {
        if (mode === 'non_configure') return { ok: false, erreur: 'saspay_non_configure' };
        if (mode === 'refus') return { ok: false, erreur: 'saspay_refuse', detail: 'Réseau non disponible pour ce pays.' };
        return { ok: true, id: '11111111-2222-3333-4444-555555555555', statut: 'pending', lien: 'https://pay.example/abc', montant: 6000, devise: 'XOF' };
      }
      if (body.action === 'paiement-statut') return mode === 'lien' ? { ok: true, statut: 'en_attente', code: null } : { ok: true, statut: 'echoue', code: null };
      return undefined;
    });
    await page.evaluate(() => chargerEtatPaiement());
    await page.waitForFunction(() => /non configuré/.test(document.getElementById('carteSaspay').textContent));
    assert.match(await page.evaluate(() => document.getElementById('carteSaspay').textContent), /SASPAY_SECRET_KEY/, 'on dit où mettre la clé');

    await remplir(page);
    await page.click('#paiementBtn');
    await page.waitForFunction(() => /SASPAY_SECRET_KEY/.test(document.getElementById('paiementResultat').textContent));
    assert.equal(await page.evaluate(() => document.getElementById('paiementBtn').disabled), false);

    mode = 'refus';
    await page.click('#paiementBtn');
    await page.waitForFunction(() => /Réseau non disponible pour ce pays/.test(document.getElementById('paiementResultat').textContent));

    mode = 'lien';
    await page.click('#paiementBtn');
    await page.waitForFunction(() => /page de paiement/.test(document.getElementById('paiementResultat').innerHTML), null, { timeout: 5000 });
    assert.match(await page.evaluate(() => document.querySelector('#paiementResultat a').href), /^https:\/\/pay\.example\/abc/, 'un lien de paiement est proposé quand SasPay en donne un');
    mode = 'echec'; // la vérification suivante (4 s plus tard) apprend l'échec
    await page.waitForFunction(() => /échoué ou a été refusé/.test(document.getElementById('paiementResultat').textContent), null, { timeout: 15000 });
    assert.ok(!/Code d'accès/.test(await page.evaluate(() => document.getElementById('paiementResultat').textContent)));
    assert.equal(await page.evaluate(() => document.getElementById('paiementBtn').disabled), false);
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('paiement coupé par l\'interrupteur : badge « coupé », consigne claire, sans tiret cadratin', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (body) => {
      if (body.resource !== 'admin-stats') return undefined;
      if (body.action === 'paiement-etat') return { ok: true, configure: true, mode: 'live', desactive: true };
      if (body.action === 'paiement-creer') return { ok: false, erreur: 'paiement_desactive' };
      return undefined;
    });
    await page.evaluate(() => chargerEtatPaiement());
    await page.waitForFunction(() => /coupé/.test(document.getElementById('carteSaspay').textContent));
    const texte = await page.evaluate(() => document.getElementById('carteSaspay').textContent);
    assert.match(texte, /SASPAY_DESACTIVER/, 'on dit quelle variable rouvre le paiement');
    assert.ok(!/—/.test(texte));
    await remplir(page);
    await page.click('#paiementBtn');
    await page.waitForFunction(() => /est coupé/.test(document.getElementById('paiementResultat').textContent));
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('« Voir les pays, réseaux et frais » : trois lectures qui s\'affichent chacune, texte échappé, une panne dite avec son code HTTP, bouton libéré', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    let tour = 0;
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (body) => {
      if (body.resource !== 'admin-stats' || body.action !== 'paiement-reseaux') return undefined;
      if (body.partie === 'pays') return { ok: true, section: { titre: 'Pays et réseaux', texte: '{"networks":[{"code":"mtn_bj","note":"<img src=x onerror=window.__xss=1>"}]}' } };
      if (body.partie === 'tarifs') return tour === 0 ? { ok: false, erreur: 'saspay_refuse', detail: 'Compte suspendu.' } : { ok: true, section: { titre: 'Tarifs', texte: '{"frais":"1.5%"}' } };
      return { ok: true, section: { titre: 'Champs du paiement', texte: '{"required":["amount"]}', tronque: true } };
    });
    await page.click('#paiementReseauxBtn');
    await page.waitForFunction(() => /mtn_bj/.test(document.getElementById('paiementResultat').textContent) && /Compte suspendu/.test(document.getElementById('paiementResultat').textContent) && /required/.test(document.getElementById('paiementResultat').textContent));
    assert.equal(await page.evaluate(() => window.__xss), undefined, 'le texte renvoyé par SasPay est échappé, jamais interprété');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#paiementResultat img').length), 0);
    assert.match(await page.evaluate(() => document.getElementById('paiementResultat').textContent), /\[tronqué\]/, 'une réponse tronquée le dit');
    assert.equal(await page.evaluate(() => document.getElementById('paiementReseauxBtn').disabled), false);
    assert.ok(await page.evaluate(() => /mtn_bj/.test(_paiementDernierTexte)), 'le texte à copier contient les lectures réussies');
    assert.ok(!/—/.test(await page.evaluate(() => document.getElementById('carteSaspay').textContent)));

    // Panne du serveur : le code HTTP est dit, pas un « indisponible » muet.
    tour = 1;
    await page.route('**/api/data', async (route) => {
      const b = JSON.parse(route.request().postData() || '{}');
      if (b.action === 'paiement-reseaux' && b.partie === 'doc') return route.fulfill({ status: 504, contentType: 'text/html', body: '<html>timeout</html>' });
      return route.fallback();
    });
    await page.click('#paiementReseauxBtn');
    await page.waitForFunction(() => /HTTP 504/.test(document.getElementById('paiementResultat').textContent));
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});
