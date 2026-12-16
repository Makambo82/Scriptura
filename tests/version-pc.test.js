// Version ORDINATEUR (css/pc.css + js/pc.js, 1100 px et plus) : un vrai poste
// de travail et pas la colonne du téléphone centrée. De 700 à 1099 px (téléphone
// en paysage, tablette) : même structure, menu réduit aux icônes. Et surtout :
// SOUS 700 px (téléphone à la verticale) le mobile ne change pas d'un pixel.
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

test('TÉLÉPHONE à la verticale (390 et 699 px) : rien de la version PC ne s\'applique (menu à ouvrir, burger, bouton « + », accueil en colonne, étape « Commence »)', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    for (const [l, h] of [[360, 780], [390, 844], [430, 932], [699, 900]]) {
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

// ── Résultats en deux colonnes ──
async function afficherResultats(page) {
  await page.evaluate(() => {
    masquerTousLesEcrans();
    document.getElementById('flow').style.display = 'block';
    currentScript = [{ temps: '0-3 sec', texte: 'Accroche du script.', visuel: 'Plan serré' }, { temps: '3-10 sec', texte: 'Corps du script.', visuel: 'Insert' }];
    renderResults({ score: null, analyse: 'ok', hooks: [{ style: 'Question', texte: 'Un hook' }], script: currentScript, legende: 'Légende', hashtags: ['#a'] }, 'niche', 'Sujet');
  });
  await page.waitForTimeout(700);
}
const rectsCartes = (page, liste) => page.evaluate((sel) => [...document.querySelectorAll(sel + ' > .out-card')].map(c => { const r = c.getBoundingClientRect(); return { titre: c.querySelector('.out-title').textContent.trim(), gauche: Math.round(r.left), largeur: Math.round(r.width), haut: Math.round(r.top + scrollY), large: c.dataset.large === '1' }; }), liste);

test('ordinateur : un script s\'affiche en deux colonnes, le script complet et le storyboard prennent toute la largeur', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, 1440, 900);
    await afficherResultats(page);
    const c = await rectsCartes(page, '#outputList');
    const par = Object.fromEntries(c.map(x => [x.titre.split(',')[0], x]));
    const strategie = par['La stratégie de Scriptura'], hooks = par['5 Hooks'], script = par['Script complet'], legende = par['Légende & Hashtags'], variantes = par['Variantes A/B du titre'], story = par['Storyboard visuel'];
    assert.ok(strategie && hooks && script && legende && variantes && story, 'toutes les cartes : ' + c.map(x => x.titre).join(' | '));
    assert.ok(hooks.gauche > strategie.gauche + 200 && Math.abs(hooks.haut - strategie.haut) < 5, 'stratégie et hooks côte à côte');
    assert.ok(legende.gauche < variantes.gauche && Math.abs(legende.haut - variantes.haut) < 5, 'légende et variantes côte à côte');
    assert.ok(script.largeur > strategie.largeur * 1.9, 'le script complet prend les deux colonnes : ' + script.largeur + ' contre ' + strategie.largeur);
    assert.ok(story.largeur > strategie.largeur * 1.9, 'le storyboard aussi');
    assert.ok(script.haut > hooks.haut, 'l\'ordre de lecture est conservé');
    // La zone de résultats s'est élargie.
    assert.ok(await page.evaluate(() => document.getElementById('flow').getBoundingClientRect().width) > 1000);
    // Une carte qu'on ouvre n'étire pas sa voisine.
    await page.click('#outputList > .out-card:nth-child(2) .out-header');
    await page.waitForTimeout(500);
    const apres = await rectsCartes(page, '#outputList');
    assert.equal(apres.find(x => x.titre.startsWith('La stratégie')).haut, strategie.haut);
    assert.deepEqual(erreurs, []);
  } finally { await navigateur.close(); await arreter(); }
});

test('ordinateur : les idées en deux colonnes ; TÉLÉPHONE : une seule colonne comme avant, mêmes cartes', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    for (const [l, h, colonnes] of [[1440, 900, 2], [390, 844, 1]]) {
      const { page, erreurs } = await ouvrir(navigateur, baseUrl, l, h);
      await page.evaluate(() => {
        masquerTousLesEcrans(); document.getElementById('ideasFlow').style.display = 'block';
        renderIdeas([1, 2, 3, 4].map(i => ({ titre: 'Idée ' + i, angle: 'Angle ' + i })), 'niche');
        document.getElementById('ideasResults').style.display = 'block';
      });
      await page.waitForTimeout(500);
      const c = await rectsCartes(page, '#ideasList');
      assert.equal(c.length, 4);
      assert.equal(new Set(c.map(x => x.gauche)).size, colonnes, `${l}px : ${colonnes} colonne(s)`);
      if (colonnes === 1) assert.ok(c.every(x => x.largeur > l * 0.8), 'téléphone : cartes pleine largeur');
      // Sur téléphone, la pile garde l'ordre vertical d'origine (pas de grille).
      if (colonnes === 1) assert.deepEqual(c.map(x => x.haut), [...c.map(x => x.haut)].sort((a, b) => a - b));
      assert.deepEqual(erreurs, []);
      await page.close();
    }
  } finally { await navigateur.close(); await arreter(); }
});

test('téléphone : le script reste en pile, une seule colonne, aucune carte « large » ne change la mise en page', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, 390, 844);
    await afficherResultats(page);
    const c = await rectsCartes(page, '#outputList');
    assert.ok(c.length >= 5);
    assert.equal(new Set(c.map(x => x.gauche)).size, 1, 'toutes les cartes sont alignées à gauche');
    assert.equal(new Set(c.map(x => x.largeur)).size, 1, 'toutes à la même largeur');
    assert.deepEqual(erreurs, []);
  } finally { await navigateur.close(); await arreter(); }
});

// ── Série, diagnostic, carrousel ──
const DIAG = {
  engagement: { disponible: true, score: 22, constat: 'Bon taux de likes.' }, vues_moyennes: { disponible: true, score: 15, constat: 'Vues correctes.' },
  regularite: { disponible: true, score: 12, constat: 'Publications espacées.' }, croissance_abonnes: { disponible: true, score: 8, constat: 'Croissance modeste.' },
  viralite: { disponible: true, score: 4, constat: 'Peu de pics.' }, abonnes: 45210, likesCumules: 812400,
  bio: { etat: 'floue', actuelle: 'Créateur', critique: 'Ne dit pas ce que tu fais.', suggestions: ['Précise ta niche'] },
  niche: { disponible: true, etat: 'claire', nom: 'Cuisine rapide', analyse: ['Cohérent'] },
  top_videos: [{ sujet: 'Pâtes', vues: 850000, constat: 'Hook efficace.' }], flop_videos: [{ sujet: 'Vlog', vues: 4200, constat: 'Hors sujet.' }],
  concepts_recurrents: ['Recette en 60 secondes'], leviers_prioritaires: [{ titre: 'Régularité', detail: 'Publier 4x par semaine.' }],
  evolution: { constat: 'Changement de cap.', pivot: true, avant: 'Vlogs', apres: 'Recettes', formule_gagnante: 'Recette + astuce' }
};
async function afficherDiag(page) {
  await page.evaluate((d) => { masquerTousLesEcrans(); document.getElementById('diagSommaireFlow').style.display = 'block'; if (typeof toggleDiagSommaireEntree === 'function') toggleDiagSommaireEntree(false); afficherDiagnosticSommaireResultat(d, 'creatrice', true); }, DIAG);
  await page.waitForTimeout(700);
}
async function afficherSerie(page) {
  await page.evaluate(() => {
    window._serieGet = async () => ({ titre: 'Série test', concept: 'Concept.', nb_episodes: 5, bible: { format: 'Face caméra' },
      episodes: [1, 2, 3].map(n => ({ num: n, titre: 'Épisode ' + n, script: 'HOOK\nAccroche.\n\nCORPS\nCorps du récit.', directives: 'Plan serré.' })) });
    masquerTousLesEcrans(); document.getElementById('serieFlow').style.display = 'block'; ouvrirSerie('x1');
  });
  await page.waitForSelector('.serie-episode', { timeout: 5000 });
  await page.waitForTimeout(400);
}
async function afficherCarrousel(page) {
  await page.evaluate(() => {
    masquerTousLesEcrans(); document.getElementById('carrouselFlow').style.display = 'block';
    carrouselResultat = normaliserResultatCarrousel({ titre: 'Test', legende: 'L', hashtags: ['#a'], slides: [1, 2, 3, 4].map(i => ({ gabarit: 'contenu', emoji: '💪', titre: 'Slide ' + i, definition: 'Définition ' + i, points: ['p'] })) });
    carrouselImages = new Array(4).fill(null); document.getElementById('carrouselResults').style.display = 'block'; renderCarrousel();
  });
  await page.waitForSelector('.car-slide', { timeout: 5000 });
  await page.waitForTimeout(400);
}
const lefts = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].map(e => { const r = e.getBoundingClientRect(); return { g: Math.round(r.left), l: Math.round(r.width), h: Math.round(r.top + scrollY) }; }), sel);

test('ordinateur : série (épisodes par deux), diagnostic (tableau de bord), carrousel (slides par deux) ; téléphone : une colonne comme avant', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    for (const [l, h, pc] of [[1440, 900, true], [390, 844, false]]) {
      const { page, erreurs } = await ouvrir(navigateur, baseUrl, l, h);

      await afficherSerie(page);
      const eps = await lefts(page, '.serie-episode');
      assert.equal(eps.length, 3);
      assert.equal(new Set(eps.map(e => e.g)).size, pc ? 2 : 1, `série ${l}px`);
      if (pc) assert.ok(Math.abs(eps[0].h - eps[1].h) < 4, 'épisodes 1 et 2 sur la même ligne');
      else assert.ok(eps.every(e => e.l > l * 0.8), 'téléphone : épisodes pleine largeur');
      // Les boutons d'action restent pleine largeur.
      const btn = await page.evaluate(() => document.getElementById('serieEpBtn').getBoundingClientRect().width);
      assert.ok(btn > eps[0].l * (pc ? 1.9 : 0.95), `bouton « générer l'épisode » pleine largeur (${btn})`);

      await afficherDiag(page);
      const d = await page.evaluate(() => {
        const g = (s) => { const e = document.querySelector('#diagSommaireResults > ' + s); if (!e) return null; const r = e.getBoundingClientRect(); return { g: Math.round(r.left), l: Math.round(r.width), h: Math.round(r.top + scrollY) }; };
        return { score: g('.ds-score-card'), dims: g('.ds-dims-grid') };
      });
      assert.ok(d.score && d.dims, 'score et mesures présents');
      if (pc) {
        assert.ok(d.dims.g > d.score.g + 300 && Math.abs(d.dims.h - d.score.h) < 5, 'le score à gauche, ses mesures à droite : ' + JSON.stringify(d));
        const cartes = await lefts(page, '#diagSommaireResults > .score-card:not(.ds-score-card)');
        assert.ok(new Set(cartes.map(c => c.g)).size === 2, 'les analyses en deux colonnes');
      } else {
        assert.equal(d.dims.g, d.score.g, 'téléphone : empilés');
      }

      await afficherCarrousel(page);
      const sl = await lefts(page, '.car-slide');
      assert.equal(sl.length, 4);
      assert.equal(new Set(sl.map(e => e.g)).size, pc ? 2 : 1, `carrousel ${l}px`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, true, 'aucun débordement horizontal');
      assert.deepEqual(erreurs, []);
      await page.close();
    }
  } finally { await navigateur.close(); await arreter(); }
});

test('MODE INTERMÉDIAIRE (téléphone en paysage 844x390, tablette 768x1024, 1099x800) : menu permanent réduit aux icônes, titre en haut, modes visibles, rien qui déborde', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    for (const [l, h] of [[700, 900], [844, 390], [932, 430], [768, 1024], [1099, 800]]) {
      const { page, erreurs } = await ouvrir(navigateur, baseUrl, l, h);
      const e = await etat(page);
      assert.equal(e.sidebarGauche, 0, `${l}px : le menu est affiché en permanence`);
      assert.equal(e.sidebarLargeur, 72, `${l}px : réduit à une colonne d'icônes`);
      assert.equal(e.navGauche, 72, `${l}px : la barre du haut est décalée`);
      assert.equal(e.paddingCorps, '72px', `${l}px : le contenu est décalé`);
      assert.equal(e.burger, 'none', `${l}px : plus de bouton menu`);
      assert.equal(e.plus, 'none', `${l}px : plus de bouton « + »`);
      assert.equal(e.railModes, 'flex');
      assert.equal(e.titrePC, 'block');
      assert.equal(e.cta, 'none', `${l}px : plus d'étape « Commence »`);
      assert.equal(e.modesAffiches, 'grid', `${l}px : tous les modes visibles tout de suite`);
      assert.equal(e.carteModes, 7);
      assert.ok(e.debordement <= 0, `${l}px : pas de défilement horizontal (${e.debordement})`);
      // Icônes seules : aucun libellé visible, mais un nom (infobulle + lecteur d'écran).
      const icones = await page.evaluate(() => [...document.querySelectorAll('.rail-item')].map(b => ({
        libelleVisible: [...b.querySelectorAll(':scope > span')].some(x => getComputedStyle(x).display !== 'none'),
        largeur: Math.round(b.getBoundingClientRect().width),
        titre: b.getAttribute('title'), nom: b.getAttribute('aria-label'),
        haut: Math.round(b.getBoundingClientRect().height)
      })));
      assert.equal(icones.length, 11);
      for (const i of icones) {
        assert.equal(i.libelleVisible, false, `${l}px : pas de libellé dans le menu réduit`);
        assert.ok(i.largeur <= 60 && i.largeur >= 40, `${l}px : icône ${i.largeur} px de large`);
        assert.ok(i.haut >= 34, `${l}px : cible tactile ${i.haut} px`);
        assert.ok(i.titre && i.nom, `${l}px : une icône sans nom`);
      }
      assert.deepEqual(icones.map(i => i.nom).slice(0, 3), ['Accueil', 'Analyser mon compte', 'Analyser une vidéo']);
      // Les icônes restent atteignables, même sur un écran bas : le menu défile.
      const defile = await page.evaluate(() => { const s = document.getElementById('sidebar'); return getComputedStyle(s).overflowY; });
      assert.equal(defile, 'auto');
      // Un clic sur une icône ouvre l'écran, le titre et l'icône active suivent.
      await page.click('.rail-item[data-rail="script"]');
      await page.waitForTimeout(600);
      const apres = await page.evaluate(() => ({
        titre: document.getElementById('pcTitre').textContent,
        actif: (document.querySelector('.rail-item.actif') || {}).dataset ? document.querySelector('.rail-item.actif').dataset.rail : null,
        flow: document.getElementById('flow').style.display
      }));
      assert.equal(apres.titre, 'Script');
      assert.equal(apres.actif, 'script');
      assert.notEqual(apres.flow, 'none');
      assert.ok((await etat(page)).debordement <= 0, `${l}px : pas de débordement sur l'écran Script`);
      assert.deepEqual(erreurs, [], l + ' px');
      await page.close();
    }
    // À 1100 px on retrouve le menu complet.
    const { page } = await ouvrir(navigateur, baseUrl, 1100, 800);
    assert.equal((await etat(page)).sidebarLargeur, 268);
    await page.close();
  } finally { await navigateur.close(); await arreter(); }
});

test('redimensionnement en direct : téléphone vertical, paysage, ordinateur, et retour, sans erreur', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    const { page, erreurs } = await ouvrir(navigateur, baseUrl, 390, 844);
    let e = await etat(page);
    assert.ok(e.sidebarGauche < 0 && e.paddingCorps === '0px' && e.modesAffiches === 'none');
    await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(700);   // on couche le téléphone
    e = await etat(page);
    assert.equal(e.sidebarLargeur, 72); assert.equal(e.paddingCorps, '72px'); assert.equal(e.modesAffiches, 'grid');
    assert.equal(await page.evaluate(() => document.getElementById('pcTitre').textContent), 'Accueil');
    await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(700);
    assert.equal((await etat(page)).sidebarLargeur, 268);
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(700);   // on le redresse
    e = await etat(page);
    assert.ok(e.sidebarGauche < 0 && e.paddingCorps === '0px' && e.modesAffiches === 'none' && e.debordement <= 0);
    assert.deepEqual(erreurs, []);
  } finally { await navigateur.close(); await arreter(); }
});

test('mode intermédiaire : résultats en colonnes dès 900 px, une seule colonne en dessous', async () => {
  const { baseUrl, arreter } = await demarrerServeur();
  const navigateur = await lancerNavigateur();
  try {
    for (const [l, h, colonnes] of [[1000, 800, 2], [844, 390, 1]]) {
      const { page, erreurs } = await ouvrir(navigateur, baseUrl, l, h);
      await afficherResultats(page);
      const c = await rectsCartes(page, '#outputList');
      const strategie = c.find(x => x.titre.startsWith('La stratégie')), hooks = c.find(x => x.titre.startsWith('5 Hooks'));
      assert.ok(strategie && hooks);
      if (colonnes === 2) assert.ok(hooks.gauche > strategie.gauche + 150 && Math.abs(hooks.haut - strategie.haut) < 5, `${l}px : deux colonnes`);
      else assert.ok(Math.abs(hooks.gauche - strategie.gauche) < 5 && hooks.haut > strategie.haut, `${l}px : une colonne`);
      assert.ok((await etat(page)).debordement <= 0, `${l}px : pas de débordement`);
      assert.deepEqual(erreurs, []);
      await page.close();
    }
  } finally { await navigateur.close(); await arreter(); }
});
