// ── ICÔNES MAISON (trait fin, style du logo) ──
// Source unique pour toutes les icônes en ligne des écrans de résultats
// (diagnostic, audit, recommandations…), en remplacement des emojis système
// qui s'affichaient différemment selon l'appareil. `ICO('nom')` renvoie un
// SVG inline sizé en 1em (classe .ico, voir css/style.css) qui hérite de la
// couleur du texte (currentColor), donc respecte l'or, l'émeraude, etc.
// Chargé avant audit.js / diagnostic-*.js (voir ordre des <script>).
const _ICO_PATHS = {
  chart: '<path d="M4 19h16"/><rect x="5.5" y="13" width="3" height="6" rx=".6"/><rect x="10.5" y="9" width="3" height="10" rx=".6"/><rect x="15.5" y="6" width="3" height="13" rx=".6"/>',
  trend: '<path d="M4 5v14h16"/><path d="M7 15l3.5-4 3 2.5L20 7"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2.5 2"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="15" rx="2"/><path d="M4 9.5h16"/><path d="M8 3.5v4"/><path d="M16 3.5v4"/>',
  film: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M8 6v12"/><path d="M16 6v12"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  bolt: '<path d="M13 2 5 13h6l-1 9 9-12h-6l1-8Z"/>',
  bulb: '<path d="M9.5 18.5h5"/><path d="M10.5 21h3"/><path d="M12 3.5c-3.6 0-6 2.7-5.4 6.1.3 1.7 1.4 2.9 2.4 3.9.6.6.9 1.2 1 2h4c.1-.8.4-1.4 1-2 1-1 2.1-2.2 2.4-3.9C18 6.2 15.6 3.5 12 3.5Z"/>',
  flame: '<path d="M12 3c1 3-2 4.2-2 7a2 2 0 0 0 4 0c0-.6-.2-1.1-.5-1.6 2 1 3.5 2.9 3.5 5.1a5 5 0 0 1-10 0C7 12 9.5 9.3 12 3Z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  warn: '<path d="M12 4 2.5 20h19L12 4Z"/><path d="M12 10.5v3.5"/><path d="M12 17h.01"/>',
  camera: '<path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="3.2"/>',
  magnet: '<path d="M7 3H4v8a8 8 0 0 0 16 0V3h-3v8a5 5 0 0 1-10 0V3Z"/><path d="M4 7.5h3"/><path d="M17 7.5h3"/>',
  pen: '<path d="M4 20s1-4 3-6l9-9 3 3-9 9c-2 2-6 3-6 3Z"/><path d="M13.5 6.5l3 3"/>',
  people: '<circle cx="9" cy="9" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 6.6a3 3 0 0 1 0 5.8"/><path d="M17 14.4a5.5 5.5 0 0 1 3.5 4.6"/>',
  clipboard: '<rect x="6" y="4.5" width="12" height="16" rx="2"/><path d="M9 4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5v1.2H9V4.5Z"/><path d="M9 11h6"/><path d="M9 14.5h6"/><path d="M9 18h4"/>',
  link: '<path d="M9 12h6"/><path d="M10 8H7a4 4 0 0 0 0 8h3"/><path d="M14 16h3a4 4 0 0 0 0-8h-3"/>',
  trophy: '<path d="M7 5h10v3a5 5 0 0 1-10 0V5Z"/><path d="M7 6H4.5v1.5A2.5 2.5 0 0 0 7 10"/><path d="M17 6h2.5v1.5A2.5 2.5 0 0 1 17 10"/><path d="M12 13v3"/><path d="M8.5 20h7"/><path d="M10 20v-1.2a2 2 0 0 1 4 0V20"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="8.5" cy="9.5" r="1.7"/><path d="M4 17l4.5-4.5 3.5 3 3-2.5L20.5 17"/>',
  download: '<path d="M12 4v10"/><path d="M8 11l4 4 4-4"/><path d="M5 19h14"/>',
  // Ajoutées pour les actions du mode Carrousel (retour propriétaire : les
  // caractères ✦ ⬇ ⧉ ↻ étaient rendus comme des EMOJI SYSTÈME, donc en
  // couleur et différemment sur iPhone et sur Android, au milieu de boutons
  // dorés. Une icône maison hérite de currentColor et rend pareil partout).
  sparkle: '<path d="M12 3l1.9 5.4L19 10l-5.1 1.6L12 17l-1.9-5.4L5 10l5.1-1.6L12 3Z"/><path d="M18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2Z"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v4h-4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5"/>',
  folder: '<path d="M4 7a1 1 0 0 1 1-1h4l2 2h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Z"/>',
  coins: '<circle cx="8.5" cy="15.5" r="5"/><circle cx="15.5" cy="8.5" r="5"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  comment: '<path d="M4 5.5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4.5 3.5v-3.5H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z"/>',
  // Même glyphe que ICON_SHARE (js/storyboard.js, bouton "Partager"), en
  // trait fin pour rester cohérent avec les autres icônes ICO() : un même
  // symbole "partage" dans toute l'app, pas deux dessins différents.
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51l6.83 3.98"/><path d="M15.41 6.51l-6.82 3.98"/>',
  // Ajoutées pour l'en-tête de chaque étape du panneau de montage (retour
  // propriétaire : donner un vrai repère visuel par section, voir
  // css/style.css .montage-section-title).
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/><path d="M9 21h6"/>',
  musicnote: '<path d="M9 18V5l10-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  subtitles: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M7 10.5h3"/><path d="M7 13.5h5"/><path d="M14 10.5h3"/><path d="M14 13.5h3"/>',
  // Filigrane Scriptura (retour propriétaire) : évoque un tampon/sceau.
  watermark: '<circle cx="12" cy="12" r="7.5"/><path d="M9 12.5l2 2 4-4.5"/><path d="M12 19.5v3"/><path d="M9.5 22.5h5"/>'
};
function ICO(nom, cls) {
  const p = _ICO_PATHS[nom];
  if (!p) return '';
  return '<svg class="' + (cls || 'ico') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}

// ── MENU DÉROULANT MAISON (remplace les <select> à choix nombreux) ──
// Sur mobile, la liste d'un <select> natif est dessinée par l'OS (plein
// écran sur iOS Safari) : aucun contrôle possible sur sa hauteur ou son
// apparence depuis la page. Ce composant construit un menu maison (bouton +
// liste limitée à ~6 choix visibles, petite flèche de défilement discrète)
// tout en laissant le <select> original dans le DOM, masqué : .value,
// .selectedIndex et tout addEventListener('change') déjà branché ailleurs
// (js/app.js, js/generation.js…) continuent de fonctionner sans y toucher.
// Les options sont relues en direct à CHAQUE ouverture (jamais mises en
// cache) : certains select se remplissent après coup (ex. #serieNiche,
// recopié depuis #auditNiche au moment d'ouvrir le mode Série).
function initCustomSelect(select) {
  // toggleInit : déjà pris en charge par initToggleButtons (≤4 choix, voir
  // plus bas), jamais les deux mécanismes sur le même <select>.
  if (!select || select.dataset.customInit === '1' || select.dataset.toggleInit === '1'
    || select.dataset.sliderInit === '1') return;
  // Le <select> a pu être remplacé avant que l'observateur ne passe (formulaire
  // redessiné aussitôt) : détaché du DOM, il n'y a plus rien à habiller.
  if (!select.parentNode || !select.isConnected) return;
  select.dataset.customInit = '1';

  const wrap = document.createElement('div');
  wrap.className = 'custom-select';
  select.parentNode.insertBefore(wrap, select);
  wrap.appendChild(select);

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'custom-select-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  // Logo optionnel (data-logo sur l'<option>, ex. opérateur Mobile Money au
  // paiement) : caché tant qu'aucune option retenue n'en porte un.
  trigger.innerHTML = '<img class="cs-logo" alt="" width="28" height="28" hidden/><span class="cs-label"></span>'
    + '<svg class="cs-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  wrap.appendChild(trigger);

  const panel = document.createElement('div');
  panel.className = 'custom-select-panel';
  panel.innerHTML = '<div class="custom-select-scroll-hint top" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg></div>'
    + '<div class="custom-select-list" role="listbox"></div>'
    + '<div class="custom-select-scroll-hint bottom" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></div>';
  wrap.appendChild(panel);

  const list = panel.querySelector('.custom-select-list');
  const hintTop = panel.querySelector('.custom-select-scroll-hint.top');
  const hintBottom = panel.querySelector('.custom-select-scroll-hint.bottom');
  const labelEl = trigger.querySelector('.cs-label');
  const logoEl = trigger.querySelector('.cs-logo');
  logoEl.addEventListener('error', function () { logoEl.hidden = true; });

  function majTrigger() {
    const opt = select.options[select.selectedIndex];
    labelEl.textContent = opt ? opt.textContent : '';
    const logo = opt && opt.dataset ? (opt.dataset.logo || '') : '';
    if (logo) { logoEl.setAttribute('src', logo); logoEl.hidden = false; } else { logoEl.removeAttribute('src'); logoEl.hidden = true; }
    trigger.classList.toggle('placeholder', !select.value);
  }

  function majIndicateurs() {
    hintTop.classList.toggle('visible', list.scrollTop > 4);
    hintBottom.classList.toggle('visible', list.scrollTop + list.clientHeight < list.scrollHeight - 4);
  }

  function construireListe() {
    list.innerHTML = '';
    Array.prototype.forEach.call(select.options, function (opt) {
      const item = document.createElement('div');
      item.className = 'custom-select-option' + (opt.value === select.value ? ' selected' : '');
      item.setAttribute('role', 'option');
      // Description optionnelle sous le libellé (retour propriétaire : voix
      // de montage, "voix masculine posée de la quarantaine…"), posée via
      // data-description sur l'<option> (voir js/montage.js). Absente pour
      // tout <select> qui ne la renseigne pas, aucun changement ailleurs
      // dans l'app. Sur data.dataset (pas opt.textContent), donc jamais
      // reprise dans le libellé affiché une fois le menu refermé (majTrigger
      // plus haut ne lit que opt.textContent).
      const description = opt.dataset.description || '';
      const logoOpt = opt.dataset.logo || '';
      item.innerHTML = '<svg class="cs-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>'
        + (logoOpt ? '<img class="cs-logo" alt="" width="28" height="28" loading="lazy" src="' + logoOpt + '" onerror="this.style.display=\'none\'"/>' : '')
        + '<span class="cs-option-main"><span class="cs-option-label">' + (opt.textContent || '') + '</span>'
        + (description ? '<small class="cs-option-desc">' + description + '</small>' : '')
        + '</span>';
      item.addEventListener('click', function () {
        select.value = opt.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        majTrigger();
        fermer();
      });
      list.appendChild(item);
    });
  }

  function fermer() {
    wrap.classList.remove('open');
    trigger.setAttribute('aria-expanded', 'false');
  }

  function ouvrir() {
    if (wrap.classList.contains('open')) return;
    document.querySelectorAll('.custom-select.open').forEach(function (autre) {
      if (autre !== wrap) autre.classList.remove('open');
    });
    construireListe();
    wrap.classList.add('open');
    trigger.setAttribute('aria-expanded', 'true');
    // Repart de l'option déjà choisie, pas toujours du tout début de la liste.
    const selected = list.querySelector('.custom-select-option.selected');
    if (selected) list.scrollTop = Math.max(0, selected.offsetTop - list.clientHeight / 2 + selected.clientHeight / 2);
    majIndicateurs();
  }

  trigger.addEventListener('click', function (e) {
    e.stopPropagation();
    if (wrap.classList.contains('open')) fermer(); else ouvrir();
  });
  list.addEventListener('scroll', majIndicateurs);
  document.addEventListener('click', function (e) { if (!wrap.contains(e.target)) fermer(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && wrap.classList.contains('open')) { fermer(); trigger.focus(); }
  });

  // Certains endroits du code posent select.value directement (ex.
  // preRemplirSiVide, js/profil.js) sans jamais déclencher 'change' : sans
  // cette interception, le bouton affiché resterait bloqué sur l'ancien
  // libellé. Délègue entièrement au setter natif, se contente d'écouter.
  const nativeValueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  if (nativeValueDesc && nativeValueDesc.set) {
    Object.defineProperty(select, 'value', {
      get: function () { return nativeValueDesc.get.call(select); },
      set: function (v) { nativeValueDesc.set.call(select, v); majTrigger(); },
      configurable: true
    });
  }
  select.addEventListener('change', majTrigger);

  majTrigger();
}

// Convertit TOUS les <select> d'un conteneur (le document entier par défaut)
// en menu déroulant maison, plutôt qu'une liste d'ids à maintenir à la main
// (l'ancienne approche) : un <select> ajouté quelque part sans être recopié
// dans cette liste restait natif, non stylé, silencieusement, exactement le
// bug remonté par le propriétaire (Style graphique/Format du storyboard,
// jamais présents dans la liste). Les <select> à 4 choix ou moins destinés
// aux boutons cliquables (initToggleButtons ci-dessous) s'excluent d'eux-
// mêmes via le garde croisé toggleInit/customInit ci-dessus et ci-dessous,
// quel que soit l'ordre d'appel.
function initCustomSelectsIn(racine) {
  (racine || document).querySelectorAll('select').forEach(initCustomSelect);
}
function initCustomSelects() {
  initCustomSelectsIn(document);
}
// Observe le DOM en continu pour convertir automatiquement tout nouveau
// <select> inséré après coup (résultats de script/récit/série/storyboard
// seul, panneau montage...), sans dépendre d'un appel manuel ajouté à
// chaque nouvel endroit qui pose un <select> par innerHTML, cause exacte du
// bug initial. Un seul observateur pour toute la session, jamais réinstallé.
function initCustomSelectsWatch() {
  const observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (m) {
      m.addedNodes.forEach(function (node) {
        if (node.nodeType !== 1) return;
        if (node.tagName === 'SELECT') initCustomSelect(node);
        else if (node.querySelectorAll) initCustomSelectsIn(node);
      });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

// ── BOUTONS CLIQUABLES MAISON (remplace un <select> à 4 choix ou moins) ──
// Règle produit : 4 choix ou moins → menu direct, cliquable en un tap (tous
// les choix visibles d'un coup) ; au-delà de 4 → menu déroulant (voir
// initCustomSelect ci-dessus). Même mécanique de compatibilité : le <select>
// original reste dans le DOM, masqué, .value/.selectedIndex/addEventListener
// ('change') déjà branchés ailleurs (js/audit.js, js/serie.js,
// js/generation.js…) continuent de fonctionner sans y toucher, y compris un
// .value= posé silencieusement par preRemplirSiVide (js/profil.js).
function initToggleButtons(select) {
  if (!select || select.dataset.toggleInit === '1' || select.dataset.customInit === '1'
    || select.dataset.sliderInit === '1') return;
  select.dataset.toggleInit = '1';

  const wrap = document.createElement('div');
  wrap.className = 'toggle-group';
  select.parentNode.insertBefore(wrap, select);
  wrap.appendChild(select);

  const row = document.createElement('div');
  row.className = 'btn-grid';
  wrap.appendChild(row);

  function construireBoutons() {
    row.innerHTML = '';
    Array.prototype.forEach.call(select.options, function (opt) {
      if (!opt.value) return; // saute le placeholder "Choisis…"
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'grid-btn' + (opt.value === select.value ? ' active' : '');
      btn.textContent = opt.textContent;
      btn.addEventListener('click', function () {
        select.value = opt.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      row.appendChild(btn);
    });
  }

  const nativeValueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  if (nativeValueDesc && nativeValueDesc.set) {
    Object.defineProperty(select, 'value', {
      get: function () { return nativeValueDesc.get.call(select); },
      set: function (v) { nativeValueDesc.set.call(select, v); construireBoutons(); },
      configurable: true
    });
  }
  select.addEventListener('change', construireBoutons);

  construireBoutons();
}

function initToggleButtonsAll() {
  ['format', 'auditObjectif', 'auditStyle', 'serieFormat'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) initToggleButtons(el);
  });
}

// ── CURSEUR À GLISSER, POUR LES CHOIX QUI FORMENT UNE ÉCHELLE ──
//
// Demande du propriétaire : « remplacer pour tous les modes la durée
// (actuellement menu déroulant) par le glissable, comme le nombre de slides
// du carrousel ». Il a raison, et la raison est plus profonde qu'une
// question de goût : une durée n'est pas une liste de choix sans rapport
// entre eux, comme une niche ou un ton. C'est une ÉCHELLE, du plus court au
// plus long. Un menu déroulant cache cette échelle derrière un clic et
// oblige à lire cinq lignes ; un curseur la montre d'un coup d'œil, et se
// règle d'un pouce sans jamais ouvrir de liste.
//
// MÊME MÉCANIQUE DE COMPATIBILITÉ que le menu maison et les boutons
// cliquables au-dessus : le <select> d'origine RESTE dans le DOM, masqué.
// .value, .selectedIndex et tout addEventListener('change') déjà branché
// ailleurs (js/app.js, js/generation.js, js/storytelling.js…) continuent de
// fonctionner sans qu'on y touche une ligne.
function initSliderChoix(select) {
  // Garde croisée avec les deux autres mécanismes, dans les deux sens, pour
  // qu'aucun ordre d'appel ne puisse en poser deux sur le même <select>.
  if (!select || select.dataset.sliderInit === '1'
    || select.dataset.customInit === '1' || select.dataset.toggleInit === '1') return;
  // L'option vide ("Choisis une durée…") n'a pas de sens sur une échelle : un
  // curseur est TOUJOURS quelque part. Elle est donc écartée de la graduation,
  // et le curseur se pose sur la valeur par défaut.
  const options = Array.prototype.filter.call(select.options, o => o.value);
  if (options.length < 2) return;
  select.dataset.sliderInit = '1';

  const wrap = document.createElement('div');
  wrap.className = 'choix-slider';
  select.parentNode.insertBefore(wrap, select);

  const haut = document.createElement('div');
  haut.className = 'car-slider-top';
  // Le libellé du champ REMONTE dans la ligne du haut, exactement comme le
  // curseur du carrousel : le titre à gauche, la valeur choisie à droite.
  const champ = wrap.closest('.ctx-field');
  const label = champ ? champ.querySelector('.ctx-label') : null;
  const valeur = document.createElement('span');
  valeur.className = 'car-slider-val';
  if (label) haut.appendChild(label);
  haut.appendChild(valeur);

  const range = document.createElement('input');
  range.type = 'range';
  range.className = 'car-slider';
  range.min = '0';
  range.max = String(options.length - 1);
  range.step = '1';
  range.id = (select.id || 'choix') + 'Slider';
  range.setAttribute('aria-label', (label && label.textContent.trim()) || 'Choix');
  if (label) label.setAttribute('for', range.id);

  const bornes = document.createElement('div');
  bornes.className = 'car-slider-bornes';
  const libelle = (o) => (o.dataset.court || o.textContent || '').trim();
  bornes.innerHTML = '<span></span><span></span>';
  bornes.children[0].textContent = libelle(options[0]);
  bornes.children[1].textContent = libelle(options[options.length - 1]);

  wrap.appendChild(haut);
  wrap.appendChild(range);
  wrap.appendChild(bornes);
  wrap.appendChild(select);

  // La valeur par défaut : celle déjà posée dans le HTML si elle existe,
  // sinon la première de l'échelle. C'est elle qui reprend la main quand le
  // code remet le champ à vide (les remises à zéro de formulaire posent
  // select.value = '' un peu partout).
  const parDefaut = Math.max(0, options.findIndex(o => o.defaultSelected));
  const nativeValueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  const poser = (v) => {
    if (nativeValueDesc && nativeValueDesc.set) nativeValueDesc.set.call(select, v);
    else select.value = v;
  };

  // « PAS ENCORE CHOISI » DOIT SURVIVRE À LA DISPARITION DE L'OPTION VIDE.
  //
  // Un menu déroulant disait « pas encore choisi » en restant sur son option
  // vide. Un curseur, lui, est TOUJOURS quelque part : sans ce drapeau, le
  // champ paraîtrait choisi dès l'ouverture de la page. Ça casserait le
  // pré-remplissage depuis le profil du créateur, qui ne remplit QUE les
  // champs encore vides (voir preRemplirSiVide / estChampEncoreVide,
  // js/profil.js) : sa durée habituelle enregistrée ne serait plus jamais
  // reposée, et il retomberait en silence sur la valeur par défaut.
  function marquerChoisi(oui) {
    if (oui) select.dataset.choisi = '1';
    else delete select.dataset.choisi;
  }

  // LE REMPLISSAGE DORÉ SE CALCULE, il ne suit pas tout seul. Aucun navigateur
  // ne sait colorer nativement la partie déjà parcourue d'un input range :
  // c'est un dégradé posé sur le fond, coupé à --car-part (voir .car-slider,
  // css/style.css). Sans ce recalcul, la pastille avance et la barre reste
  // derrière, exactement le défaut relevé par le propriétaire sur son iPhone,
  // curseur sur « 2 min » et barre arrêtée au quart. Même mécanique que les
  // curseurs du carrousel et de la série.
  function majRemplissage(idx) {
    const part = options.length > 1 ? idx / (options.length - 1) : 1;
    range.style.setProperty('--car-part', Math.round(part * 100) + '%');
  }

  function majDepuisSelect() {
    let idx = options.findIndex(o => o.value === select.value);
    // Le repli pose une valeur que PERSONNE n'a demandée : c'est le curseur
    // qui décide, faute de valeur exploitable (typiquement après une remise à
    // zéro de formulaire, qui écrit select.value = ''). Le reste de l'app
    // gardant une copie de cette valeur (voir l'envoi différé plus bas), il
    // faut la lui annoncer, sinon l'écran afficherait « 1 minute » pendant
    // que la génération partirait sur la durée du script précédent.
    let repli = false;
    if (idx < 0) { idx = parDefaut; poser(options[idx].value); marquerChoisi(false); repli = true; }
    range.value = String(idx);
    valeur.textContent = libelle(options[idx]);
    majRemplissage(idx);
    // Pas de boucle : ce 'change' rappelle cette fonction, mais la valeur
    // vient d'être posée, donc idx sera trouvé et repli restera faux.
    if (repli) annoncer();
    return repli;
  }

  // Le seul endroit qui prévient le reste de l'app. Elle ne relit pas ce
  // <select> au moment de générer, elle garde une COPIE de sa valeur, et cette
  // copie ne bouge que sur 'change' (selectedDuree, storyDuree, serieDuree).
  // Tout ce qui change la valeur effective doit donc passer par ici, sous
  // peine de laisser l'écran et la mémoire de l'app dire deux choses
  // différentes, ce qui est arrivé de trois façons distinctes.
  function annoncer() {
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }

  range.addEventListener('input', function () {
    const idx = Number(range.value);
    const o = options[idx] || options[parDefaut];
    poser(o.value);
    marquerChoisi(true);
    valeur.textContent = libelle(o);
    majRemplissage(idx);
    // 'change' relayé À LA MAIN : tout le reste de l'app écoute le <select>,
    // et un range qui bouge ne déclenche évidemment rien dessus.
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

  // Même interception que les deux autres composants : du code pose
  // select.value directement, sans jamais déclencher 'change' (les remises à
  // zéro de formulaire, par exemple). Sans ça, le curseur resterait affiché
  // sur l'ancienne valeur.
  if (nativeValueDesc && nativeValueDesc.set) {
    Object.defineProperty(select, 'value', {
      get: function () { return nativeValueDesc.get.call(select); },
      set: function (v) {
        nativeValueDesc.set.call(select, v);
        // Une valeur POSÉE par du code compte comme un choix (le
        // pré-remplissage depuis le profil en est un), sauf la valeur vide,
        // qui est justement la façon dont les remises à zéro de formulaire
        // disent « on recommence ».
        marquerChoisi(!!v && options.some(o => o.value === v));
        // UNE VALEUR POSÉE PAR DU CODE DOIT ÊTRE ANNONCÉE, ELLE AUSSI.
        // Troisième forme du même défaut, trouvée par le test : le
        // pré-remplissage depuis le profil du créateur écrit ici sans passer
        // par un 'change'. Le curseur affichait donc « 5 minutes » pendant que
        // la génération partait sur la valeur précédente, et rien à l'écran ne
        // pouvait le laisser voir.
        // majDepuisSelect a déjà annoncé s'il a dû se replier sur le défaut :
        // on ne double pas l'envoi.
        if (!majDepuisSelect()) annoncer();
      },
      configurable: true
    });
  }
  select.addEventListener('change', majDepuisSelect);

  majDepuisSelect();
  marquerChoisi(false);

  // ── ANNONCER LA VALEUR DE DÉPART, UNE FOIS, ET DE FAÇON DIFFÉRÉE ──
  //
  // Retour du propriétaire : sur le mode Script, le curseur affiche « 1
  // minute » dès l'ouverture, mais l'app réclamait quand même une durée au
  // moment de générer. Sa parade était de bouger le curseur puis de le
  // remettre exactement où il était, pour débloquer sa génération.
  //
  // LA CAUSE : le reste de l'app ne lit pas ce <select> au moment de générer,
  // il garde une COPIE de sa valeur, mise à jour uniquement quand un 'change'
  // passe (selectedDuree, storyDuree, serieDuree). Avec un menu déroulant,
  // cette copie partait vide ET le champ aussi : les deux disaient la même
  // chose, le défaut ne pouvait pas exister. Avec un curseur, le champ est
  // TOUJOURS quelque part dès l'ouverture, la copie non : l'écran et la
  // mémoire de l'app se sont mis à diverger, en silence.
  //
  // DIFFÉRÉ D'UN TOUR DE BOUCLE, par prudence et non par nécessité. Un envoi
  // synchrone marcherait aujourd'hui : initSlidersChoix est appelée depuis le
  // DOMContentLoaded de js/app.js, alors que les écouteurs de durée y sont
  // posés au niveau racine, donc pendant l'évaluation du script, donc AVANT.
  // (J'avais d'abord écrit ici le contraire ; c'est la vérification du test en
  // remettant l'envoi synchrone qui l'a démenti.)
  //
  // Mais cet ordre-là est invisible et fragile : il suffit qu'un jour un de
  // ces écouteurs soit déplacé dans le DOMContentLoaded, après cet appel, pour
  // que l'envoi arrive avant que quiconque n'écoute, et le bug reviendrait
  // exactement comme il était, sans qu'aucune ligne du composant n'ait bougé.
  // Le différer supprime la dépendance à cet ordre, pour un coût nul.
  //
  // Ne marque PAS le champ comme choisi : personne n'a encore rien choisi. Le
  // pré-remplissage depuis le profil du créateur continue donc de fonctionner
  // (voir marquerChoisi ci-dessus).
  setTimeout(function () {
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }, 0);
}

// ── LE RAPPEL SOUS LE SCORE : LA DURÉE SE RATTRAPE PASSAGE PAR PASSAGE ──
//
// Demande du propriétaire, et c'est la bonne réponse au problème de durée :
// « juste en bas du score, mettre une information très importante : si le
// créateur trouve certaines parties trop courtes, il peut utiliser les
// boutons en bas de chaque partie pour rallonger, raccourcir ou reformuler ».
//
// Ces quatre boutons EXISTENT depuis longtemps sous chaque passage du script
// et de chaque segment de récit, mais rien ne les annonce : on les découvre
// par hasard, ou jamais. Or ils sont exactement l'outil qui manque quand la
// durée ne tombe pas juste. L'app corrige déjà le TOTAL toute seule (jusqu'à
// trois passes, voir corrigerDureeScript / corrigerDureeRecit) ; ce que le
// code ne saura jamais faire, c'est décider QUEL passage mérite d'être
// allongé. Ça, seul le créateur le sait, et il lui faut savoir qu'il peut.
//
// Posé sous le score, donc juste après l'avertissement de durée quand il y en
// a un : c'est le moment exact où le créateur se demande quoi faire.
function rappelEditionParPassageHTML(quoi) {
  const nom = quoi === 'recit' ? 'segment' : 'passage';
  return '<div class="rappel-edition">'
    + 'Un ' + nom + ' te paraît trop court ou trop long ? Sous chaque ' + nom + ', quatre boutons '
    + 'te laissent l\'allonger, le raccourcir, le reformuler ou le simplifier. '
    + 'La durée se rattrape ' + nom + ' par ' + nom + ', sans tout régénérer.'
    + '</div>';
}

// Les champs qui forment une échelle, donc un curseur. Liste explicite et non
// balayage automatique : la plupart des <select> de l'app sont de vrais choix
// sans ordre (niche, ton, audience), pour lesquels un curseur n'aurait aucun
// sens.
function initSlidersChoix() {
  ['dureeGrid', 'storyDureeGrid', 'serieDureeGrid'].forEach(function (id) {
    const el = document.getElementById(id);
    if (el) initSliderChoix(el);
  });
}

// ── MASQUER/RÉVÉLER LE FORMULAIRE DE SAISIE UNE FOIS LE RÉSULTAT AFFICHÉ ──
// Une fois une génération réussie, son formulaire (niche, sujet, ton…) n'a
// plus sa place à l'écran : seul le résultat compte. masquerFormulaireGeneration
// le cache (appelée depuis chaque fonction de rendu de résultat) ; le bouton
// "✎ Modifier" du résultat appelle afficherFormulaireGeneration pour le faire
// réapparaître, sans jamais toucher aux valeurs déjà saisies, seulement leur
// visibilité, afin de changer ses critères et régénérer.
function masquerFormulaireGeneration(formId) {
  const form = document.getElementById(formId);
  if (form) form.style.display = 'none';
}
function afficherFormulaireGeneration(formId, resultsId) {
  // Empile l'écran résultat AVANT de le masquer : un "← Retour" pendant la
  // modification retombe ainsi directement sur ce résultat (formulaire
  // remasqué, voir showScreen dans js/navigation.js), jamais plus loin en arrière.
  if (typeof pushNav === 'function') pushNav();
  const form = document.getElementById(formId);
  const results = document.getElementById(resultsId);
  if (results) results.style.display = 'none';
  if (form) {
    form.style.display = '';
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// ── DÉMARRER UN MODE DEPUIS L'ACCUEIL (formulaire garanti vierge) ──
// Utilisée UNIQUEMENT par les 3 tuiles de l'accueil (Idées/Script/Récit) :
// contrairement à chooseMode() seul, elle repart toujours d'un formulaire
// vide (niche, sujet, ton, durée, plateforme…), pour qu'un sujet resté dans
// le champ après une génération précédente (sans rapport) ne s'applique
// jamais silencieusement à la suivante. Volontairement à part de chooseMode()
// : plusieurs chemins internes (lancerIdeesDepuisAudit, demarrerIdeesDepuisSommaire…)
// appellent chooseMode() eux-mêmes pour ouvrir l'écran PUIS pré-remplissent
// un champ précis, un reset à l'intérieur de chooseMode() effacerait ce
// pré-remplissage juste après qu'il ait été posé.
function demarrerModeDepuisAccueil(mode) {
  if (mode === 'script' && typeof restart === 'function') restart();
  else if (mode === 'ideas' && typeof restartIdeas === 'function') restartIdeas();
  else if (mode === 'story' && typeof restartStory === 'function') restartStory();
  chooseMode(mode);
}

// ── BOUTON D'ACCUEIL « Commencer » → mode « focus » ──
// Au clic, l'accueil passe en mode focus : on masque tout le reste (grand
// titre, sections « Comment ça marche / Pourquoi / Tarifs / FAQ », salutation)
// et il ne reste que le cadre du statut, les 5 modes et le footer. Un bouton
// « ← Retour » (haut-gauche) revient à l'accueil complet.
async function revelerModes() {
  const cta = document.getElementById('heroCta');
  const modes = document.getElementById('heroModes');
  const hint = document.getElementById('heroModesHint');
  if (cta) cta.style.display = 'none';
  if (modes) modes.style.display = ''; // retombe sur le display:grid du CSS
  // Les cartes viennent seulement d'être affichées : AVANT cet instant elles
  // avaient une largeur nulle et l'ajustement des titres les ignorait.
  ajusterTitresModes();
  animerHeroModes(modes);
  document.body.classList.add('hero-focus');
  window.scrollTo({ top: 0, behavior: 'auto' });
  // Les modes viennent d'apparaître : le bouton flottant n'a plus lieu d'être
  // tant qu'ils sont à l'écran (voir majBoutonCreation). Appel explicite, car
  // rien ne le déclencherait ici : on était déjà en haut de page, donc aucun
  // événement de défilement ne part, et le bouton resterait affiché
  // par-dessus les modes qu'il est censé raccourcir.
  if (typeof majBoutonCreation === 'function') majBoutonCreation();

  // L'invitation "Commence par analyser ton compte" et le badge "Commence
  // ici" (voir aFaitAnalyseCompte, js/recommandations.js) ne s'affichent
  // que si ce n'est pas déjà fait, sinon on continue de pousser vers une
  // étape déjà franchie. `hint` reste caché (son display:none inline
  // d'origine) pendant la vérification, pour ne jamais l'afficher puis le
  // masquer aussitôt (effet de clignotement).
  const dejaAnalyse = (typeof aFaitAnalyseCompte === 'function') ? await aFaitAnalyseCompte() : false;
  if (hint) hint.style.display = dejaAnalyse ? 'none' : '';
  const badge = document.getElementById('auditModeBadge');
  if (badge) badge.style.display = dejaAnalyse ? 'none' : '';
}

// Fait entrer les 6 boutons de mode un par un, alternant gauche/droite
// (audit à gauche, virale à droite, série à gauche...), jamais tous en même
// temps. Réutilise @keyframes liftInLeft/liftInRight (css/style.css, déjà
// utilisées par .reveal-left/.reveal-right au défilement) mais posées ici
// directement en `style.animation` inline, pas via une classe .reveal-*
// gardée par IntersectionObserver : ces boutons vivent sous #heroModes,
// display:none par défaut, donc jamais "vus" par l'observateur de scroll
// tant qu'on ne clique pas sur "Commencer". Rejoué à chaque clic (pas
// seulement la première fois) : le forçage de reflow (offsetWidth) relance
// l'animation même si revelerModes() a déjà tourné dans cette session.
// `pas` = intervalle entre deux boutons, en secondes. Le hero garde 0,08 s ;
// le dépliant du bouton « + » utilise 0,10 s (choix du propriétaire), un peu
// plus posé parce qu'on y arrive en pleine navigation et pas devant une page
// d'accueil qu'on découvre. Une seule fonction pour les deux, sinon la
// cascade finirait par diverger d'un endroit à l'autre de l'app.
function animerHeroModes(modes, pas) {
  if (!modes) return;
  const btns = modes.querySelectorAll('.hero-mode-btn');
  // Mouvement réduit : on efface toute animation posée par un appel
  // précédent (ou héritée d'un clone) et on laisse les boutons en place,
  // visibles. Sans cet effacement, un clone du hero déjà animé garderait son
  // animation inline et rejouerait la cascade malgré la préférence système.
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    btns.forEach(btn => { btn.style.animation = ''; });
    return;
  }
  const intervalle = (typeof pas === 'number' && pas >= 0) ? pas : 0.08;
  btns.forEach((btn, i) => {
    const sens = i % 2 === 0 ? 'liftInLeft' : 'liftInRight';
    btn.style.animation = 'none';
    void btn.offsetWidth;
    btn.style.animation = sens + ' .7s cubic-bezier(.2,.7,.2,1) both ' + (i * intervalle).toFixed(2) + 's';
  });
}

// Remet l'accueil dans son état complet (bouton Commencer visible, modes cachés).
function resetAccueilFocus() {
  document.body.classList.remove('hero-focus');
  const cta = document.getElementById('heroCta');
  const modes = document.getElementById('heroModes');
  const hint = document.getElementById('heroModesHint');
  if (modes) modes.style.display = 'none';
  if (hint) hint.style.display = 'none';
  if (cta) cta.style.display = '';
}

// « ← Retour » : quitte le mode focus et revient à l'accueil complet.
function quitterFocus() {
  resetAccueilFocus();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

// Libellé du bouton selon le statut : un abonné voit une invitation à agir
// (tirée au hasard parmi plusieurs, pour ne pas figer le texte à chaque
// visite), un nouveau visiteur voit l'offre gratuite.
const HERO_CTA_PHRASES_ABONNE = [
  'Que veux-tu créer ?',
  'Tu as une idée en tête ?',
  "Qu'est-ce qu'on écrit aujourd'hui ?",
  'Ton prochain contenu commence ici.',
  'Prêt à faire exploser ton compte ?',
  "Envie de percer aujourd'hui ?",
  'On fait grandir ton audience ?',
  'Tu commences par quoi ?',
  'Par quoi on commence ?',
  "On s'y met ?"
];
// Tirée une seule fois par visite (pas à chaque appel de majHeroCta, qui est
// rappelée souvent, après chaque génération, changement de quota…) pour que
// le texte reste stable pendant toute la session au lieu de changer sous les yeux.
let _heroCtaPhraseAbonne = null;

// ── LE LIBELLÉ S'ADAPTE AU BOUTON, JAMAIS L'INVERSE ──
// Demande du propriétaire, deux captures à l'appui : « Commence gratuitement »
// tenait sur une ligne, « On fait grandir ton audience ? » passait sur deux, et
// le point d'interrogation se retrouvait tout seul en dessous. Le bouton a une
// largeur fixe, les phrases non : il y en a onze, tirées au hasard à chaque
// visite, de « On s'y met ? » à « Qu'est-ce qu'on écrit aujourd'hui ? ».
//
// POURQUOI PAS DU CSS SEUL : clamp() et les unités de vue font varier la taille
// avec l'ÉCRAN, jamais avec la LONGUEUR DU TEXTE. Or c'est bien le texte qui
// change ici, à écran constant. Aucune règle CSS ne sait mesurer une phrase.
//
// UN SEUL CALCUL, PAS UNE BOUCLE : la largeur d'un texte est proportionnelle à
// sa taille de police (l'espacement des lettres est en em, il suit donc), et le
// rapport « place disponible / place nécessaire » donne directement le facteur.
// Une boucle qui décrémente de 0.01 en 0.01 ferait des dizaines de mesures de
// mise en page pour le même résultat.
// UNE SEULE FONCTION POUR TOUS LES TEXTES QUI DOIVENT TENIR SUR UNE LIGNE.
// Elle sert au libellé du bouton d'accueil ET aux titres des cartes de mode.
// Recopier ce calcul dans un second endroit, c'est se garantir que la marge de
// sécurité ou le plancher divergeront le jour où l'un des deux sera retouché.
//
// Elle ne connaît NI le bouton NI les cartes : on lui donne un élément et ses
// bornes, elle mesure et pose une taille. C'est l'appelant qui sait quoi
// ajuster et quand.
const TEXTE_UNE_LIGNE_MARGE = 0.98;  // 2% de sécurité : les mesures sont
                                     // sous-pixelisées et arrondies, et il
                                     // suffit d'un pixel de trop pour repasser
                                     // à la ligne

// ON MESURE, ON AJUSTE, PUIS ON REMESURE. Une première version calculait la
// taille en UNE passe, en partant du principe que la largeur d'un texte est
// exactement proportionnelle à sa taille de police. La CI l'a démentie : avec
// la vraie police (Poppins, absente de l'environnement de développement), des
// libellés ressortaient rognés à 11,6 et 13,4px, très au-dessus du plancher.
//
// La proportionnalité n'est qu'approchée : les largeurs de glyphes sont
// arrondies au rendu, et l'écart se creuse à mesure qu'on réduit. Le rapport
// donne une bonne première estimation, pas une garantie. On vérifie donc, et
// on recommence tant que ça ne tient pas.
//
// SIX PASSES AU PLUS : chacune réduit fortement le dépassement restant, deux
// suffisent en pratique. La borne existe pour qu'un cas pathologique ne fasse
// jamais tourner la boucle indéfiniment.
const TEXTE_UNE_LIGNE_PASSES = 6;

function ajusterTexteUneLigne(el, maxRem, minRem) {
  if (!el) return;
  // On repart TOUJOURS de la taille de référence avant de mesurer : sinon
  // chaque appel rétrécirait un peu plus le texte, et après quelques passages
  // il finirait minuscule sans que rien ne l'explique.
  el.style.fontSize = maxRem + 'rem';
  // Élément masqué (panneau replié, écran d'un mode) : rien à mesurer, et une
  // largeur nulle donnerait un rapport absurde.
  const dispo = el.clientWidth;
  if (!(dispo > 0)) return;

  let taille = maxRem;
  for (let passe = 0; passe < TEXTE_UNE_LIGNE_PASSES; passe++) {
    const besoin = el.scrollWidth;  // largeur réelle du texte, sans retour à la ligne
    if (besoin <= dispo) return;    // ça tient : on s'arrête là
    if (taille <= minRem) return;   // plancher atteint : on ne descend pas plus bas
    taille = Math.max(minRem, taille * TEXTE_UNE_LIGNE_MARGE * dispo / besoin);
    el.style.fontSize = taille.toFixed(3) + 'rem';
  }
}

const HERO_CTA_TAILLE_MAX = 1;      // rem, la taille de référence, celle du CSS
// LE PLANCHER NE DOIT JAMAIS SE DÉCLENCHER EN USAGE RÉEL, et il a d'abord été
// réglé trop haut, ce qui a fait échouer la CI. La leçon vaut d'être écrite :
//
//   L'ENVIRONNEMENT DE DÉVELOPPEMENT NE CHARGE PAS LES POLICES GOOGLE (requête
//   sortante bloquée), la CI et la production SI. Les textes y sont donc rendus
//   avec une police de repli, dont les lettres n'ont pas la largeur de Poppins.
//   Toute valeur de largeur calibrée « au plus juste » sur des mesures locales
//   est donc fausse ailleurs, et c'est exactement ce qui est arrivé : le
//   plancher, calé à 0.58rem au pixel près, se déclenchait sur la CI et rognait
//   une phrase.
//
// D'où ce plancher volontairement BAS. Il n'existe que comme garde-fou absurde
// (quelqu'un ajoutant un jour une phrase de trois lignes), pas comme réglage
// esthétique : aucune des onze phrases actuelles ne l'atteint, quelle que soit
// la police. Le propriétaire a demandé UNE SEULE LIGNE quelle que soit la
// longueur du texte ; entre « toujours une ligne » et « jamais en dessous de
// telle taille », c'est la première qui a été demandée.
const HERO_CTA_TAILLE_MIN = 0.5;
const HERO_CTA_MARGE = 0.98;        // 2% de sécurité : les mesures sont
                                    // sous-pixelisées et arrondies, et il suffit
                                    // d'un pixel de trop pour repasser à la ligne

function ajusterHeroCta() {
  ajusterTexteUneLigne(document.getElementById('heroCtaLabel'),
    HERO_CTA_TAILLE_MAX, HERO_CTA_TAILLE_MIN);
}

// ── LES TITRES DES CARTES DE MODE, MÊME EXIGENCE ──
// Demande du propriétaire, capture à l'appui : les titres des cartes de
// l'accueil en majuscules, « mais surtout en sorte qu'ils tiennent sur une
// ligne ». Les majuscules élargissent le texte de 10 à 15 % : sans ajustement,
// « TRANSCRIRE OU TÉLÉCHARGER UNE VIDÉO » passerait à la ligne.
//
// LES ONZE CARTES EXISTENT EN DEUX EXEMPLAIRES, sur l'accueil et dans le
// panneau « Créer » : on les ajuste toutes, celles qui sont masquées ayant une
// largeur nulle et étant donc ignorées d'elles-mêmes. D'où le rappel à
// l'ouverture du panneau.
const MODE_TITRE_TAILLE_MAX = 1;
// Plancher baissé de 0.62 à 0.45 (passage de .mode-label à Poppins GRAS,
// retour propriétaire) : Poppins en graisse 700 est nettement plus large que
// Russo One à taille égale (mesuré, canvas.measureText : environ 19 % de
// plus que le texte courant). 0.62 se déclenchait alors sur le panneau
// « Créer » (largeur dispo la plus étroite des deux surfaces), CI démentie
// par tests/titres-des-modes-une-ligne.test.js, MÊME LEÇON que
// HERO_CTA_TAILLE_MIN plus haut : ne JAMAIS calibrer ce plancher sur
// l'environnement de développement, qui ne charge pas Poppins. Comme pour
// le bouton d'accueil, ce plancher n'est là que pour un cas absurde, aucune
// des onze phrases réelles ne devrait l'atteindre.
const MODE_TITRE_TAILLE_MIN = 0.45;

function ajusterTitresModes() {
  document.querySelectorAll('.mode-label').forEach(function (el) {
    ajusterTexteUneLigne(el, MODE_TITRE_TAILLE_MAX, MODE_TITRE_TAILLE_MIN);
  });
}

// ON OBSERVE LA LARGEUR PLUTÔT QUE DE COURIR APRÈS LES MOMENTS D'AFFICHAGE.
// Retour du propriétaire sur les cartes des Services annexes, et un défaut
// trouvé en le vérifiant : « Monter une vidéo » n'apparaît que pour un abonné,
// donc APRÈS le chargement, APRÈS l'ajustement initial, et son titre n'était
// jamais mesuré. Mesuré : à 360px, avec un titre long, il restait à 1rem et se
// faisait rogner.
//
// Brancher un appel de plus à cet endroit-là n'aurait réglé que ce cas. Il y en
// a d'autres, et il y en aura : révélation des modes, ouverture du panneau
// « Créer », apparition d'une carte réservée, rotation de l'écran, retour
// d'un écran de mode. Chaque fois qu'on oublie un de ces moments, un titre
// déborde en silence.
//
// Un titre a besoin d'être remesuré exactement quand sa LARGEUR change, et
// c'est précisément ce que ResizeObserver signale, y compris le passage de
// zéro (élément masqué) à sa vraie largeur. Une seule mécanique, aucun moment
// à ne pas oublier.
//
// PAS DE BOUCLE POSSIBLE : la largeur du titre est imposée par sa carte
// (min-width:0 et nowrap, voir css/style.css) ; changer sa taille de police
// modifie sa hauteur, jamais sa largeur. L'observateur ne se rappelle donc pas
// lui-même.
if (typeof ResizeObserver !== 'undefined') {
  const _observateurTitres = new ResizeObserver(function (entrees) {
    entrees.forEach(function (e) {
      ajusterTexteUneLigne(e.target, MODE_TITRE_TAILLE_MAX, MODE_TITRE_TAILLE_MIN);
    });
  });
  const observerTitresModes = function () {
    document.querySelectorAll('.mode-label').forEach(function (el) {
      _observateurTitres.observe(el);
    });
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', observerTitresModes);
  } else {
    observerTitresModes();
  }
}

// Les polices arrivent APRÈS le premier rendu : mesurer avant leur chargement
// donne la largeur d'une police de repli, donc une taille fausse, et le
// libellé resterait trop grand ou trop petit pour de bon.
if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
  document.fonts.ready.then(function () {
    ajusterHeroCta();
    ajusterTitresModes();
  }).catch(function () {});
}
// Rotation de l'écran, fenêtre redimensionnée : la place disponible change,
// la taille doit être recalculée depuis la référence.
if (typeof window !== 'undefined') {
  let _minuteurHeroCta = null;
  window.addEventListener('resize', function () {
    clearTimeout(_minuteurHeroCta);
    _minuteurHeroCta = setTimeout(function () {
      ajusterHeroCta();
      ajusterTitresModes();
    }, 120);
  });
}
function majHeroCta() {
  const lbl = document.getElementById('heroCtaLabel');
  if (!lbl) return;
  if (typeof unlocked !== 'undefined' && unlocked) {
    if (!_heroCtaPhraseAbonne) {
      _heroCtaPhraseAbonne = HERO_CTA_PHRASES_ABONNE[Math.floor(Math.random() * HERO_CTA_PHRASES_ABONNE.length)];
    }
    lbl.textContent = _heroCtaPhraseAbonne;
  } else {
    lbl.textContent = 'Commence gratuitement';
  }
  const free = document.getElementById('heroFree');
  if (free) {
    const dejaAbonne = typeof unlocked !== 'undefined' && unlocked;
    const maxGratuit = typeof MAX_FREE !== 'undefined' ? MAX_FREE : 5;
    free.textContent = dejaAbonne ? 'Aucun compte requis' : `Aucun compte requis • ${maxGratuit} générations offertes`;
  }
  // APRÈS avoir posé le texte, jamais avant : c'est le texte qui vient d'être
  // écrit qu'il faut mesurer.
  ajusterHeroCta();
}

function openModal() {
  // Fermer le paywall et le rappel s'ils sont ouverts (sinon ils masquent cette modal)
  const pw = document.getElementById('paywall');
  if (pw) pw.classList.remove('active');
  const rappel = document.getElementById('rappelOverlay');
  if (rappel) rappel.classList.remove('active');
  document.getElementById('modalOverlay').classList.add('active');
  setTimeout(() => document.getElementById('codeInput').focus(), 100);
}


// ── RÉVÉLATION AU DÉFILEMENT (page d'accueil) ──
// Ajoute .visible dès qu'un bloc .reveal/.reveal-left/.reveal-right entre
// dans l'écran (voir @media prefers-reduced-motion:no-preference,
// css/style.css, pour l'animation elle-même). Un seul observateur pour
// toute la page, jamais réinstallé. Si IntersectionObserver n'existe pas
// (très vieux navigateur), affiche tout immédiatement plutôt que de
// laisser des blocs invisibles sans jamais les révéler.
function initScrollReveal() {
  const els = document.querySelectorAll('.reveal, .reveal-left, .reveal-right');
  if (!els.length) return;
  if (!('IntersectionObserver' in window)) {
    els.forEach(el => el.classList.add('visible'));
    return;
  }
  const observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    });
    // Marge basse en pourcentage (et non 40 px) : avec 40 px, un bloc se
    // déclenchait alors qu'il touchait à peine le bord bas de l'écran, donc
    // l'animation était déjà finie quand l'oeil arrivait dessus, ce qui la
    // rendait invisible. En reculant le déclencheur à 14 % de la hauteur
    // d'écran, le mouvement se joue DANS l'écran, là où on le regarde.
  }, { threshold: 0.12, rootMargin: '0px 0px -14% 0px' });
  els.forEach(el => observer.observe(el));
}

// ── TICKER D'ACCUEIL, un mot à la fois ──
// Remplace l'ancienne bande défilante continue : un mot glisse d'un côté,
// tient 2s, ressort de l'autre (voir @keyframes tickerSweepLTR/RTL,
// css/style.css), la direction alterne à chaque mot. En mouvement réduit,
// l'animation CSS est coupée par le média query, donc `animationend` ne se
// déclenche jamais, ce qui figerait le mot sur le premier pour toujours,
// on bascule alors sur une simple alternance par minuterie, sans glissement.
// Fonctionnalités reprises mot pour mot des boutons du héro/pied de page
// (voir .mode-label et footer-link-btn, index.html) pour rester cohérent
// avec le wording déjà utilisé ailleurs sur la page.
const TICKER_MOTS = ['TikTok', 'Instagram Reels', 'YouTube Shorts', 'Facebook', 'Écris-moi un script', 'Trouve-moi des idées', 'Raconte-moi une histoire', 'Storyboard d\'un script', 'Crée-moi une série', 'Analyse mon compte TikTok', 'Analyse-moi une vidéo TikTok', 'Transcrire une vidéo TikTok', 'Télécharger une vidéo TikTok', 'Scripts viraux', 'Hooks irrésistibles', 'Contenu faceless', 'Finance', 'Bien-être', 'Business', 'Histoire', 'Géopolitique', 'Développement personnel'];
function initTicker() {
  const el = document.getElementById('tickerWord');
  if (!el) return;
  const reduit = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let i = 0;
  function motSuivant() {
    el.textContent = TICKER_MOTS[i % TICKER_MOTS.length];
    if (!reduit) {
      el.classList.remove('tk-ltr', 'tk-rtl');
      void el.offsetWidth; // force le navigateur à relire le style avant de rajouter la classe, sinon l'animation ne se relance pas au 2e mot
      el.classList.add(i % 2 === 0 ? 'tk-ltr' : 'tk-rtl');
    }
    i++;
  }
  if (reduit) {
    motSuivant();
    setInterval(motSuivant, 2000);
  } else {
    el.addEventListener('animationend', motSuivant);
    motSuivant();
  }
}

// ── BOUTON INTELLIGENT HAUT/BAS ──
// Descend en bas si on est en haut, remonte en haut si on est en bas.
function scrollSmart() {
  // Couper net toute inertie de scroll manuel en cours : on "fixe" la position
  // actuelle en instantané. Sans ça, sur mobile, le premier clic ne fait
  // qu'arrêter le mouvement du doigt et il faut recliquer.
  window.scrollTo({ top: window.scrollY, behavior: 'auto' });
  // Puis on lance le défilement automatique au tour de boucle suivant,
  // pour que le navigateur ait bien enregistré l'arrêt avant de repartir.
  const cible = (_scrollDir === 'down') ? document.body.scrollHeight : 0;
  requestAnimationFrame(() => {
    window.scrollTo({ top: cible, behavior: 'smooth' });
  });
}
// Garde l'ancien nom au cas où il est appelé ailleurs
function scrollToTop() { window.scrollTo({ top: 0, behavior: 'smooth' }); }

let _lastScrollY = 0;
let _scrollDir = 'down'; // sens courant du scroll
// Logo discret pendant le travail (retour propriétaire) : dès qu'on quitte le
// haut de page, le logo de la nav s'atténue (voir .logo, css/style.css), pour
// ne pas « pousser » la marque en continu pendant la lecture/écriture. Il
// reprend sa pleine présence au survol (CSS seul) ou en remontant en haut.
function majLogoNav() {
  document.body.classList.toggle('nav-scrolled', window.scrollY > 80);
}
function updateScrollBtn() {
  majLogoNav();
  majBoutonCreation();
  const btn = document.getElementById('scrollTopBtn');
  if (!btn) return;
  // La page est-elle assez longue pour scroller ?
  const scrollable = document.body.scrollHeight > window.innerHeight + 200;
  if (!scrollable) { btn.classList.remove('visible'); return; }

  btn.classList.add('visible');

  const y = window.scrollY;
  // Détecter le sens du scroll (avec un petit seuil pour éviter les micro-mouvements)
  if (y > _lastScrollY + 4) _scrollDir = 'down';
  else if (y < _lastScrollY - 4) _scrollDir = 'up';
  _lastScrollY = y;

  // La flèche suit le sens du scroll. Une icône SVG dessinée à la main
  // (pas un caractère "↓"/"↑") tournée à 180°, contrairement au glyphe
  // Unicode, son centrage dans le cercle reste identique sur tous les
  // navigateurs (le rendu de "↓" variait entre Safari iOS et Chrome).
  const icone = document.getElementById('scrollTopIcon');
  if (icone) icone.style.transform = (_scrollDir === 'down') ? '' : 'rotate(180deg)';
  // Petits bonds SEULEMENT vers le bas : la flèche invite alors à découvrir ce
  // qu'il y a plus loin. Vers le haut elle se fige, elle ne propose plus rien
  // (voir le commentaire de .invite, css/style.css). La classe porte sur le
  // bouton, jamais sur l'icône : celle-ci reçoit déjà une rotation en ligne
  // pour le sens « haut », et mélanger les deux transforms les ferait
  // s'écraser l'une l'autre.
  btn.classList.toggle('invite', _scrollDir === 'down');
  btn.setAttribute('title', (_scrollDir === 'down') ? 'Descendre en bas' : 'Remonter en haut');
}
window.addEventListener('scroll', updateScrollBtn);
window.addEventListener('resize', updateScrollBtn);

// ── BOUTON DE CRÉATION FLOTTANT (accueil uniquement) ──
// Retour propriétaire : un visiteur descendu bas dans la page d'accueil doit
// remonter TOUT en haut, puis appuyer sur "Commence gratuitement", avant de
// pouvoir générer quoi que ce soit. Deux étapes pour une intention immédiate.
// Ce bouton fait les deux d'un coup, comme le bouton de création de TikTok.
//
// Deux détails qui comptent :
//  - les modes sont MASQUÉS par défaut (#heroModes en display:none, révélés
//    par revelerModes()). Un bouton qui se contenterait de remonter en haut
//    déposerait donc le visiteur devant un hero sans aucun mode visible : il
//    faut révéler ET remonter, sinon le raccourci ne raccourcit rien.
//  - déplacement INSTANTANÉ, jamais un défilement animé : depuis le pied de
//    page, une animation fluide traverserait toute la page d'accueil. C'est
//    d'ailleurs déjà le choix de revelerModes() pour la même raison.
// Les boutons de mode sont CLONÉS depuis le hero, jamais recopiés à la main :
// une seule source de vérité, donc un mode ajouté ou renommé dans le hero
// apparaît automatiquement ici, avec son icône, son libellé, sa description,
// son badge et son onclick. Les identifiants sont retirés du clone : les
// garder créerait des doublons d'id dans la page (#auditModeBadge notamment)
// et getElementById renverrait l'un ou l'autre au hasard.
// Réponse mémorisée de aFaitAnalyseCompte() : elle coûte DEUX LECTURES
// RÉSEAU, et le panneau ne doit jamais attendre après elles (voir plus bas).
// Mémorisée seulement dans le sens "oui, l'analyse est faite" : ce sens-là ne
// redevient jamais faux, alors qu'un "non" mémorisé deviendrait faux dès que
// le créateur lance sa première analyse.
let _analyseCompteFaite = false;

function _remplirPanneauCreation(panneau) {
  const source = document.getElementById('heroModes');
  if (!panneau || !source) return;
  const clone = source.cloneNode(true);
  clone.removeAttribute('style'); // le hero le garde masqué, pas le panneau

  // Le badge "Commence ici" ne s'affiche que si l'analyse de compte n'a pas
  // encore été faite, exactement comme dans le hero (voir revelerModes).
  //
  // MAIS CE DÉTAIL NE DOIT JAMAIS RETARDER L'OUVERTURE. Cette vérification
  // coûte deux lectures réseau, et le panneau les ATTENDAIT : mesuré à
  // 1231 ms sur une lecture à 1,2 s, et le propriétaire voyait plusieurs
  // secondes sur son téléphone. Un panneau qui met deux secondes à répondre
  // à un appui passe pour cassé.
  //
  // Le badge part donc MASQUÉ, et n'apparaît qu'une fois la réponse revenue.
  // Le sens compte : un badge qui apparaît en retard se remarque à peine,
  // un badge qui disparaît sous les yeux donne l'impression d'un bug.
  const badge = clone.querySelector('#auditModeBadge');
  if (badge) {
    badge.style.display = 'none';
    if (!_analyseCompteFaite && typeof aFaitAnalyseCompte === 'function') {
      Promise.resolve()
        .then(aFaitAnalyseCompte)
        .then(faite => {
          if (faite) { _analyseCompteFaite = true; return; }
          // Le panneau a pu être refermé entre-temps : on ne réveille pas un
          // badge dans un panneau que le créateur ne regarde plus.
          if (panneauCreationOuvert() && badge.isConnected) badge.style.display = '';
        })
        .catch(() => {});
    }
  }

  clone.removeAttribute('id');
  clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));

  // Les boutons entrent en cascade alternée gauche/droite, exactement comme
  // dans le hero : c'est animerHeroModes qui la pose, depuis
  // ouvrirPanneauCreation, une fois le panneau réellement ouvert. On efface
  // ici tout `style.animation` recopié par le clone (cloneNode copie les
  // styles inline : si le hero avait déjà été animé, ses décalages arrivaient
  // tels quels dans le panneau) pour repartir d'une base propre.
  clone.querySelectorAll('.hero-mode-btn').forEach(b => { b.style.animation = ''; });

  panneau.innerHTML = '';
  panneau.appendChild(clone);
}

function panneauCreationOuvert() {
  const p = document.getElementById('creerPanneau');
  return !!p && p.classList.contains('ouvert');
}

// Hauteur RÉELLE de l'en-tête fixe, publiée en variable CSS. Mesurée plutôt
// que codée en dur : elle change entre mobile et bureau (padding différent),
// et une valeur figée finirait par laisser une bande vide ou, pire, par
// glisser le panneau sous l'en-tête, ce qu'on cherche justement à corriger.
function majHauteurEntete() {
  const nav = document.querySelector('nav');
  if (!nav) return;
  const h = Math.round(nav.getBoundingClientRect().height);
  if (h > 0) document.documentElement.style.setProperty('--nav-h', h + 'px');
}
window.addEventListener('resize', majHauteurEntete);
document.addEventListener('DOMContentLoaded', majHauteurEntete);

function ouvrirPanneauCreation() {
  const panneau = document.getElementById('creerPanneau');
  if (!panneau) return;
  // Le panneau contient un SECOND exemplaire des cartes de mode, replié
  // jusqu'ici donc de largeur nulle : leurs titres n'ont encore jamais pu être
  // mesurés. On les ajuste au tour de boucle suivant, une fois le panneau
  // réellement déplié : le mesurer dans la même frame donnerait encore zéro.
  setTimeout(ajusterTitresModes, 0);
  // Relue à chaque ouverture : la barre d'adresse d'un navigateur mobile
  // apparaît et disparaît au fil du défilement, la hauteur peut donc avoir
  // changé depuis la dernière mesure.
  majHauteurEntete();
  // Synchrone, donc le panneau part au doigt : plus aucune attente réseau
  // entre l'appui et le début du dépliage.
  _remplirPanneauCreation(panneau);
  panneau.setAttribute('aria-hidden', 'false');
  // Un tour de boucle avant d'ouvrir : sans ça, le navigateur peut appliquer
  // l'état final en même temps que l'insertion et sauter l'animation.
  // La cascade est lancée EN MÊME TEMPS que l'ouverture, pas à l'insertion :
  // sinon elle se jouerait pendant que le panneau est encore hors écran et le
  // créateur ne verrait que la fin. 0,10 s d'intervalle (le hero est à 0,08).
  requestAnimationFrame(() => {
    panneau.classList.add('ouvert');
    animerHeroModes(panneau.querySelector('.hero-modes'), 0.1);
  });
  document.body.classList.add('creer-ouvert');
  const btn = document.getElementById('creerBtn');
  if (btn) {
    btn.setAttribute('aria-expanded', 'true');
    btn.setAttribute('aria-label', 'Fermer le menu de création');
    btn.setAttribute('title', 'Fermer');
  }
}

function fermerPanneauCreation() {
  const panneau = document.getElementById('creerPanneau');
  if (panneau) {
    panneau.classList.remove('ouvert');
    panneau.setAttribute('aria-hidden', 'true');
  }
  document.body.classList.remove('creer-ouvert');
  const btn = document.getElementById('creerBtn');
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', 'Créer un contenu');
    btn.setAttribute('title', 'Créer un contenu');
  }
}

function basculerPanneauCreation() {
  if (panneauCreationOuvert()) fermerPanneauCreation();
  else ouvrirPanneauCreation();
}

// Choisir un mode emmène ailleurs : le panneau ne doit jamais rester déplié
// par-dessus l'écran suivant. L'écouteur est posé sur le conteneur (délégation)
// pour valoir aussi pour les boutons clonés à chaque ouverture.
document.addEventListener('click', function (e) {
  const panneau = document.getElementById('creerPanneau');
  if (!panneau || !panneau.classList.contains('ouvert')) return;
  if (e.target.closest && e.target.closest('#creerPanneau .hero-mode-btn')) fermerPanneauCreation();
});
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && panneauCreationOuvert()) fermerPanneauCreation();
});

// Visible sur la page d'accueil ET dans tous les modes.
//
// Sur l'ACCUEIL, seulement une fois le hero dépassé : tant que les modes sont
// déjà à l'écran, un raccourci vers les modes n'aurait aucun sens.
//
// DANS LES MODES, toujours. Retour du propriétaire : quand on entre dans un
// mode puis qu'on change d'avis, il fallait ressortir de l'écran et remonter
// jusqu'aux modes pour en choisir un autre. Le bouton supprime tout ce
// détour. Ma restriction initiale à l'accueil était trop prudente : choisir un
// mode depuis le panneau passe exactement par le même chemin que depuis
// l'accueil (chooseMode empile la navigation puis bascule d'écran), donc le
// "← Retour" reste cohérent, et un résultat déjà affiché n'est jamais perdu,
// il est enregistré dans l'historique.
//
// LA SEULE VRAIE PRÉCAUTION, elle, est conservée : le bouton disparaît pendant
// qu'une génération tourne. Là, partir ailleurs abandonnerait un travail en
// cours qui, lui, n'est enregistré nulle part.
function majBoutonCreation() {
  const btn = document.getElementById('creerBtn');
  if (!btn) return;
  const accueil = document.getElementById('homePage');
  const surAccueil = !!accueil && accueil.style.display !== 'none';
  // RÈGLE RESSERRÉE. Avant : sur l'accueil, le bouton n'apparaissait qu'une
  // fois le hero ENTIÈREMENT dépassé. Retour du propriétaire : « un
  // utilisateur déjà habitué à l'app veut commencer à créer sans avoir à
  // scroller pour tomber sur le bouton, ça crée de la friction ». Il a
  // raison, et c'était pire que ça : mesuré en navigateur, le bouton
  // "Commence gratuitement" du hero est lui-même HORS ÉCRAN à l'arrivée sur
  // un iPhone 14 comme sur un Android compact. Un créateur qui ouvrait
  // l'app n'avait donc AUCUN point d'entrée visible vers la création.
  //
  // L'intention d'origine reste valable, mais elle était trop large : ne pas
  // proposer un raccourci vers les modes quand les modes sont DÉJÀ à
  // l'écran. On teste donc exactement ça, et rien de plus.
  const modes = document.getElementById('heroModes');
  const modesDeplies = !!modes && modes.style.display !== 'none';
  let modesALEcran = false;
  if (modesDeplies) {
    const r = modes.getBoundingClientRect();
    modesALEcran = r.bottom > 80 && r.top < window.innerHeight - 60;
  }
  const overlay = document.getElementById('genOverlay');
  const generationEnCours = !!overlay && overlay.classList.contains('active');
  const doitEtreVisible = !generationEnCours && (surAccueil ? !modesALEcran : true);
  btn.classList.toggle('visible', doitEtreVisible);
  // Fondu bas (voir body.creer-visible::after, css/style.css). Un bouton fixe
  // survole forcément le contenu : sur l'accueil au repos, il tombait pile
  // sur la carte du compteur de générations et la tranchait. Déplacer les
  // éléments s'est révélé pire (le bouton se posait alors sur le texte du
  // sous-titre), donc on ne déplace rien : le bas de l'écran s'assombrit en
  // dégradé, le contenu s'y efface au lieu d'être coupé net, et les boutons
  // flottants ont une base lisible. Posé UNIQUEMENT quand le bouton est là.
  document.body.classList.toggle('creer-visible', doitEtreVisible);
  // Le bouton disparaît (changement d'écran, remontée en haut) : son panneau
  // n'a plus rien à quoi se rattacher et resterait déplié par-dessus la page.
  if (!doitEtreVisible && typeof panneauCreationOuvert === 'function' && panneauCreationOuvert()) {
    fermerPanneauCreation();
  }
}
// Aucun écouteur dédié : updateScrollBtn est déjà branché sur scroll et
// resize, ET rappelé après chaque changement d'écran (voir ses appels dans
// js/app.js, js/generation.js, js/storyboard-seul.js). Se greffer dessus
// garantit que ce bouton se met à jour exactement aux mêmes moments, sans
// dupliquer d'écouteurs ni oublier un point d'entrée.

// ── MENU LATÉRAL (SIDEBAR) ──
// L'icône du bouton reflète l'état : panneau gauche plein quand le menu est
// fermé, panneau creux (juste le contour) une fois ouvert. Mise à jour ici,
// dans openSidebar/closeSidebar directement, pour rester juste peu importe
// le déclencheur (bouton, overlay, ✕ dans le menu, sidebarGo).
function majMenuToggleIcon(ouvert) {
  const fill = document.getElementById('menuToggleFill');
  const btn = document.getElementById('menuToggleBtn');
  if (fill) fill.style.display = ouvert ? 'none' : '';
  if (btn) btn.setAttribute('aria-label', ouvert ? 'Fermer le menu' : 'Ouvrir le menu');
}
function openSidebar() {
  // Filet de sécurité : renderGenCounter rafraîchit déjà le bloc compte à
  // chaque changement de statut, mais le menu peut s'ouvrir sur un écran qui
  // n'a pas de compteur, et on ne veut jamais y lire un plan périmé.
  if (typeof majBlocCompteSidebar === 'function') majBlocCompteSidebar();
  document.getElementById('sidebar').classList.add('active');
  document.getElementById('sidebarOverlay').classList.add('active');
  majMenuToggleIcon(true);
}
function closeSidebar() {
  document.getElementById('sidebar').classList.remove('active');
  document.getElementById('sidebarOverlay').classList.remove('active');
  // Un code révélé ne survit pas à la fermeture : sinon il resterait en clair
  // à la prochaine ouverture et le masquage ne protégerait plus rien.
  if (typeof remasquerCodeSidebar === 'function') remasquerCodeSidebar();
  majMenuToggleIcon(false);
}
function toggleSidebar() {
  const sidebar = document.getElementById('sidebar');
  if (sidebar && sidebar.classList.contains('active')) closeSidebar();
  else openSidebar();
}
function sidebarGo(action) {
  closeSidebar();
  if (action === 'history') { openHistory(); }
  else if (action === 'admin') { ouvrirTableauDeBord(); }
  else if (action === 'code') { openModal(); }
  else if (action === 'storyboardSeul') { if (typeof openStoryboardSeul === 'function') openStoryboardSeul(); }
  else if (action === 'subscribe') {
    // Ouvre le pop-up de choix des plans (Creator / Pro) ; l'utilisateur
    // choisit son plan avant d'être redirigé vers WhatsApp.
    if (typeof openPlans === 'function') openPlans('abonnement');
  }
}
// "Changer de code d'accès" (panneau latéral, visible uniquement pour un
// abonné) : ouvre la même fenêtre de saisie que "J'ai un code" (verifyCode(),
// js/auth.js, recharge systématiquement la page à la validation, quel que
// soit le point d'entrée).
function changerCodeAcces() {
  closeSidebar();
  openModal();
}

function seDeconnecter() {
  unlocked = false;
  localStorage.setItem('scriptura_unlocked', 'false');
  localStorage.removeItem('scriptura_code');
  localStorage.removeItem('scriptura_expire');
  localStorage.removeItem('scriptura_is_admin');
  localStorage.removeItem('scriptura_illimite');
  localStorage.removeItem('scriptura_plan'); // retour audit : orphelin sinon, source de confusion en débogage
  document.body.classList.remove('is-unlocked');
  closeSidebar();
  location.reload();
}


// ── BARRES DE PROGRESSION : LE 100 % PASSE EN ÉMERAUDE ──
//
// Doctrine de la palette (voir --emerald, css/style.css) : le doré dit "ce
// que tu peux faire", l'émeraude dit "c'est fait". Une barre qui atteint
// 100 % est le cas le plus fréquent de "c'est fait" dans toute l'app : chaque
// script, chaque storyboard, chaque épisode de série, chaque voix off, chaque
// montage s'y termine.
//
// POURQUOI UN OBSERVATEUR plutôt que d'ajouter la classe dans le code qui
// pilote chaque barre : ces barres sont pilotées depuis DOUZE endroits
// différents (js/generation.js, js/montage.js, js/montage-manuel.js,
// js/serie.js, js/storyboard.js, js/storyboard-seul.js, js/storytelling.js,
// js/tiktok-outils.js), chacun avec sa propre variante de "fill.style.width
// = p + '%'". Les modifier tous, c'était douze occasions de casser une
// progression qui marche, pour une couleur. Ici, une seule surveillance
// couvre les douze, y compris les barres qui n'existent pas encore et celles
// qu'on ajoutera demain.
//
// Coût : le filtre ne regarde que l'attribut style, et sort immédiatement si
// l'élément touché n'est pas un remplissage de barre. Même pratique que
// l'observateur déjà en place plus haut pour les menus maison.
function marquerBarreTerminee(fill) {
  if (!fill || !fill.classList || !fill.classList.contains('sb-progress-bar-fill')) return;
  // On lit la largeur DEMANDÉE (style en ligne), pas la largeur calculée :
  // pendant la transition CSS, la seconde n'a pas encore atteint 100 %.
  const largeur = parseFloat(fill.style.width);
  fill.classList.toggle('termine', largeur >= 100);
  // Depuis que la barre défile au lieu de se remplir, c'est la PISTE qui
  // porte la couleur de fin : le remplissage, lui, n'est plus affiché. Les
  // treize appelants continuent de lui écrire une largeur, et c'est toujours
  // elle qui fait foi, donc rien à changer de leur côté.
  const piste = fill.parentElement;
  if (piste && piste.classList && piste.classList.contains('sb-progress-bar-track')) {
    piste.classList.toggle('termine', largeur >= 100);
  }
  // Et sur la barre entière, pour que l'ANNEAU du cercle s'arrête lui aussi :
  // un anneau qui tourne encore à côté d'une barre verte dirait le contraire
  // de ce qui vient de se passer.
  const barre = fill.closest && fill.closest('.sb-progress-bar');
  if (barre) barre.classList.toggle('termine', largeur >= 100);
  // Le POURCENTAGE affiché à côté n'est volontairement pas touché : il reste
  // doré. Retour du propriétaire, « côté score et pourcentage, remets le
  // doré » : l'émeraude porte mal les chiffres, elle est faite pour le fil de
  // la barre, pas pour la typographie qui l'accompagne.
}

function surveillerBarresProgression() {
  if (typeof MutationObserver !== 'function') return;
  const obs = new MutationObserver(function (mutations) {
    mutations.forEach(function (m) { marquerBarreTerminee(m.target); });
  });
  obs.observe(document.body, { attributes: true, attributeFilter: ['style'], subtree: true });
  // Les barres déjà à 100 % au moment où cette surveillance démarre (rare,
  // mais une réouverture depuis l'historique peut en produire).
  document.querySelectorAll('.sb-progress-bar-fill').forEach(marquerBarreTerminee);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', surveillerBarresProgression);
} else {
  surveillerBarresProgression();
}
