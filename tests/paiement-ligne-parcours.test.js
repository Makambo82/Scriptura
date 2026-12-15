// Parcours « Payer en ligne » côté créateur (js/paiement-ligne.js). Le serveur
// est simulé. Ce qu'on verrouille : repli WhatsApp quand le paiement en ligne
// est indisponible, prix affichés, aucune donnée de prix envoyée, numéro
// normalisé, messages honnêtes, et surtout la REPRISE : un client qui ferme
// l'app après avoir payé retrouve son code.
const test = require('node:test');
const assert = require('node:assert/strict');
const { demarrerServeur } = require('./helpers/serveur');
const { lancerNavigateur } = require('./helpers/navigateur');
const { poserMocksReseau } = require('./helpers/mocks');

async function ouvrir(navigateur, baseUrl, data, { avant } = {}) {
  const page = await navigateur.newPage({ viewport: { width: 414, height: 900 } });
  const erreursJs = [];
  page.on('pageerror', e => erreursJs.push(e.message));
  await poserMocksReseau(page, { data });
  await page.addInitScript(() => {
    window.__ouvertures = [];
    window.open = (u) => { window.__ouvertures.push(String(u)); return null; };
  });
  if (avant) await page.addInitScript(avant);
  await page.goto(baseUrl + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(400);
  return { page, erreursJs };
}
const texteModal = (page) => page.evaluate(() => document.getElementById('paiementOverlay').textContent);
const overlayOuvert = (page) => page.evaluate(() => document.getElementById('paiementOverlay').classList.contains('active'));

test('paiement en ligne indisponible : « Choisir Creator » ouvre WhatsApp comme avant, sans fenêtre de paiement', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (b) => b.resource === 'paiement' ? { ok: true, disponible: false, reseaux: [] } : undefined);
    await page.waitForFunction(() => _plOptions && _plOptions.disponible === false);
    await page.evaluate(() => choisirPlan('creator'));
    assert.equal(await overlayOuvert(page), false);
    const ouv = await page.evaluate(() => window.__ouvertures);
    assert.equal(ouv.length, 1);
    assert.match(ouv[0], /^https:\/\/wa\.me\/22995056424\?text=.*Creator/);
    await page.evaluate(() => acheterPack(0));
    assert.equal((await page.evaluate(() => window.__ouvertures)).length, 2, 'les packs aussi retombent sur WhatsApp');
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('parcours complet : formulaire, prix, demande envoyée sans prix du navigateur, attente, code affiché, activation', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const envoyes = [];
    let statuts = 0;
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (b) => {
      if (b.resource !== 'paiement') return undefined;
      envoyes.push(b);
      if (b.action === 'options') return { ok: true, disponible: true, reseaux: [{ code: 'mtn_bj', libelle: 'MTN Mobile Money' }] };
      if (b.action === 'creer') return { ok: true, id: '11111111-2222-3333-4444-555555555555', statut: 'pending', lien: null, montant: 10000, devise: 'XOF' };
      if (b.action === 'statut') { statuts++; return statuts < 2 ? { ok: true, statut: 'en_attente', code: null } : { ok: true, statut: 'reussi', code: 'AWAK7M2', plan: 'pro', expireLe: '2027-01-30', jetons: null, montant: 10000 }; }
      return undefined;
    });
    await page.waitForFunction(() => _plOptions && _plOptions.disponible);
    await page.evaluate(() => { window.verifyCode = () => { window.__verifie = document.getElementById('codeInput').value; }; });

    await page.evaluate(() => choisirPlan('pro'));
    await page.waitForSelector('#plPayerBtn');
    assert.equal(await page.evaluate(() => document.getElementById('plPayerBtn').textContent), 'Payer 10.000 FCFA');
    assert.match(await texteModal(page), /MTN Mobile Money/);
    assert.ok(!/—/.test(await texteModal(page)), 'jamais de tiret cadratin');

    await page.fill('#plPrenom', 'Awa');
    await page.fill('#plNom', 'Sossou');
    await page.fill('#plEmail', 'awa@example.com');
    await page.fill('#plTel', '97 50 50 50');
    await page.click('#plPayerBtn');
    await page.waitForFunction(() => /vient d'être envoyée/.test(document.getElementById('paiementCorps').textContent));

    const creation = envoyes.find(b => b.action === 'creer');
    assert.equal(creation.plan, 'pro');
    assert.equal(creation.telephone, '+22997505050', 'sans indicatif, le Bénin est supposé');
    assert.equal(creation.reseau, 'mtn_bj');
    assert.ok(!('montant' in creation) && !('prix' in creation) && !('amount' in creation), 'aucun prix envoyé par le navigateur');
    assert.ok(await page.evaluate(() => localStorage.getItem('scriptura_paiement_en_cours')), 'paiement en cours mémorisé');

    await page.waitForFunction(() => /Ton accès est ouvert/.test(document.getElementById('paiementTitre').textContent), null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => document.getElementById('plCode').textContent), 'AWAK7M2');
    assert.match(await texteModal(page), /Valable jusqu'au 30 janvier 2027\./, 'date en français, pas en format technique');
    assert.equal(await page.evaluate(() => localStorage.getItem('scriptura_paiement_en_cours')), null, 'plus rien en attente une fois le code reçu');
    assert.ok(!/—/.test(await texteModal(page)));

    await page.click('text=Activer mon accès');
    assert.equal(await page.evaluate(() => window.__verifie), 'AWAK7M2', 'le code passe par la connexion habituelle');
    assert.equal(await overlayOuvert(page), false);
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('prix affichés : Creator 6.000, jetons au tarif visiteur, tarif Creator si on les ajoute à son code ; un Pro n\'a pas d\'option jetons', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, (b) => b.resource === 'paiement' && b.action === 'options'
      ? { ok: true, disponible: true, reseaux: [{ code: 'mtn_bj', libelle: 'MTN' }, { code: 'moov_bj', libelle: 'Moov Money' }] } : undefined);
    await page.waitForFunction(() => _plOptions && _plOptions.disponible);
    const prix = () => page.evaluate(() => document.getElementById('plPayerBtn').textContent);

    await page.evaluate(() => ouvrirPaiementEnLigne({ type: 'pack', qte: 2 }));
    await page.waitForSelector('#plPayerBtn');
    assert.equal(await prix(), 'Payer 6.000 FCFA', '2 jetons pour un visiteur');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#plReseau option').length), 2, 'plusieurs réseaux : une liste');
    assert.equal(await page.evaluate(() => !!document.getElementById('plReutiliser')), false, 'pas connu : pas de renouvellement proposé');

    // Abonné Creator connu sur l'appareil : ajout à son code, tarif Creator.
    await page.evaluate(() => { localStorage.setItem('scriptura_code', 'KOFIA1B2'); localStorage.setItem('scriptura_unlocked', 'true'); localStorage.setItem('scriptura_plan', 'creator'); });
    await page.evaluate(() => ouvrirPaiementEnLigne({ type: 'pack', qte: 2 }));
    await page.waitForSelector('#plReutiliser');
    assert.equal(await prix(), 'Payer 4.000 FCFA', '2 jetons ajoutés à un code Creator');
    await page.uncheck('#plReutiliser');
    assert.equal(await prix(), 'Payer 6.000 FCFA', 'nouveau code : tarif visiteur');
    assert.equal(await page.evaluate(() => document.getElementById('plChampsNouveau').style.display), '', 'le prénom redevient demandé');

    await page.evaluate(() => ouvrirPaiementEnLigne({ type: 'abonnement', plan: 'pro' }));
    await page.waitForSelector('#plReutiliser');
    assert.match(await page.evaluate(() => document.getElementById('paiementCorps').textContent), /Renouveler mon abonnement actuel/);
    assert.equal(await prix(), 'Payer 10.000 FCFA');

    // Un Pro n'achète pas de pack : l'option de réutiliser son code n'est pas proposée.
    await page.evaluate(() => { localStorage.setItem('scriptura_plan', 'pro'); });
    await page.evaluate(() => ouvrirPaiementEnLigne({ type: 'pack', qte: 1 }));
    await page.waitForSelector('#plPayerBtn');
    assert.equal(await page.evaluate(() => !!document.getElementById('plReutiliser')), false);
  } finally { await navigateur.close(); await arreter(); }
});

test('erreurs : message honnête, ce qui était saisi est conservé, jamais de faux succès', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    let reponseCreer = { ok: false, erreur: 'telephone_invalide' };
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (b) => {
      if (b.resource !== 'paiement') return undefined;
      if (b.action === 'options') return { ok: true, disponible: true, reseaux: [{ code: 'mtn_bj', libelle: 'MTN' }] };
      if (b.action === 'creer') return reponseCreer;
      return undefined;
    });
    await page.waitForFunction(() => _plOptions && _plOptions.disponible);
    await page.evaluate(() => choisirPlan('creator'));
    await page.waitForSelector('#plPayerBtn');
    await page.fill('#plPrenom', 'Awa'); await page.fill('#plNom', 'Sossou'); await page.fill('#plEmail', 'awa@example.com'); await page.fill('#plTel', '12');
    for (const [reponse, motif] of [
      [{ ok: false, erreur: 'telephone_invalide' }, /ce numéro n'a pas l'air valide/i],
      [{ ok: false, erreur: 'saspay_refuse', detail: 'Solde insuffisant.' }, /Solde insuffisant\./],
      [{ ok: false, erreur: 'trop_de_tentatives' }, /Trop de tentatives/],
      [{ ok: false, erreur: 'paiement_indisponible' }, /WhatsApp/]
    ]) {
      reponseCreer = reponse;
      await page.click('#plPayerBtn');
      await page.waitForFunction((m) => new RegExp(m.source, m.flags).test(document.getElementById('paiementCorps').textContent), { source: motif.source, flags: motif.flags });
      assert.equal(await page.evaluate(() => document.getElementById('plPrenom').value), 'Awa', 'le prénom saisi est conservé');
      assert.equal(await page.evaluate(() => document.getElementById('plEmail').value), 'awa@example.com');
      assert.equal(await page.evaluate(() => localStorage.getItem('scriptura_paiement_en_cours')), null, 'rien de mémorisé tant que le paiement n\'a pas démarré');
      assert.ok(!/—/.test(await texteModal(page)));
    }
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('REPRISE : le client qui a fermé l\'app après avoir payé retrouve son code à la réouverture ; un vieux paiement ou un échec sont oubliés', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const avant = (memo) => `try { localStorage.setItem('scriptura_paiement_en_cours', ${JSON.stringify(JSON.stringify(memo))}); } catch (e) {}`;
    const serveur = (statut) => (b) => {
      if (b.resource !== 'paiement') return undefined;
      if (b.action === 'options') return { ok: true, disponible: true, reseaux: [{ code: 'mtn_bj', libelle: 'MTN' }] };
      if (b.action === 'statut') return statut;
      return undefined;
    };

    // 1. Payé pendant que l'app était fermée : le code s'affiche tout seul.
    let ctx = await ouvrir(navigateur, baseUrl, serveur({ ok: true, statut: 'reussi', code: 'AWAK7M2', plan: 'creator', expireLe: '2027-01-30', jetons: null }),
      { avant: new Function('', avant({ id: '11111111-2222-3333-4444-555555555555', libelle: 'Plan Creator', ts: Date.now() - 60000 })) });
    await ctx.page.waitForFunction(() => document.getElementById('paiementOverlay').classList.contains('active'), null, { timeout: 8000 });
    assert.equal(await ctx.page.evaluate(() => document.getElementById('plCode').textContent), 'AWAK7M2');
    assert.match(await texteModal(ctx.page), /Ton accès est ouvert/);
    assert.equal(await ctx.page.evaluate(() => localStorage.getItem('scriptura_paiement_en_cours')), null);

    // 2. Encore en attente : rien ne s'ouvre, la mémoire est gardée.
    ctx = await ouvrir(navigateur, baseUrl, serveur({ ok: true, statut: 'en_attente', code: null }),
      { avant: new Function('', avant({ id: '11111111-2222-3333-4444-555555555555', libelle: 'Plan Creator', ts: Date.now() - 60000 })) });
    await ctx.page.waitForTimeout(3500);
    assert.equal(await overlayOuvert(ctx.page), false);
    assert.ok(await ctx.page.evaluate(() => localStorage.getItem('scriptura_paiement_en_cours')), 'toujours mémorisé : on revérifiera');

    // 3. Échec : oublié sans bruit.
    ctx = await ouvrir(navigateur, baseUrl, serveur({ ok: true, statut: 'echoue', code: null }),
      { avant: new Function('', avant({ id: '11111111-2222-3333-4444-555555555555', libelle: 'Plan Creator', ts: Date.now() - 60000 })) });
    await ctx.page.waitForFunction(() => localStorage.getItem('scriptura_paiement_en_cours') === null, null, { timeout: 8000 });
    assert.equal(await overlayOuvert(ctx.page), false);

    // 4. Vieux de plus de 48 h : oublié sans même interroger le serveur.
    let interroge = false;
    ctx = await ouvrir(navigateur, baseUrl, (b) => { if (b.resource === 'paiement' && b.action === 'statut') interroge = true; return serveur({ ok: true, statut: 'reussi', code: 'X' })(b); },
      { avant: new Function('', avant({ id: '11111111-2222-3333-4444-555555555555', libelle: 'Plan Creator', ts: Date.now() - 49 * 3600 * 1000 })) });
    await ctx.page.waitForFunction(() => localStorage.getItem('scriptura_paiement_en_cours') === null, null, { timeout: 8000 });
    assert.equal(interroge, false);
    assert.equal(await overlayOuvert(ctx.page), false);
  } finally { await navigateur.close(); await arreter(); }
});
