// ═══════════════════════════════════════════════════════════
//  MODE « TENDANCES » (benchmark d'une niche TikTok entière, Pro uniquement)
//  L'utilisateur indique une niche (mot-clé). Le serveur (api/tendances.js)
//  cherche les vidéos qui cartonnent dessus, les transcrit, puis en tire un
//  rapport : vues/likes médians, engagement, momentum, top créateurs,
//  registre de langage et patterns de rétention. Trop lourd pour une seule
//  requête serverless (voir api/tendances.js) : le job avance PAR ÉTAPES,
//  le navigateur rappelle action=avancer en boucle jusqu'à statut='termine'.
// ═══════════════════════════════════════════════════════════

let _tendancesResultat = null; // dernier rapport affiché (réouverture depuis l'historique)

function tendancesEsc(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Ouvre le mode depuis l'accueil. Contrairement au diagnostic sommaire
// (ouvert à tous, gate seulement sur l'analyse détaillée), Tendances n'a
// AUCUN palier gratuit : le gate se fait ici, à l'entrée, comme pour
// « Crée-moi une série » (voir chooseMode, js/serie.js), pas au clic sur
// "Analyser" — inutile de laisser un non-Pro remplir un formulaire qu'il
// ne pourra jamais soumettre.
async function ouvrirTendances() {
  if (typeof pushNav === 'function') pushNav();
  masquerTousLesEcrans();
  const droit = await droitAnalyseTendances();
  if (!droit.ok) {
    document.getElementById('homePage').style.display = 'block';
    if (droit.raison === 'expire') { gererAbonnementExpire(); return; }
    openPlans('decouverte-tendances');
    return;
  }
  resetTendances();
  document.getElementById('tendancesFlow').style.display = 'block';
  window.scrollTo({ top: 0, behavior: 'auto' });
}

// Deux façons d'indiquer sa niche (retour du propriétaire) : la saisie
// libre reste la plus rapide pour qui sait déjà ce qu'il veut, la liste
// déroulante (même taxonomie que le diagnostic TikTok, #auditNiche) évite
// la faute de frappe ou la niche trop vague pour qui hésite.
function choisirModeNicheTendances(estSaisie) {
  const bSaisie = document.getElementById('tendancesModeSaisieBtn');
  const bListe = document.getElementById('tendancesModeListeBtn');
  const champSaisie = document.getElementById('tendancesChampSaisie');
  const champListe = document.getElementById('tendancesChampListe');
  if (bSaisie) bSaisie.classList.toggle('actif', !!estSaisie);
  if (bListe) bListe.classList.toggle('actif', !estSaisie);
  if (champSaisie) champSaisie.style.display = estSaisie ? '' : 'none';
  if (champListe) champListe.style.display = estSaisie ? 'none' : '';
}

function resetTendances() {
  const input = document.getElementById('tendancesInput');
  if (input) input.value = '';
  const select = document.getElementById('tendancesSelect');
  if (select) select.value = '';
  const zoneInput = document.getElementById('tendancesZoneInput');
  if (zoneInput) zoneInput.value = '';
  choisirModeNicheTendances(true);
  const err = document.getElementById('tendancesError');
  if (err) err.style.display = 'none';
  const intro = document.getElementById('tendancesIntro');
  if (intro) intro.style.display = '';
  const form = document.getElementById('tendancesForm');
  if (form) form.style.display = '';
  const loading = document.getElementById('tendancesLoading');
  if (loading) loading.style.display = 'none';
  const res = document.getElementById('tendancesResults');
  if (res) { res.style.display = 'none'; res.innerHTML = ''; }
}

// Depuis le résultat, relancer une nouvelle analyse (retombera naturellement
// sur QUOTA_ATTEINT côté serveur si le mois est déjà consommé).
function relancerTendances() {
  resetTendances();
  const input = document.getElementById('tendancesInput');
  if (input) input.focus();
}

function _tendancesMajProgres(pct, statut) {
  const pctEl = document.getElementById('tendancesLoadingPct');
  const barEl = document.getElementById('tendancesLoadingBar');
  const statutEl = document.getElementById('tendancesLoadingStatus');
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  if (pctEl) pctEl.textContent = p + '%';
  if (barEl) barEl.style.width = p + '%';
  if (statutEl && statut) statutEl.textContent = statut;
}

// Parse une réponse d'erreur 403 du serveur (ACCES_REFUSE / QUOTA_ATTEINT),
// même mécanique que les autres modes (voir _outilsGererErreurReponse,
// js/tiktok-outils.js).
// Lit une réponse /api/tendances en JSON de façon sûre : une panne serveur
// (500, timeout Vercel, erreur réseau intermédiaire) peut renvoyer une page
// HTML ou un corps vide plutôt qu'un JSON valide, et r.json() lève alors une
// erreur de parsing brute ("Unexpected token <...") qui remontait telle
// quelle jusqu'à l'utilisateur. On récupère systématiquement ce cas avec un
// message clair, pour tout statut non-ok (pas seulement 403).
async function _tendancesLireReponse(r) {
  let payload = null;
  try { payload = await r.json(); } catch (e) {}
  if (!r.ok) throw new Error((payload && payload.error && payload.error.message) || 'Erreur serveur.');
  if (!payload) throw new Error('Réponse invalide du serveur, réessaie.');
  return payload;
}

async function lancerTendances() {
  const err = document.getElementById('tendancesError');
  const btn = document.getElementById('tendancesGoBtn');
  err.style.display = 'none';

  // Saisie libre OU liste déroulante, selon le mode actif (voir
  // choisirModeNicheTendances) : la liste prime si elle est ouverte ET
  // remplie (l'utilisateur y a explicitement choisi une niche), sinon on
  // retombe sur le champ de saisie.
  const champListeVisible = document.getElementById('tendancesChampListe').style.display !== 'none';
  const valeurSelect = (document.getElementById('tendancesSelect').value || '').trim();
  const niche = champListeVisible && valeurSelect
    ? valeurSelect
    : (document.getElementById('tendancesInput').value || '').trim();
  if (!niche) {
    err.textContent = champListeVisible
      ? 'Choisis ta niche dans la liste.'
      : 'Indique ta niche (ex. « cuisine », « fitness », « business »).';
    err.style.display = 'block';
    return;
  }
  // Facultative (retour du propriétaire) : "monde entier", "Europe",
  // "Afrique", "Côte d'Ivoire"… ajoutée au mot-clé de recherche côté
  // serveur (voir motRechercheAvecZone, api/tendances.js), pas juste
  // décorative.
  const zone = (document.getElementById('tendancesZoneInput').value || '').trim();

  // Le gate Pro/quota a déjà été vérifié à l'ouverture de l'écran (voir
  // ouvrirTendances) : ici on ne fait plus que lancer, la vraie décision
  // reste de toute façon côté serveur (verifierQuota, api/_lib/acces.js),
  // qui n'a aucun repli jeton pour ce mode.
  const code_acces = localStorage.getItem('scriptura_code') || null;
  btn.disabled = true;
  const intro = document.getElementById('tendancesIntro');
  if (intro) intro.style.display = 'none';
  document.getElementById('tendancesForm').style.display = 'none';
  const loading = document.getElementById('tendancesLoading');
  loading.style.display = 'block';
  document.getElementById('tendancesLoadingSub').textContent = 'Recherche des vidéos qui cartonnent sur « ' + niche + ' »' + (zone ? ' · ' + zone : '') + '…';
  _tendancesMajProgres(0, 'On cherche les vidéos de ta niche…');
  window.scrollTo({ top: 0, behavior: 'auto' });

  try {
    const r1 = await fetch('/api/tendances', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'lancer', niche, zone, code_acces })
    });
    const j1 = await _tendancesLireReponse(r1);
    if (!j1.ok) {
      if (j1.raison === 'recherche_indisponible') {
        // Panne de notre côté, pas un souci de niche. Le détail technique
        // reste dans la console (et les journaux serveur) : le créateur n'a
        // rien à en faire, et son analyse du mois n'est pas décomptée.
        try { console.warn('[tendances] recherche indisponible, statut ' + j1.statut); } catch (e2) {}
        throw new Error("La recherche TikTok ne répond pas pour le moment. Réessaie dans quelques minutes, ton analyse du mois n'est pas décomptée");
      }
      if (j1.raison === 'pas_assez_de_videos') {
        const n = j1.trouvees || 0;
        const trouve = n === 0 ? 'Aucune vidéo récente trouvée' : (n === 1 ? 'Une seule vidéo récente trouvée' : 'Seulement ' + n + ' vidéos récentes trouvées');
        throw new Error(zone
          ? trouve + ' pour « ' + niche + ' » en « ' + zone + ' ». Essaie sans zone, ou avec « Monde entier », ton analyse du mois n\'est pas décomptée'
          : trouve + ' pour « ' + niche + ' ». Essaie une niche un peu plus large, ton analyse du mois n\'est pas décomptée');
      }
      throw new Error((j1.error && j1.error.message) || "Impossible de lancer l'analyse.");
    }

    const id = j1.id, total = j1.total || 0;
    _tendancesMajProgres(5, total + ' vidéos trouvées, transcription en cours…');

    let statut = 'en_cours', resultat = null;
    while (statut === 'en_cours') {
      // L'utilisateur a quitté l'écran (retour, autre mode…) : on arrête la
      // boucle silencieusement, le job reste "en_cours" côté Supabase sans
      // gêner personne (jamais repris, jamais bloquant pour une prochaine analyse).
      const ecran = document.getElementById('tendancesFlow');
      if (!ecran || ecran.style.display === 'none') return;

      // Filet de sécurité (retour terrain, 27/09 : une analyse restait
      // figée sans AUCUNE erreur affichée, un appel resté sans réponse -
      // voir TIMEOUT_VERROU_MS, api/tendances.js, pour la cause racine
      // déjà corrigée). Un peu au-dessus de maxDuration côté serveur
      // (300s, vercel.json) : n'interrompt jamais un appel légitime en
      // train de vraiment travailler, seulement un appel qui ne
      // répondrait jamais.
      const ctrl = new AbortController();
      const minuteur = setTimeout(() => ctrl.abort(), 320000);
      let r2;
      try {
        r2 = await fetch('/api/tendances', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'avancer', id, code_acces }),
          signal: ctrl.signal
        });
      } catch (e) {
        throw new Error(e.name === 'AbortError' ? 'La transcription met anormalement longtemps, réessaie.' : (e.message || 'Erreur réseau pendant la transcription.'));
      } finally {
        clearTimeout(minuteur);
      }
      const j2 = await _tendancesLireReponse(r2);
      if (!j2.ok) throw new Error((j2.error && j2.error.message) || 'Erreur pendant la transcription.');
      statut = j2.statut;
      resultat = j2.resultat;
      // Retour terrain (27/09) : une connexion mobile instable peut faire
      // se chevaucher deux requêtes pour le même job (retransmission,
      // changement de réseau…) - le serveur les détecte alors comme
      // "déjà en cours" (dejaEnCours, voir avancer(), api/tendances.js) et
      // ne fait rien. Sans pause ici, la boucle rappelait aussitôt, pouvant
      // épuiser le plafond journalier de l'analyse sur des appels qui
      // n'avançaient rien - une petite pause laisse le temps au traitement
      // réel de se terminer avant de redemander.
      if (j2.dejaEnCours) await new Promise(r => setTimeout(r, 1500));
      const traitees = j2.traitees || 0, tot = j2.total || total || 1;
      _tendancesMajProgres(5 + (traitees / tot) * 90, traitees + ' / ' + tot + ' vidéos transcrites…');
    }

    if (statut === 'echec' || !resultat) {
      // La panne est désormais journalisée côté serveur (voir avancer(),
      // api/tendances.js), consultable au Tableau de bord. Le message reste
      // honnête sur la cause (problème technique, pas une limite atteinte
      // par l'utilisateur) plutôt que de sembler l'en tenir responsable.
      throw new Error("Un problème technique a empêché la synthèse de se terminer. Ton analyse de ce mois-ci est malheureusement déjà consommée ; contacte-nous si ça se reproduit.");
    }

    _tendancesMajProgres(100, 'Terminé.');
    _tendancesResultat = resultat;

    // Tendances n'est jamais accessible sans abonnement Pro, rien à décompter pour un non-abonné.
    saveGeneration('tendances', 'Tendances · ' + (resultat.niche || niche), { niche: resultat.niche || niche, resultat });
    if (typeof updateQuotaJour === 'function') updateQuotaJour();

    if (typeof pushNav === 'function') pushNav();
    afficherTendancesResultat(resultat);

  } catch (e) {
    if (intro) intro.style.display = '';
    document.getElementById('tendancesForm').style.display = '';
    loading.style.display = 'none';
    // Pas de point ajouté à l'aveugle : un message qui finit déjà par une
    // ponctuation donnait « large.. » à l'écran.
    const msg = String(e.message || 'réessaie').trim();
    err.textContent = 'Erreur : ' + msg + (/[.!?…]$/.test(msg) ? '' : '.');
    err.style.display = 'block';
  } finally {
    btn.disabled = false;
  }
}

function _fmtTendancesMomentum(m) {
  if (m == null) return { texte: 'Non mesurable sur cet échantillon', classe: 'ds-tag' };
  const val = String(m).replace('.', ',');
  if (m >= 1.15) return { texte: 'En accélération (×' + val + ' vs il y a 30-180j)', classe: 'ds-tag-ok' };
  if (m <= 0.85) return { texte: 'En ralentissement (×' + val + ' vs il y a 30-180j)', classe: 'ds-tag' };
  return { texte: 'Stable (×' + val + ' vs il y a 30-180j)', classe: 'ds-tag' };
}

// Rendu du rapport (nouvelle analyse OU réouverture depuis l'historique).
function afficherTendancesResultat(d) {
  const res = document.getElementById('tendancesResults');
  if (!res || !d) return;
  _tendancesResultat = d;
  const intro = document.getElementById('tendancesIntro');
  if (intro) intro.style.display = 'none';
  const form = document.getElementById('tendancesForm');
  if (form) form.style.display = 'none';
  const loading = document.getElementById('tendancesLoading');
  if (loading) loading.style.display = 'none';

  const niche = d.niche || '';
  const zone = d.zone || '';
  const createurs = Array.isArray(d.topCreateurs) ? d.topCreateurs.slice(0, 10) : [];
  const patterns = Array.isArray(d.patterns_retention) ? d.patterns_retention.filter(Boolean) : [];
  const momentum = _fmtTendancesMomentum(d.momentum);

  const enteteHtml = `
    <div class="ideas-header" style="margin-bottom:0">
      <div class="ideas-eyebrow">Benchmark · ${tendancesEsc(niche)}${zone ? ' · ' + tendancesEsc(zone) : ''}</div>
      <h2 class="ideas-title" style="font-size:1.5rem">Ce qui cartonne<br/><strong>sur « ${tendancesEsc(niche)} »${zone ? ` (${tendancesEsc(zone)})` : ''}.</strong></h2>
      ${d.echantillon ? `<p class="ideas-sub">Basé sur ${d.echantillon} vidéos des 180 derniers jours${d.transcrites ? `, dont ${d.transcrites} transcrites` : ''}.</p>` : ''}
    </div>`;

  const vueEnsembleHtml = `
    <div class="score-card">
      <div class="audit-section-label">Vue d'ensemble</div>
      <div class="ds-stats-row" style="margin-top:16px">
        ${d.vuesMedianes != null ? `<div class="ds-stat-item">${ICO('eye')}<span class="ds-stat-num">${formaterNombre(d.vuesMedianes)}</span><span class="ds-stat-label">Vues médianes</span></div>` : ''}
        ${d.likesMedianes != null ? `<div class="ds-stat-item">${ICO('heart')}<span class="ds-stat-num">${formaterNombre(d.likesMedianes)}</span><span class="ds-stat-label">J'aime médians</span></div>` : ''}
        ${d.engagementMoyen != null ? `<div class="ds-stat-item">${ICO('bolt')}<span class="ds-stat-num">${String(d.engagementMoyen).replace('.', ',')}%</span><span class="ds-stat-label">Engagement moyen</span></div>` : ''}
      </div>
      <div class="ds-sante-row"><span class="ds-tag ${momentum.classe}">${ICO('trend')} ${tendancesEsc(momentum.texte)}</span></div>
    </div>`;

  // Même carte "source" que la transcription TikTok (voir
  // afficherResultatTranscription, js/tiktok-outils.js) : vraie photo de
  // profil (repli sur l'initiale si le lien CDN a expiré, voir
  // outils-source-avatar-img) + nom + abonnés en tête. Le corps de la carte
  // porte la vidéo la plus performante de CE créateur dans l'échantillon
  // (retour du propriétaire : le nom seul ne dit pas QUELLE vidéo aller
  // voir) : sa description, ses stats (mêmes icônes que la transcription/le
  // téléchargement) et un lien direct vers la vidéo, tout en bas de la carte.
  const createursHtml = createurs.length ? `
    <div class="score-card">
      <div class="audit-section-label">Top créateurs de ta niche</div>
      <ul class="viral-list" style="margin-top:14px">
        ${createurs.map((c, i) => {
          const nom = c.nickname || (c.uniqueId ? '@' + c.uniqueId : 'Créateur');
          const initiale = (c.nickname || c.uniqueId || 'C').trim().charAt(0).toUpperCase();
          const avatarImg = c.avatarUrl
            ? `<img class="outils-source-avatar-img" src="${tendancesEsc(c.avatarUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"/>`
            : '';
          const mv = c.meilleureVideo;
          const descCourte = mv && mv.desc ? (mv.desc.length > 90 ? mv.desc.slice(0, 90) + '…' : mv.desc) : '';
          const statsHtml = mv ? `
            <div class="ds-stats-row" style="justify-content:flex-start;margin:10px 0 0">
              ${mv.vues != null ? `<div class="ds-stat-item">${ICO('eye')}<span class="ds-stat-num">${formaterNombre(mv.vues)}</span></div>` : ''}
              ${mv.likes != null ? `<div class="ds-stat-item">${ICO('heart')}<span class="ds-stat-num">${formaterNombre(mv.likes)}</span></div>` : ''}
              ${mv.commentaires != null ? `<div class="ds-stat-item">${ICO('comment')}<span class="ds-stat-num">${formaterNombre(mv.commentaires)}</span></div>` : ''}
              ${mv.partages != null ? `<div class="ds-stat-item">${ICO('share')}<span class="ds-stat-num">${formaterNombre(mv.partages)}</span></div>` : ''}
            </div>` : '';
          return `<li>
            <div class="outils-source-head">
              <div class="outils-source-avatar">${tendancesEsc(initiale)}${avatarImg}</div>
              <div class="outils-source-id">
                <div class="outils-source-nom">${tendancesEsc(nom)}</div>
                <div class="outils-source-handle">${c.uniqueId && c.nickname ? '@' + tendancesEsc(c.uniqueId) : ''}${c.followerCount != null ? (c.uniqueId && c.nickname ? ' · ' : '') + formaterNombre(c.followerCount) + ' abonnés' : ''}</div>
              </div>
              <div class="outils-source-date">#${i + 1}</div>
            </div>
            ${descCourte ? `<p class="outils-source-desc">« ${tendancesEsc(descCourte)} »</p>` : ''}
            ${statsHtml}
            ${mv && mv.lien ? `<a class="outils-source-lien" href="${tendancesEsc(mv.lien)}" target="_blank" rel="noopener noreferrer">${ICO('link')}Voir cette vidéo</a>` : ''}
          </li>`;
        }).join('')}
      </ul>
    </div>` : '';

  const qualitatifHtml = (d.registre || d.duree_optimale || patterns.length) ? `
    <div class="score-card">
      <div class="audit-section-label">Ce qui revient, vidéo après vidéo</div>
      ${d.registre ? `<p class="audit-diag-constat" style="margin-top:16px">${tendancesEsc(d.registre)}</p>` : ''}
      ${d.duree_optimale ? `<div class="ds-sante-row" style="margin:8px 0 4px"><span class="ds-tag">${ICO('clock')} Durée optimale observée : ${tendancesEsc(d.duree_optimale)}</span></div>` : ''}
      ${patterns.length ? `<ul class="ds-niche-analyse" style="margin-top:12px">${patterns.map(p => `<li>${tendancesEsc(p)}</li>`).join('')}</ul>` : ''}
    </div>` : `
    <div class="score-card">
      <div class="audit-section-label">Ce qui revient, vidéo après vidéo</div>
      <p class="audit-diag-interp" style="margin-top:16px">Pas assez de vidéos transcrites avec succès cette fois pour une lecture qualitative fiable. Les chiffres ci-dessus (vues, engagement, top créateurs) restent valables.</p>
    </div>`;

  res.innerHTML = `
    ${enteteHtml}
    ${vueEnsembleHtml}
    ${createursHtml}
    ${qualitatifHtml}
    <button class="btn-storyboard" style="width:100%;justify-content:center;margin-top:12px" onclick="relancerTendances()">Nouvelle analyse</button>`;

  res.style.display = 'block';
  res.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
