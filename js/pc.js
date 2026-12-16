// ═══════════════════════════════════════════════════════════════════════
//  VERSION ORDINATEUR (voir css/pc.css) : ce que le CSS ne peut pas faire.
//   1. le menu latéral surligne l'écran ouvert et la barre du haut en
//      affiche le titre ;
//   2. à l'accueil, les modes sont toujours visibles (plus d'étape
//      « Commence ») : on rejoue ici ce que revelerModes() fait en plus de
//      l'affichage (badge « Commence ici » et invitation à analyser le compte).
//  Sous 1100 px rien de tout cela ne tourne : le mobile ne change pas.
// ═══════════════════════════════════════════════════════════════════════
(function () {
  const mq = window.matchMedia('(min-width:1100px)');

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

  function demarrer() {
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
