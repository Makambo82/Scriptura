// Invitation à installer l'app : iPhone (Safari et Chrome iOS) et Chrome
// Android. Rien ne prévenait les créateurs qu'une app existait : Safari ne
// propose jamais l'installation, et sur Android seul un bouton discret
// apparaissait dans le menu.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { demarrerServeur } = require('./helpers/serveur');
const { lancerNavigateur } = require('./helpers/navigateur');
const { poserMocksReseau } = require('./helpers/mocks');

const UA = {
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  chromeIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/124.0.6367.111 Mobile/15E148 Safari/604.1',
  tiktokIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_33.1.0 JsSdk/2.0 NetType/WIFI',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  samsungAndroid: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36',
  tiktokAndroid: 'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36 trill_330000 musical_ly_33.0.0 BytedanceWebview/d8a21c6',
  chromeBureau: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
};

async function ouvrir(navigateur, baseUrl, userAgent, { standalone = false } = {}) {
  const contexte = await navigateur.newContext({ userAgent, viewport: { width: 390, height: 800 } });
  const page = await contexte.newPage();
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await poserMocksReseau(page);
  await page.addInitScript((st) => {
    window.SCRIPTURA_DELAI_INVITATION_MS = 200;
    if (st) Object.defineProperty(navigator, 'standalone', { get: () => true });
  }, standalone);
  await page.goto(baseUrl + '/index.html', { waitUntil: 'load' });
  return { page, contexte, erreurs };
}
const banniere = page => page.evaluate(() => { const b = document.getElementById('installBanner'); return b ? b.textContent : null; });
const boutonMenuVisible = page => page.evaluate(() => getComputedStyle(document.querySelector('[data-install-app]')).display !== 'none');
const evenementInstallable = page => page.evaluate(() => {
  const e = new Event('beforeinstallprompt', { cancelable: true });
  window.__promptAppele = 0;
  e.prompt = () => { window.__promptAppele++; return Promise.resolve(); };
  e.userChoice = Promise.resolve({ outcome: 'accepted' });
  window.dispatchEvent(e);
});

test('iPhone Safari : la bulle explique le geste, la croix la ferme pour de bon, le menu la rappelle', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, UA.safariIphone);
    await page.waitForSelector('#installBanner', { timeout: 5000 });
    assert.match(await banniere(page), /Installe Scriptura sur ton écran d'accueil.*Partager.*Sur l'écran d'accueil/);
    assert.ok(!/—/.test(await banniere(page)), 'jamais de tiret cadratin côté utilisateur');
    assert.equal(await boutonMenuVisible(page), true, 'le bouton du menu doit exister sur iPhone');

    await page.click('#installFermerBtn');
    assert.equal(await banniere(page), null);
    // La croix repousse l'invitation : pas de harcèlement le jour même.
    await page.evaluate(() => sessionStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(900);
    assert.equal(await banniere(page), null, 'fermée : pas de nouvelle invitation avant 3 jours');

    // Le créateur la redemande lui-même depuis le menu : le guide revient.
    await page.evaluate(() => document.querySelector('[data-install-app]').click());
    assert.match(await banniere(page) || '', /Partager/);
    if (erreurs.length) throw new Error('Exceptions JS : ' + erreurs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('Chrome sur iPhone : même guide', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, UA.chromeIphone);
    await page.waitForSelector('#installBanner', { timeout: 5000 });
    assert.match(await banniere(page), /Sur l'écran d'accueil/);
  } finally { await navigateur.close(); await arreter(); }
});

test('navigateur intégré de TikTok (lien en bio) : aucune consigne fausse, rien d\'affiché', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, UA.tiktokIphone);
    await page.waitForTimeout(900);
    assert.equal(await banniere(page), null);
    assert.equal(await boutonMenuVisible(page), false);
  } finally { await navigateur.close(); await arreter(); }
});

test('app déjà installée (écran d\'accueil iPhone) : aucune invitation', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, UA.safariIphone, { standalone: true });
    await page.waitForTimeout(900);
    assert.equal(await banniere(page), null);
    assert.equal(await boutonMenuVisible(page), false);
  } finally { await navigateur.close(); await arreter(); }
});

test('Chrome Android : la bulle attend que Chrome dise « installable », et « Installer » lance le vrai prompt', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, UA.chromeAndroid);
    await page.waitForTimeout(700);
    assert.equal(await banniere(page), null, 'pas installable pour Chrome : rien à proposer');

    await evenementInstallable(page);
    await page.waitForSelector('#installBanner', { timeout: 5000 });
    assert.match(await banniere(page), /Installe Scriptura sur ton téléphone/);

    await page.click('#installBtn');
    await page.waitForFunction(() => !document.getElementById('installBanner'));
    assert.equal(await page.evaluate(() => window.__promptAppele), 1, 'le prompt natif doit être lancé');
    if (erreurs.length) throw new Error('Exceptions JS : ' + erreurs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('ordinateur : le bouton du menu suffit, pas de bulle', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, UA.chromeBureau);
    await evenementInstallable(page);
    await page.waitForTimeout(700);
    assert.equal(await banniere(page), null);
    assert.equal(await boutonMenuVisible(page), true);
  } finally { await navigateur.close(); await arreter(); }
});

test('la croix repousse de 3 jours, puis l\'invitation revient ; après 3 refus on n\'insiste plus', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, UA.safariIphone);
    await page.waitForSelector('#installBanner', { timeout: 5000 });
    await page.click('#installFermerBtn');
    const rouvrir = async () => { await page.evaluate(() => sessionStorage.clear()); await page.reload({ waitUntil: 'load' }); await page.waitForTimeout(900); };
    // 4 jours après la 1re fermeture : elle revient.
    await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('scriptura_invitation_install_fermee')); o.ts -= 4 * 24 * 3600 * 1000; localStorage.setItem('scriptura_invitation_install_fermee', JSON.stringify(o)); });
    await rouvrir();
    assert.match(await banniere(page) || '', /Partager/, 'revient après 3 jours');
    await page.click('#installFermerBtn');
    // 2e puis 3e refus : la 3e fermeture est définitive.
    await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('scriptura_invitation_install_fermee')); o.ts -= 4 * 24 * 3600 * 1000; localStorage.setItem('scriptura_invitation_install_fermee', JSON.stringify(o)); });
    await rouvrir();
    assert.match(await banniere(page) || '', /Partager/);
    await page.click('#installFermerBtn');
    await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('scriptura_invitation_install_fermee')); o.ts -= 30 * 24 * 3600 * 1000; localStorage.setItem('scriptura_invitation_install_fermee', JSON.stringify(o)); });
    await rouvrir();
    assert.equal(await banniere(page), null, 'après 3 refus, plus d\'invitation automatique');
    // Ancienne valeur « 1 » (avant ce changement) : traitée comme un refus ancien, l'invitation revient.
    await page.evaluate(() => localStorage.setItem('scriptura_invitation_install_fermee', '1'));
    await rouvrir();
    assert.match(await banniere(page) || '', /Partager/);
  } finally { await navigateur.close(); await arreter(); }
});

test('Android sans prompt natif (Samsung Internet, Firefox) : le geste du menu est expliqué ; si Chrome donne ensuite son feu vert, le bouton Installer le remplace', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, UA.samsungAndroid);
    await page.waitForSelector('#installBanner', { timeout: 5000 });
    const t = await banniere(page);
    assert.match(t, /menu ⋮.*Installer l'application.*Ajouter à l'écran d'accueil/);
    assert.ok(!/—/.test(t));
    assert.equal(await page.evaluate(() => !!document.getElementById('installBtn')), false, 'pas de faux bouton Installer');
    await evenementInstallable(page);
    await page.waitForSelector('#installBtn', { timeout: 3000 });
    assert.match(await banniere(page), /Installe Scriptura sur ton téléphone pour l'ouvrir/);
    if (erreurs.length) throw new Error('Exceptions JS : ' + erreurs.join(' | '));
  } finally { await navigateur.close(); await arreter(); }
});

test('navigateur intégré Android (TikTok, WebView) : rien à proposer', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, UA.tiktokAndroid);
    await page.waitForTimeout(900);
    assert.equal(await banniere(page), null);
  } finally { await navigateur.close(); await arreter(); }
});

test('appareil qui a déjà lancé l\'app installée : plus d\'invitation quand il rouvre le site dans le navigateur', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page } = await ouvrir(navigateur, baseUrl, UA.safariIphone);
    await page.evaluate(() => localStorage.setItem('scriptura_pwa_installee', '1'));
    await page.evaluate(() => sessionStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(900);
    assert.equal(await banniere(page), null);
    // L'événement « appinstalled » de Chrome le mémorise aussi.
    const { page: p2 } = await ouvrir(navigateur, baseUrl, UA.chromeAndroid);
    await evenementInstallable(p2);
    await p2.waitForSelector('#installBanner', { timeout: 5000 });
    await p2.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
    assert.equal(await banniere(p2), null);
    assert.equal(await p2.evaluate(() => localStorage.getItem('scriptura_pwa_installee')), '1');
  } finally { await navigateur.close(); await arreter(); }
});

test('toute première visite : l\'invitation arrive vite (6 s) ; ensuite après un temps de lecture (30 s)', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const contexte = await navigateur.newContext({ userAgent: UA.safariIphone, viewport: { width: 390, height: 800 } });
    const page = await contexte.newPage();
    await poserMocksReseau(page);
    await page.goto(baseUrl + '/index.html', { waitUntil: 'load' });
    assert.equal(await banniere(page), null, 'pas instantanée');
    await page.waitForSelector('#installBanner', { timeout: 10000 });
    assert.ok(await page.evaluate(() => localStorage.getItem('scriptura_premiere_visite')));
    // 2e visite : le délai est celui de la lecture (30 s), rien après 8 s.
    await page.evaluate(() => sessionStorage.clear());
    await page.evaluate(() => localStorage.removeItem('scriptura_invitation_install_fermee'));
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(8000);
    assert.equal(await banniere(page), null, 'visite suivante : plus discrète');
  } finally { await navigateur.close(); await arreter(); }
});
