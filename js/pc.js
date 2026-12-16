// ═══════════════════════════════════════════════════════════════════════
//  VERSION ORDINATEUR ET MODE INTERMÉDIAIRE (voir css/pc.css, dès 700 px) : ce que le CSS ne peut pas faire.
//   1. le menu latéral surligne l'écran ouvert et la barre du haut en
//      affiche le titre ;
//   2. à l'accueil, les modes sont toujours visibles (plus d'étape
//      « Commence ») : on rejoue ici ce que revelerModes() fait en plus de
//      l'affichage (badge « Commence ici » et invitation à analyser le compte).
//   3. dans le menu réduit aux icônes (700 à 1099 px), chaque icône reçoit une
//      infobulle et un nom pour les lecteurs d'écran.
//  Sous 700 px rien de tout cela ne tourne : le mobile ne change pas.
// ═══════════════════════════════════════════════════════════════════════
(function () {
  const mq = window.matchMedia('(min-width:700px)');

  // Écran ouvert (id de <section> ou « homePage ») → entrée du menu + titre.
  const ECRANS = {
    homePage: ['home', 'Accueil'],
    auditFlow: ['audit', 'Analyse de mon compte'], diagSommaireFlow: ['audit', 'Analyse de mon compte'],
    fusionFlow: ['audit', 'Analyse de mon compte'],
    viralFlow: ['viral', 'Analyse d\'une vidéo'],
    serieFlow: ['serie', 'Série'],
    ideasFlow: ['ideas', 'Idées'],
    flow: ['script', 'Script'],
    carrouselFlow: ['carrousel', 'Carrousel'],
    storyFlow: ['story', 'Histoire'],
    storyboardSeulFlow: ['storyboard', 'Storyboard'],
    tiktokOutilsFlow: ['outils', 'Transcrire une vidéo'],
    montageManuelFlow: ['montage', 'Montage vidéo'], montageFlow: ['montage', 'Montage vidéo'],
    historyFlow: ['history', 'Mes générations'],
    adminFlow: ['admin', 'Tableau de bord']
  };

  function ecranOuvert() {
    const liste = (typeof TOUS_LES_ECRANS !== 'undefined') ? TOUS_LES_ECRANS : Object.keys(ECRANS);
    for (const id of liste) {
      if (id === 'homePage') continue;
      const el = document.getElementById(id);
      if (el && el.style.display !== 'none' && el.offsetParent !== null) return id;
    }
    return 'homePage';
  }

  let dernier = '';
  function majMenuPC() {
    if (!mq.matches) return;
    const id = ecranOuvert();
    if (id === dernier) return;
    dernier = id;
    const [cle, titre] = ECRANS[id] || ['', ''];
    document.querySelectorAll('.rail-item[data-rail], .sidebar-item[data-rail]').forEach(b => {
      const actif = !!cle && b.getAttribute('data-rail') === cle;
      b.classList.toggle('actif', actif);
      if (actif) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    const t = document.getElementById('pcTitre');
    if (t) t.textContent = titre;
  }

  // Modes toujours visibles à l'accueil : badge et invitation, comme revelerModes().
  async function majAccueilPC() {
    if (!mq.matches) return;
    const hint = document.getElementById('heroModesHint');
    const badge = document.getElementById('auditModeBadge');
    let dejaAnalyse = false;
    try { dejaAnalyse = (typeof aFaitAnalyseCompte === 'function') ? await aFaitAnalyseCompte() : false; } catch (e) { /* on garde l'invitation */ }
    if (hint) hint.style.display = dejaAnalyse ? 'none' : '';
    if (badge) badge.style.display = dejaAnalyse ? 'none' : '';
    if (typeof ajusterTitresModes === 'function') ajusterTitresModes();
  }

  // Menu réduit aux icônes : le nom (infobulle + lecteur d'écran) vient du libellé.
  function nommerIcones() {
    document.querySelectorAll('.rail-item, .sidebar-item').forEach(b => {
      if (b.getAttribute('aria-label')) return;
      const nom = (b.textContent || '').replace(/\s+/g, ' ').replace(/^[✦★\s]+/, '').trim();
      if (!nom) return;
      b.setAttribute('aria-label', nom);
      if (!b.getAttribute('title')) b.setAttribute('title', nom);
    });
  }

  function demarrer() {
    nommerIcones();
    majMenuPC();
    majAccueilPC();
    // Les écrans changent de plusieurs façons (ouvreurs différents) : on suit
    // l'état visible plutôt que d'accrocher chaque ouvreur.
    setInterval(majMenuPC, 300);
    document.addEventListener('click', () => setTimeout(majMenuPC, 60), true);
    const rejouer = () => { dernier = ''; majMenuPC(); majAccueilPC(); };
    if (mq.addEventListener) mq.addEventListener('change', rejouer); else if (mq.addListener) mq.addListener(rejouer);
    window.majMenuPC = majMenuPC;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', demarrer); else demarrer();
})();
