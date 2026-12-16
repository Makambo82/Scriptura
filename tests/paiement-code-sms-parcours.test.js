// Côté créateur : réseau qui envoie un code par SMS (Wizall). Saisie du code,
// code refusé ou expiré, « Renvoyer un code », succès. Le serveur est simulé.
const test = require('node:test');
const assert = require('node:assert/strict');
const { demarrerServeur } = require('./helpers/serveur');
const { lancerNavigateur } = require('./helpers/navigateur');
const { poserMocksReseau } = require('./helpers/mocks');

const OPTIONS = { ok: true, disponible: true, fraisMode: 'DEDUCTED', pays: [
  { code: 'BJ', nom: 'Bénin', devise: 'XOF', indicatif: '229', taux: 1, reseaux: [{ code: 'mtn_bj', nom: 'MTN Bénin', otp: false, otpInstructions: '', otpSms: false }] },
  { code: 'SN', nom: 'Sénégal', devise: 'XOF', indicatif: '221', taux: 1, reseaux: [
    { code: 'wave_sn', nom: 'Wave Sénégal', otp: false, otpInstructions: '', otpSms: false },
    { code: 'wizall_sn', nom: 'Wizall Money Sénégal', otp: false, otpInstructions: '', otpSms: true }] }
] };

async function ouvrir(navigateur, baseUrl, data) {
  const page = await navigateur.newPage({ viewport: { width: 414, height: 900 } });
  const erreursJs = [];
  page.on('pageerror', e => erreursJs.push(e.message));
  await poserMocksReseau(page, { data });
  await page.addInitScript(() => { window.open = () => null; });
  await page.goto(baseUrl + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof _plOptions !== 'undefined' && _plOptions && _plOptions.disponible);
  return { page, erreursJs };
}
async function choisir(page, pays, reseau) {
  await page.evaluate(([p]) => { const s = document.getElementById('plPays'); s.value = p; s.dispatchEvent(new Event('change', { bubbles: true })); }, [pays]);
  await page.waitForSelector('#plReseau');
  await page.evaluate(([r]) => { const s = document.getElementById('plReseau'); s.value = r; s.dispatchEvent(new Event('change', { bubbles: true })); }, [reseau]);
}
const texte = (page) => page.evaluate(() => document.getElementById('paiementCorps').textContent);

test('Wizall : info avant de payer, champ du code SMS à l\'attente, code refusé puis bon code, accès ouvert', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const envoyes = [];
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (b) => {
      if (b.resource !== 'paiement') return undefined;
      envoyes.push(b);
      if (b.action === 'options') return OPTIONS;
      if (b.action === 'creer') return { ok: true, id: 'aaaaaaaa-2222-3333-4444-555555555555', statut: 'pending', lien: null, montant: 6000, devise: 'XOF', codeSms: b.reseau === 'wizall_sn' };
      if (b.action === 'statut') return { ok: true, statut: 'en_attente', code: null };
      if (b.action === 'confirmer-code') return b.otp === '123456'
        ? { ok: true, statut: 'reussi', code: 'AWAK7M2', plan: 'creator', expireLe: '2027-01-30', jetons: null, montant: 6000 }
        : { ok: false, erreur: 'otp_refuse' };
      return undefined;
    });
    await page.evaluate(() => choisirPlan('creator'));
    await page.waitForSelector('#plPayerBtn');
    const infoVisible = () => page.evaluate(() => document.getElementById('plSmsInfo').style.display !== 'none');
    await choisir(page, 'SN', 'wave_sn');
    assert.equal(await infoVisible(), false, 'Wave : pas de code SMS');
    await choisir(page, 'SN', 'wizall_sn');
    assert.equal(await infoVisible(), true, 'Wizall : le créateur est prévenu avant de payer');
    assert.match(await texte(page), /code par SMS/);
    await page.fill('#plPrenom', 'Awa'); await page.fill('#plTel', '77 123 45 67');
    await page.click('#plPayerBtn');
    await page.waitForSelector('#plCodeSms');
    assert.match(await texte(page), /Tu vas recevoir un code par SMS/);
    assert.ok(await page.evaluate(() => !!document.getElementById('plRenvoyerBtn')));

    // Code faux : message net, le champ reste, rien n'est perdu.
    await page.fill('#plCodeSms', '000 000');
    await page.click('#plCodeSmsBtn');
    await page.waitForFunction(() => /incorrect ou a expiré/.test(document.getElementById('plSmsMsg').textContent));
    assert.match(await page.evaluate(() => document.getElementById('plSmsMsg').textContent), /Renvoyer un code/);
    assert.equal(await page.evaluate(() => document.getElementById('plCodeSms').value), '000 000');
    assert.equal(await page.evaluate(() => document.getElementById('plCodeSmsBtn').disabled), false, 'on peut réessayer');
    const tentative = envoyes.filter(b => b.action === 'confirmer-code')[0];
    assert.equal(tentative.otp, '000000', 'espaces retirés avant envoi');
    assert.equal(tentative.id, 'aaaaaaaa-2222-3333-4444-555555555555');

    // Bon code : succès.
    await page.fill('#plCodeSms', '123456');
    await page.click('#plCodeSmsBtn');
    await page.waitForFunction(() => /Ton accès est ouvert/.test(document.getElementById('paiementTitre').textContent), null, { timeout: 15000 });
    assert.equal(await page.evaluate(() => document.getElementById('plCode').textContent), 'AWAK7M2');
    assert.ok(!/—/.test(await texte(page)));
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('« Renvoyer un code » : relance la demande avec les mêmes données, suit le NOUVEAU paiement, pas de spam (attente de 20 s), erreurs honnêtes', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const envoyes = [];
    let n = 0;
    let reponseCreer = null;
    const { page, erreursJs } = await ouvrir(navigateur, baseUrl, (b) => {
      if (b.resource !== 'paiement') return undefined;
      envoyes.push(b);
      if (b.action === 'options') return OPTIONS;
      if (b.action === 'creer') { if (reponseCreer && n > 0) return reponseCreer; n++; return { ok: true, id: (n === 1 ? 'aaaaaaaa' : 'bbbbbbbb') + '-2222-3333-4444-555555555555', statut: 'pending', lien: null, montant: 6000, devise: 'XOF', codeSms: true }; }
      if (b.action === 'statut') return { ok: true, statut: 'en_attente', code: null };
      if (b.action === 'confirmer-code') return b.id.startsWith('bbbbbbbb') && b.otp === '654321'
        ? { ok: true, statut: 'reussi', code: 'AWAK7M2', plan: 'creator', expireLe: '2027-01-30', jetons: null, montant: 6000 }
        : { ok: false, erreur: 'otp_refuse' };
      return undefined;
    });
    await page.evaluate(() => choisirPlan('creator'));
    await page.waitForSelector('#plPayerBtn');
    await choisir(page, 'SN', 'wizall_sn');
    await page.fill('#plPrenom', 'Awa'); await page.fill('#plTel', '77 123 45 67');
    await page.click('#plPayerBtn');
    await page.waitForSelector('#plCodeSms');

    await page.click('#plRenvoyerBtn');
    await page.waitForFunction(() => /nouveau code vient d'être envoyé/.test(document.getElementById('plSmsMsg').textContent));
    const creations = envoyes.filter(b => b.action === 'creer');
    assert.equal(creations.length, 2, 'une nouvelle demande de paiement est lancée');
    assert.deepEqual([creations[1].pays, creations[1].reseau, creations[1].telephone, creations[1].plan, creations[1].prenom], [creations[0].pays, creations[0].reseau, creations[0].telephone, creations[0].plan, creations[0].prenom], 'mêmes données, rien à retaper');
    assert.ok(!('montant' in creations[1]) && !('prix' in creations[1]));
    assert.equal(await page.evaluate(() => document.getElementById('plRenvoyerBtn').disabled), true, 'pas de renvoi en rafale');
    assert.match(await page.evaluate(() => document.getElementById('plRenvoyerBtn').textContent), /Renvoyer un code \(\d+ s\)/);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('scriptura_paiement_en_cours')).id.startsWith('bbbbbbbb')), true, 'la reprise après fermeture suit le nouveau paiement');

    // Le code se valide sur le NOUVEAU paiement.
    await page.fill('#plCodeSms', '654321');
    await page.click('#plCodeSmsBtn');
    await page.waitForFunction(() => /Ton accès est ouvert/.test(document.getElementById('paiementTitre').textContent), null, { timeout: 15000 });
    const conf = envoyes.filter(b => b.action === 'confirmer-code').pop();
    assert.ok(conf.id.startsWith('bbbbbbbb'));
    if (erreursJs.length) throw new Error('Exceptions JS : ' + erreursJs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('« Renvoyer un code » : si la nouvelle demande est refusée, message honnête et le bouton redevient utilisable', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    let n = 0;
    const { page } = await ouvrir(navigateur, baseUrl, (b) => {
      if (b.resource !== 'paiement') return undefined;
      if (b.action === 'options') return OPTIONS;
      if (b.action === 'creer') { n++; return n === 1 ? { ok: true, id: 'aaaaaaaa-2222-3333-4444-555555555555', statut: 'pending', lien: null, montant: 6000, devise: 'XOF', codeSms: true } : { ok: false, erreur: 'trop_de_tentatives' }; }
      if (b.action === 'statut') return { ok: true, statut: 'en_attente', code: null };
      return undefined;
    });
    await page.evaluate(() => choisirPlan('creator'));
    await page.waitForSelector('#plPayerBtn');
    await choisir(page, 'SN', 'wizall_sn');
    await page.fill('#plPrenom', 'Awa'); await page.fill('#plTel', '77 123 45 67');
    await page.click('#plPayerBtn');
    await page.waitForSelector('#plCodeSms');
    await page.click('#plRenvoyerBtn');
    await page.waitForFunction(() => /Trop de tentatives/.test(document.getElementById('plSmsMsg').textContent));
    assert.equal(await page.evaluate(() => document.getElementById('plRenvoyerBtn').disabled), false);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('scriptura_paiement_en_cours')).id.startsWith('aaaaaaaa')), true, 'on reste sur le paiement en cours');
  } finally { await navigateur.close(); await arreter(); }
});

test('réseau sans code SMS (MTN Bénin) : aucun champ de code à l\'attente', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, (b) => {
      if (b.resource !== 'paiement') return undefined;
      if (b.action === 'options') return OPTIONS;
      if (b.action === 'creer') return { ok: true, id: 'aaaaaaaa-2222-3333-4444-555555555555', statut: 'pending', lien: null, montant: 6000, devise: 'XOF', codeSms: false };
      if (b.action === 'statut') return { ok: true, statut: 'en_attente', code: null };
      return undefined;
    });
    await page.evaluate(() => choisirPlan('creator'));
    await page.waitForSelector('#plPayerBtn');
    await choisir(page, 'BJ', 'mtn_bj');
    await page.fill('#plPrenom', 'Awa'); await page.fill('#plTel', '97 50 50 50');
    await page.click('#plPayerBtn');
    await page.waitForFunction(() => /vient d'être envoyée/.test(document.getElementById('paiementCorps').textContent));
    assert.equal(await page.evaluate(() => !!document.getElementById('plCodeSms')), false);
  } finally { await navigateur.close(); await arreter(); }
});
