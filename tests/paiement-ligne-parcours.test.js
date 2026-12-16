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

const PAYS_TEST = [
  { code: 'BJ', nom: 'Bénin', devise: 'XOF', indicatif: '229', taux: 1, reseaux: [
    { code: 'celtiis_bj', nom: 'Celtiis Cash Bénin', otp: false, otpInstructions: '' },
    { code: 'mtn_bj', nom: 'MTN Bénin', otp: false, otpInstructions: '' },
    { code: 'moov_bj', nom: 'Moov Bénin', otp: false, otpInstructions: '' }] },
  { code: 'CI', nom: "Côte d'Ivoire", devise: 'XOF', indicatif: '225', taux: 1, reseaux: [
    { code: 'orange_ci', nom: 'Orange Money CI', otp: true, otpInstructions: 'Composez #144*82# puis option 2 pour générer le code de {amount} FCFA.' },
    { code: 'wave_ci', nom: 'Wave CI', otp: false, otpInstructions: '' }] },
  { code: 'GN', nom: 'Guinée', devise: 'GNF', indicatif: '224', taux: 15, reseaux: [
    { code: 'mtn_gn', nom: 'MTN Guinée', otp: false, otpInstructions: '' }] }
];
const OPTIONS = { ok: true, disponible: true, fraisMode: 'DEDUCTED', pays: PAYS_TEST };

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
// Choix d'un réseau comme le fait le créateur : il ouvre le menu déroulant maison
// (même format que les autres menus de l'app) puis touche une ligne.
async function choisirReseau(page, code) {
  await page.waitForSelector('#plReseaux .custom-select-trigger');
  const index = await page.evaluate((c) => [...document.getElementById('plReseau').options].findIndex(o => o.value === c), code);
  await page.click('#plReseaux .custom-select-trigger');
  await page.click('#plReseaux .custom-select-option:nth-child(' + (index + 1) + ')');
}
const nomsReseaux = (page) => page.evaluate(() => [...document.getElementById('plReseau').options].filter(o => o.value).map(o => o.textContent.trim()));
const texteModal = (page) => page.evaluate(() => document.getElementById('paiementOverlay').textContent);
const overlayOuvert = (page) => page.evaluate(() => document.getElementById('paiementOverlay').classList.contains('active'));

test('paiement en ligne indisponible : « Choisir Creator » ouvre WhatsApp comme avant, sans fenêtre de paiement', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (b) => b.resource === 'paiement' ? { ok: true, disponible: false, pays: [] } : undefined);
    await page.waitForFunction(() => _plOptions && _plOptions.disponible === false);
    await page.evaluate(() => choisirPlan('creator'));
    assert.equal(await overlayOuvert(page), false);
    const ouv = await page.evaluate(() => window.__ouvertures);
    assert.equal(ouv.length, 1);
    assert.match(ouv[0], /^https:\/\/wa\.me\/2290196159994\?text=.*Creator/);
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
      if (b.action === 'options') return OPTIONS;
      if (b.action === 'creer') return { ok: true, id: '11111111-2222-3333-4444-555555555555', statut: 'pending', lien: null, montant: 10000, devise: 'XOF' };
      if (b.action === 'statut') { statuts++; return statuts < 2 ? { ok: true, statut: 'en_attente', code: null } : { ok: true, statut: 'reussi', code: 'AWAK7M2', plan: 'pro', expireLe: '2027-01-30', jetons: null, montant: 10000 }; }
      return undefined;
    });
    await page.waitForFunction(() => _plOptions && _plOptions.disponible);
    await page.evaluate(() => { window.verifyCode = () => { window.__verifie = document.getElementById('codeInput').value; }; });

    await page.evaluate(() => choisirPlan('pro'));
    await page.waitForSelector('#plPayerBtn');
    assert.equal(await page.evaluate(() => document.getElementById('plPayerBtn').textContent), 'Payer 10.000 FCFA');
    assert.equal(await page.evaluate(() => document.getElementById('plReseaux').style.display), 'none', 'pas de réseau tant qu\'aucun pays n\'est choisi');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#plPays option')].map(o => o.textContent)), ['Choisis ton pays', 'Bénin', "Côte d'Ivoire", 'Guinée']);
    assert.ok(!/—/.test(await texteModal(page)), 'jamais de tiret cadratin');
    assert.equal(await page.evaluate(() => !!document.getElementById('plNom')), false, 'plus de champ nom');

    await page.selectOption('#plPays', 'BJ');
    assert.deepEqual(await nomsReseaux(page), ['Celtiis Cash Bénin', 'MTN Bénin', 'Moov Bénin'], 'les réseaux du pays choisi');
    assert.equal(await page.evaluate(() => document.getElementById('plIndicatif').textContent), '+229');
    // Un logo d'opérateur devant chaque ligne du menu : [logo] MTN Bénin.
    assert.deepEqual(await page.evaluate(() => [...document.getElementById('plReseau').options].filter(o => o.value).map(o => o.dataset.logo)),
      ['assets/operateurs/celtiis.png', 'assets/operateurs/mtn.png', 'assets/operateurs/moov.png']);
    assert.equal(await page.evaluate(() => _plLogoReseau('nouveau_reseau_xx')), 'assets/operateurs/generique.png', 'réseau inconnu : pastille générique');
    await page.click('#plReseaux .custom-select-trigger');
    await page.waitForFunction(() => [...document.querySelectorAll('#plReseaux .custom-select-option img.cs-logo')].length === 3);
    await page.waitForFunction(() => [...document.querySelectorAll('#plReseaux .custom-select-option img.cs-logo')].every(i => i.complete && i.naturalWidth > 0));
    await page.click('#plReseaux .custom-select-option:nth-child(3)');
    assert.equal(await page.evaluate(() => document.getElementById('plReseau').value), 'mtn_bj', 'un tap sur la ligne choisit le réseau');
    assert.match(await page.evaluate(() => document.querySelector('#plReseaux .custom-select-trigger').textContent), /MTN Bénin/);
    assert.equal(await page.evaluate(() => document.querySelector('#plReseaux .custom-select-trigger .cs-logo').getAttribute('src')), 'assets/operateurs/mtn.png', 'le logo reste visible une fois choisi');
    await page.fill('#plPrenom', 'Awa');
    await page.fill('#plTel', '97 50 50 50');
    await page.click('#plPayerBtn');
    await page.waitForFunction(() => /vient d'être envoyée/.test(document.getElementById('paiementCorps').textContent));

    const creation = envoyes.find(b => b.action === 'creer');
    assert.equal(creation.plan, 'pro');
    assert.equal(creation.telephone, '97 50 50 50', 'le serveur ajoute l\'indicatif du pays choisi');
    assert.equal(creation.pays, 'BJ');
    assert.equal(creation.otp, '', 'pas d\'OTP sur MTN Bénin');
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
      ? OPTIONS : undefined);
    await page.waitForFunction(() => _plOptions && _plOptions.disponible);
    const prix = () => page.evaluate(() => document.getElementById('plPayerBtn').textContent);

    await page.evaluate(() => ouvrirPaiementEnLigne({ type: 'pack', qte: 2 }));
    await page.waitForSelector('#plPayerBtn');
    assert.equal(await prix(), 'Payer 6.000 FCFA', '2 jetons pour un visiteur');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#plPays option').length), 4, 'un menu de pays, les réseaux apparaissent après le choix');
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

test('multi-pays : réseaux du pays choisi, indicatif, OTP Orange avec le montant, prix en monnaie locale, dernier choix retenu', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const envoyes = [];
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (b) => {
      if (b.resource !== 'paiement') return undefined;
      if (b.action === 'options') return OPTIONS;
      if (b.action === 'creer') { envoyes.push(b); return { ok: false, erreur: 'saspay_refuse', detail: 'test' }; }
      return undefined;
    });
    await page.waitForFunction(() => _plOptions && _plOptions.disponible);
    await page.evaluate(() => choisirPlan('creator'));
    await page.waitForSelector('#plPayerBtn');
    const bouton = () => page.evaluate(() => document.getElementById('plPayerBtn').textContent);

    // Côte d'Ivoire : Orange exige un code généré avant, la consigne reprend le montant.
    await page.selectOption('#plPays', 'CI');
    assert.equal(await page.evaluate(() => document.getElementById('plIndicatif').textContent), '+225');
    assert.deepEqual(await nomsReseaux(page), ['Orange Money CI', 'Wave CI']);
    assert.equal(await page.evaluate(() => document.getElementById('plOtp').style.display), 'none', 'pas d\'OTP tant qu\'aucun réseau n\'est choisi');
    await choisirReseau(page, 'orange_ci');
    assert.equal(await page.evaluate(() => document.getElementById('plOtp').style.display), '');
    assert.match(await page.evaluate(() => document.getElementById('plOtpConsigne').textContent), /#144\*82# puis option 2 pour générer le code de 6000 FCFA\./);
    await choisirReseau(page, 'wave_ci');
    assert.equal(await page.evaluate(() => document.getElementById('plOtp').style.display), 'none', 'Wave n\'en demande pas');

    // Sans réseau ou sans pays : refus sur place, aucune demande envoyée.
    await page.selectOption('#plPays', '');
    await page.click('#plPayerBtn');
    await page.waitForFunction(() => /Choisis ton pays/.test(document.getElementById('paiementCorps').textContent));
    assert.equal(envoyes.length, 0);

    // Orange avec code : il part au serveur ; Wave : pas d'OTP.
    await page.selectOption('#plPays', 'CI');
    await choisirReseau(page, 'orange_ci');
    await page.fill('#plPrenom', 'Koffi'); await page.fill('#plTel', '07 07 07 07 07'); await page.fill('#plOtpCode', '482913');
    await page.click('#plPayerBtn');
    await page.waitForFunction(() => /Ton opérateur a refusé/.test(document.getElementById('paiementCorps').textContent));
    assert.deepEqual([envoyes[0].pays, envoyes[0].reseau, envoyes[0].otp, envoyes[0].telephone], ['CI', 'orange_ci', '482913', '07 07 07 07 07']);
    assert.equal(await page.evaluate(() => document.getElementById('plOtpCode').value), '482913', 'le code saisi est conservé après une erreur');

    // Monnaie locale : 6000 FCFA x 15 = 90000 GNF ; le dernier pays choisi est retenu.
    await page.selectOption('#plPays', 'GN');
    assert.equal(await bouton(), 'Payer 90.000 GNF');
    assert.equal(await page.evaluate(() => document.getElementById('plReseau').value ? 1 : 0), 1, 'un seul réseau : déjà choisi');
    await page.evaluate(() => choisirPlan('creator'));
    await page.waitForSelector('#plPayerBtn');
    assert.equal(await page.evaluate(() => document.getElementById('plPays').value), 'GN', 'dernier pays retenu');
    assert.equal(await bouton(), 'Payer 90.000 GNF');
    assert.ok(!/—/.test(await texteModal(page)));
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('erreurs : message honnête, ce qui était saisi est conservé, jamais de faux succès', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    let reponseCreer = { ok: false, erreur: 'telephone_invalide' };
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (b) => {
      if (b.resource !== 'paiement') return undefined;
      if (b.action === 'options') return OPTIONS;
      if (b.action === 'creer') return reponseCreer;
      return undefined;
    });
    await page.waitForFunction(() => _plOptions && _plOptions.disponible);
    await page.evaluate(() => choisirPlan('creator'));
    await page.waitForSelector('#plPayerBtn');
    await page.fill('#plPrenom', 'Awa'); await page.fill('#plEmail', 'awa@example.com'); await page.fill('#plTel', '12');
    await page.selectOption('#plPays', 'BJ'); await choisirReseau(page, 'mtn_bj');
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
      if (b.action === 'options') return OPTIONS;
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

test('chaque marque connue a son fichier de logo (image PNG valide), les variantes de code retombent sur la bonne marque', async () => {
  const fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'paiement-ligne.js'), 'utf8');
  const marques = JSON.parse(src.match(/_PL_MARQUES = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  assert.deepEqual(marques, ['mtn', 'orange', 'moov', 'wave', 'airtel', 'celtiis', 'djamo', 'expresso', 'free', 'wizall', 'togocel']);
  for (const m of [...marques, 'generique']) {
    const f = path.join(__dirname, '..', 'assets', 'operateurs', m + '.png');
    assert.ok(fs.existsSync(f), 'logo manquant : ' + m);
    const buf = fs.readFileSync(f);
    assert.equal(buf.slice(1, 4).toString(), 'PNG', m + ' n\'est pas un PNG');
    assert.ok(buf.length > 500 && buf.length < 200000, m + ' : taille inattendue ' + buf.length);
  }
  // Pas de vieux fichiers orphelins : un logo par marque, pas un de plus.
  const presents = fs.readdirSync(path.join(__dirname, '..', 'assets', 'operateurs')).sort();
  assert.deepEqual(presents, [...marques, 'generique'].map(m => m + '.png').sort());
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, () => undefined);
    const rep = await page.evaluate(() => ({
      mtn: _plLogoReseau('mtn_bj'), momo: _plLogoReseau('mtn_ci'), orange: _plLogoReseau('orange_ci'), wave: _plLogoReseau('wave_ci'),
      free: _plLogoReseau('freemoney_sn'), free2: _plLogoReseau('free_sn'), expresso: _plLogoReseau('expresso_sn'),
      wizall: _plLogoReseau('wizall_sn'), togo: _plLogoReseau('togocel_tg'), tmoney: _plLogoReseau('tmoney_tg'), inconnu: _plLogoReseau('coris_bj'), vide: _plLogoReseau('')
    }));
    assert.deepEqual(rep, {
      mtn: 'assets/operateurs/mtn.png', momo: 'assets/operateurs/mtn.png', orange: 'assets/operateurs/orange.png', wave: 'assets/operateurs/wave.png',
      free: 'assets/operateurs/free.png', free2: 'assets/operateurs/free.png', expresso: 'assets/operateurs/expresso.png',
      wizall: 'assets/operateurs/wizall.png', togo: 'assets/operateurs/togocel.png', tmoney: 'assets/operateurs/togocel.png', inconnu: 'assets/operateurs/generique.png', vide: 'assets/operateurs/generique.png'
    });
  } finally { await navigateur.close(); await arreter(); }
});
