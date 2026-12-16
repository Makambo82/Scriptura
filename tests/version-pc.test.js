// Version ORDINATEUR (css/pc.css + js/pc.js, 1100 px et plus) : un vrai poste
// de travail et pas la colonne du téléphone centrée. Et surtout : SOUS 1100 px
// le mobile ne change pas d'un pixel.
const test = require('node:test');
const assert = require('node:assert/strict');
const { demarrerServeur } = require('./helpers/serveur');
const { lancerNavigateur } = require('./helpers/navigateur');
const { poserMocksReseau } = require('./helpers/mocks');

async function ouvrir(navigateur, baseUrl, largeur, hauteur) {
  const page = await navigateur.newPage({ viewport: { width: largeur, height: hauteur } });
  const erreurs = [];
  page.on('pageerror', e => erreurs.push(e.message));
  await poserMocksReseau(page);
  await page.goto(baseUrl + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#sidebar', { state: 'attached' });
  await page.waitForTimeout(700);
  return { page, erreurs };
}
const etat = (page) => page.evaluate(() => {
  const css = (id, p) => { const e = document.getElementById(id) || document.querySelector(id); return e ? getComputedStyle(e)[p] : null; };
  const r = (sel) => { const e = document.querySelector(sel); return e ? e.getBoundingClientRect() : null; };
  const sb = r('#sidebar'), nav = r('nav');
  const modes = document.getElementById('heroModes');
  return {
    sidebarGauche: sb ? Math.round(sb.left) : null, sidebarLargeur: sb ? Math.round(sb.width) : null,
    navGauche: nav ? Math.round(nav.left) : null,
    paddingCorps: getComputedStyle(document.body).paddingLeft,
    burger: css('menuToggleBtn', 'display'),
    plus: css('creerBtn', 'display'),
    railModes: css('sidebarModes', 'display'),
    titrePC: css('pcTitre', 'display'),
    cta: css('heroCta', 'display'),
    modesAffiches: modes ? getComputedStyle(modes).display : null,
    carteModes: modes ? modes.querySelectorAll('.hero-mode-btn').length : 0,
    debordement: document.documentElement.scrollWidth - window.innerWidth
  };
});

test('ordinateur 1440 : menu latéral permanent, barre décalée, accueil en colonnes avec tous les modes visibles sans cliquer', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, 1440, 900);
    const e = await etat(page);
    assert.equal(e.sidebarGauche, 0, 'le menu est TOUJOURS affiché');
    assert.ok(e.sidebarLargeur >= 250 && e.sidebarLargeur <= 290, 'largeur du menu : ' + e.sidebarLargeur);
    assert.equal(e.navGauche, e.sidebarLargeur, 'la barre du haut commence après le menu');
    assert.equal(e.paddingCorps, e.sidebarLargeur + 'px', 'le contenu est décalé de la largeur du menu');
    assert.equal(e.burger, 'none', 'plus de bouton burger');
    assert.equal(e.plus, 'none', 'plus de bouton « + » : le menu donne déjà tous les modes');
    assert.notEqual(e.railModes, 'none');
    assert.equal(e.cta, 'none', 'plus d\'étape « Commence » à cliquer');
    assert.equal(e.modesAffiches, 'grid');
    assert.equal(e.carteModes, 7, 'les 7 modes sont visibles tout de suite');
    assert.ok(e.debordement <= 0, 'aucun défilement horizontal : ' + e.debordement);

    // Accueil en deux colonnes : le titre à gauche, les modes à droite.
    const colonnes = await page.evaluate(() => {
      const h = document.querySelector('.hero h1').getBoundingClientRect();
      const m = document.getElementById('heroModes').getBoundingClientRect();
      return { titreDroite: h.right, modesGauche: m.left, modesLargeur: m.width };
    });
    assert.ok(colonnes.titreDroite < colonnes.modesGauche, 'le message est à gauche des modes : ' + JSON.stringify(colonnes));
    assert.ok(colonnes.modesLargeur > 450, 'les cartes ont la place de respirer');

    // Les entrées du menu : tous les modes, l'accueil actif au départ.
    const rail = await page.evaluate(() => [...document.querySelectorAll('#sidebarModes .rail-item')].map(b => [b.getAttribute('data-rail'), b.classList.contains('actif')]));
    assert.deepEqual(rail.map(r => r[0]), ['home', 'audit', 'viral', 'serie', 'ideas', 'script', 'carrousel', 'story', 'storyboard', 'outils', 'montage']);
    assert.deepEqual(rail.filter(r => r[1]).map(r => r[0]), ['home']);
    assert.equal(await page.evaluate(() => document.getElementById('pcTitre').textContent), 'Accueil');
    assert.deepEqual(erreurs, []);
  } finally { await navigateur.close(); await arreter(); }
});

test('ordinateur : cliquer un mode du menu ouvre l\'écran, le surligne, change le titre ; retour à l\'accueil par le menu', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, 1440, 900);
    const actif = () => page.evaluate(() => [...document.querySelectorAll('.rail-item.actif, .sidebar-item.actif')].map(b => b.getAttribute('data-rail')));
    const titre = () => page.evaluate(() => document.getElementById('pcTitre').textContent);
    for (const [cle, ecran, libelle] of [['ideas', 'ideasFlow', 'Idées'], ['script', 'flow', 'Script'], ['audit', null, 'Analyse de mon compte'], ['storyboard', 'storyboardSeulFlow', 'Storyboard'], ['viral', 'viralFlow', 'Analyse d\'une vidéo']]) {
      await page.click(`.rail-item[data-rail="${cle}"]`);
      await page.waitForFunction((l) => document.getElementById('pcTitre').textContent === l, libelle, { timeout: 5000 });
      assert.deepEqual(await actif(), [cle], 'seule l\'entrée ouverte est surlignée : ' + cle);
      assert.equal(await titre(), libelle);
      if (ecran) assert.equal(await page.evaluate(id => getComputedStyle(document.getElementById(id)).display !== 'none', ecran), true, ecran + ' est affiché');
      assert.equal(await page.evaluate(() => document.getElementById('homePage').style.display), 'none', 'l\'accueil est masqué');
    }
    // « Mes générations » (menu du compte) est surligné aussi.
    await page.click('.sidebar-item[data-rail="history"]');
    await page.waitForFunction(() => document.getElementById('pcTitre').textContent === 'Mes générations', null, { timeout: 5000 });
    assert.deepEqual(await actif(), ['history']);
    // Retour à l'accueil par le menu.
    await page.click('.rail-item[data-rail="home"]');
    await page.waitForFunction(() => document.getElementById('pcTitre').textContent === 'Accueil', null, { timeout: 5000 });
    assert.deepEqual(await actif(), ['home']);
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('homePage')).display), 'block');
    assert.deepEqual(erreurs, []);
  } finally { await navigateur.close(); await arreter(); }
});

test('ordinateur : écrans de travail plus larges que le téléphone, jamais de débordement, à 1100, 1280, 1440 et 1920', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    for (const [l, h] of [[1100, 800], [1280, 720], [1440, 900], [1920, 1080]]) {
      const { page, erreurs } = await ouvrir(navigateur, baseUrl, l, h);
      for (const ouvreur of ["chooseMode('ideas')", "chooseMode('audit')", 'openHistory()', 'ouvrirMontageManuelAccueil()', "demarrerModeDepuisAccueil('script')"]) {
        await page.evaluate(ouvreur); await page.waitForTimeout(350);
        const m = await page.evaluate(() => {
          const visible = [...document.querySelectorAll('section[id$="Flow"], section#flow')].find(s => s.style.display !== 'none' && s.offsetParent !== null);
          const c = visible && (visible.querySelector('.ideas-container, .ds-wrap') || visible);
          return { largeur: c ? Math.round(c.getBoundingClientRect().width) : 0, debord: document.documentElement.scrollWidth - window.innerWidth };
        });
        assert.ok(m.debord <= 0, `${l}px, ${ouvreur} : débordement horizontal ${m.debord}`);
        assert.ok(m.largeur >= 560, `${l}px, ${ouvreur} : colonne de ${m.largeur}px`);
      }
      assert.deepEqual(erreurs, [], l + ' px');
      await page.close();
    }
  } finally { await navigateur.close(); await arreter(); }
});

test('TÉLÉPHONE 390 et 1099 : rien de la version PC ne s\'applique (menu à ouvrir, burger, bouton « + », accueil en colonne, étape « Commence »)', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    for (const [l, h] of [[390, 844], [768, 1024], [1099, 800]]) {
      const { page, erreurs } = await ouvrir(navigateur, baseUrl, l, h);
      const e = await etat(page);
      assert.ok(e.sidebarGauche < 0, `${l}px : le menu est replié hors de l'écran (${e.sidebarGauche})`);
      assert.equal(e.navGauche, 0, `${l}px : la barre prend toute la largeur`);
      assert.equal(e.paddingCorps, '0px', `${l}px : aucun décalage`);
      assert.notEqual(e.burger, 'none', `${l}px : le bouton menu existe`);
      assert.equal(e.railModes, 'none', `${l}px : les modes du menu PC sont masqués`);
      assert.equal(e.titrePC, 'none');
      assert.notEqual(e.cta, 'none', `${l}px : le bouton « Commence » est là`);
      assert.equal(e.modesAffiches, 'none', `${l}px : les modes attendent le clic sur « Commence »`);
      assert.ok(e.debordement <= 0);
      // Le menu s'ouvre toujours par le bouton.
      await page.click('#menuToggleBtn');
      await page.waitForTimeout(450);
      assert.equal((await etat(page)).sidebarGauche, 0, `${l}px : le menu s'ouvre`);
      assert.deepEqual(erreurs, []);
      await page.close();
    }
  } finally { await navigateur.close(); await arreter(); }
});

test('redimensionnement en direct : large puis étroit puis large, sans erreur et avec le bon cadre à chaque fois', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, 1440, 900);
    assert.equal((await etat(page)).sidebarGauche, 0);
    await page.setViewportSize({ width: 600, height: 900 }); await page.waitForTimeout(500);
    let e = await etat(page);
    assert.ok(e.sidebarGauche < 0 && e.paddingCorps === '0px' && e.carteModes === 7 && e.modesAffiches === 'none');
    await page.setViewportSize({ width: 1500, height: 900 }); await page.waitForTimeout(700);
    e = await etat(page);
    assert.equal(e.sidebarGauche, 0);
    assert.equal(e.modesAffiches, 'grid');
    assert.deepEqual(erreurs, []);
  } finally { await navigateur.close(); await arreter(); }
});
