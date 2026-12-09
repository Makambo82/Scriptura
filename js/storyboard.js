// ═══════════════════════════════════════════════════════════
//  MOTEUR DE DÉCOUPAGE PAR IMAGE MENTALE
//  Règle : UN STORYBOARD = UNE SEULE IMAGE MENTALE.
//  Question centrale : « un seul visuel peut-il représenter ce passage ? »
//  Priorités : 1) image mentale 2) scène 3) idée 4) révélation
//              5) émotion 6) durée (EN DERNIER, simple ajustement)
// ═══════════════════════════════════════════════════════════

const MOTS_PAR_SEC = 2.8;   // rythme de narration posée
const DUREE_MIN = 2;        // un plan plus court n'est pas filmable (sauf effet)

// ── PLAFOND DE DURÉE D'UN PLAN, EN SECONDES RÉELLEMENT PARLÉES ──
// Retour d'un vrai utilisateur, confirmé par le propriétaire : « les plans par
// image sont trop longs ».
//
// DEUX DÉFAUTS SE CUMULAIENT, et il a fallu les mesurer pour les voir :
//
// 1. LE PLAFOND ÉTAIT MESURÉ AVEC LE MAUVAIS RYTHME. Il utilisait
//    MOTS_PAR_SEC (2,8), un seuil de découpage, alors que la voix off réelle
//    parle à MOTS_PAR_SEC_PARLE (2,5). Les estimations étaient donc 12 % trop
//    optimistes : un plafond affiché à « 7 s » laissait passer des plans de
//    7,8 s. Il est désormais compté en secondes RÉELLES, celles que le
//    spectateur vit.
//
// 2. ÉCRIRE COURT NE SUFFIT PAS. Le découpeur REGROUPE les phrases courtes
//    jusqu'à son plafond : mesuré sur un script à 7 mots de moyenne par
//    phrase, il produisait quand même un plan de 8,8 s. Le problème n'était
//    donc pas seulement dans le texte généré, il était ici. C'est ce qui a
//    conduit à la règle « une phrase = un plan », plus bas.
//
// L'AMPLEUR RÉELLE, mesurée après coup sur la version en ligne (cf68abb) et
// notée ici parce que je l'avais d'abord sous-estimée en comparant deux
// variantes du NOUVEAU code au lieu de l'ancien : sur un récit réel, elle
// produisait des plans de 18,4 s / 14,0 s / 13,2 s. La plainte de
// l'utilisateur était donc très en dessous de la vérité.
//
// DEUX SEUILS, PAS UN, parce que la consigne en contient deux : « maxi 5
// secondes, du moins entre 4-6 secondes max rigoureusement ».
//   DUREE_MAX (5 s) est la CIBLE : on ne regroupe jamais deux phrases si le
//   plan dépasse 5 s. C'est ce qui donne le rythme.
//   DUREE_PLAFOND (6 s) est le PLAFOND DUR : au-dessus, on découpe à
//   l'intérieur de la phrase. En dessous, on laisse tranquille.
// Avoir deux seuils évite de casser un plan de 5,6 s en 3,6 + 2,0 pour
// gagner une demi-seconde : chaque plan de plus est une image générée,
// facturée 0,05 € et décomptée du quota mensuel (20 images pour un Creator).
//
// ── CE QUE ÇA COÛTE, MESURÉ, ET IL FAUT LE SAVOIR ──
// Des plans plus courts, c'est mécaniquement PLUS D'IMAGES. Sur les trois
// écritures que l'app produit, en images pour une vidéo de 60 secondes :
//                                       récit long  script punchy  script vente
//   avant (plans de 12 à 18 s)               5             15            11
//   après le découpage corrigé              14             19            17
//   après « une phrase = un plan »          14             26            17
// Le pire cas passe donc de 15 à 26 images pour une minute de vidéo. Rapporté
// au quota (api/_lib/acces.js), un Creator descend de 85 s à 47 s de vidéo
// montée par mois, un Pro de 256 s à 140 s. C'est le prix du rythme demandé,
// et c'est un arbitrage de produit, pas un réglage technique : si le quota
// doit bouger, c'est LIMITES_MOIS.montageImages qu'il faut revoir, pas ces
// deux seuils.
const DUREE_MAX = 5;        // cible de regroupement, secondes RÉELLEMENT parlées
const DUREE_PLAFOND = 6;    // au-delà, on découpe à l'intérieur de la phrase

// Rythme de PAROLE de référence pour tout ce qui PROMET une durée au
// créateur (cibles de mots et minutage affiché des modes Script et Récit).
// Volontairement distinct de MOTS_PAR_SEC ci-dessus : ce dernier est un
// SEUIL DE DÉCOUPAGE en plans, calibré empiriquement avec DUREE_MAX pour
// décider quand une phrase mérite son propre visuel, jamais une promesse de
// durée faite à l'utilisateur.
// 2,5 mots/seconde = ~150 mots/minute : un débit TikTok francophone naturel
// (parole brute ~168 mots/min) moins la respiration réelle d'une vidéo
// (silences, temps de lecture du texte à l'écran, battements). C'est la
// valeur déjà retenue par le mode Série (voir WORD_TARGETS_SERIE, js/serie.js),
// désormais partagée par les trois modes : avant ça, Script et Récit
// promettaient des durées à ~2,4 mots/s pendant que leur minutage s'affichait
// à 2,8, et un script "2 minutes" parfaitement calibré affichait une timeline
// qui s'arrêtait à 1min44.
const MOTS_PAR_SEC_PARLE = 2.5;

// Durée parlée réelle d'un texte, en secondes (sert aux promesses de durée,
// voir MOTS_PAR_SEC_PARLE). Même comptage de mots que partout ailleurs.
function dureeParleeDe(texte) {
  return (texte || '').split(/\s+/).filter(Boolean).length / MOTS_PAR_SEC_PARLE;
}

// ═══ LONGUEUR DES PHRASES : LA MÊME RÈGLE POUR LES TROIS MODES ═══
//
// Le propriétaire l'a dit avant moi, et il avait raison : « le problème doit
// être réglé à la base depuis la génération du script/récit/série. S'il y a des
// phrases longues, les plans seront longs. »
//
// Le découpeur (decouperPlanTropLong) est un FILET, pas une solution : une
// proposition de dix-huit mots sans ponctuation reste un plan long, et rien
// en aval ne peut la sauver sans fabriquer une image sur un bout de phrase.
// La seule vraie correction est en amont, dans le texte écrit.
//
// LES SEUILS SONT DÉRIVÉS DES DURÉES, JAMAIS RECOPIÉS : changer DUREE_PLAFOND
// change automatiquement la consigne envoyée au modèle et le signal de score.
// Sans ça, les trois se seraient contredits au premier réglage.
const RYTHME_MOTS_PHRASE_MAX = Math.floor(DUREE_PLAFOND * MOTS_PAR_SEC_PARLE);   // 15 mots = 6 s
const RYTHME_MOTS_PHRASE_CIBLE = Math.floor(DUREE_MAX * MOTS_PAR_SEC_PARLE);    // 12 mots = 5 s

function longueursDePhrases(texte) {
  return String(texte || '')
    .split(/[.!?…]+/)
    .map(p => p.trim())
    .filter(Boolean)
    .map(p => p.split(/\s+/).filter(Boolean).length);
}

// Signal de score « rythme_soutenu », détecté en CODE, jamais par l'IA.
//
// AVANT, IL NE REGARDAIT QUE LA MOYENNE (≤ 12 mots), et c'est précisément ce
// que le propriétaire a corrigé : « un maximum, pas seulement une moyenne ».
// Une moyenne se tient très bien avec cinq phrases de quatre mots et une de
// trente : la moyenne passe, et c'est la phrase de trente qui donne le plan de
// douze secondes que le spectateur subit.
//
// Les trois modes appellent CETTE fonction. Ils en avaient chacun une copie
// identique, ce qui est exactement la façon dont une règle finit par diverger.
function detecterRythmeSoutenu(texte) {
  const longueurs = longueursDePhrases(texte);
  if (!longueurs.length) return false;
  const moyenne = longueurs.reduce((s, n) => s + n, 0) / longueurs.length;
  return moyenne <= RYTHME_MOTS_PHRASE_CIBLE && Math.max.apply(null, longueurs) <= RYTHME_MOTS_PHRASE_MAX;
}

// La consigne envoyée au modèle, écrite UNE SEULE FOIS. Script, Récit et Série
// l'insèrent à l'écriture ET à la révision : sans elle à la révision, une passe
// de correction rallonge tranquillement les phrases qu'elle réécrit, et le
// travail de l'écriture est perdu.
const CONSIGNE_PHRASES_COURTES = `LONGUEUR DES PHRASES, RÈGLE ABSOLUE ET VÉRIFIÉE PAR LE CODE : aucune phrase ne dépasse ${RYTHME_MOTS_PHRASE_MAX} mots, et la moyenne reste autour de ${RYTHME_MOTS_PHRASE_CIBLE - 2} mots. Ce n'est pas une préférence de style. Ce texte est ensuite découpé automatiquement en plans, un plan par image : une phrase de ${RYTHME_MOTS_PHRASE_MAX + 5} mots donne un plan de ${Math.round((RYTHME_MOTS_PHRASE_MAX + 5) / MOTS_PAR_SEC_PARLE)} secondes pendant lesquelles l'image ne bouge plus, et le spectateur décroche. Compte les mots de chaque phrase que tu écris. Si une phrase dépasse ${RYTHME_MOTS_PHRASE_MAX} mots, coupe-la en deux phrases qui portent chacune leur propre image, jamais en ajoutant une virgule. La bonne mesure est de 6 à ${RYTHME_MOTS_PHRASE_CIBLE} mots par phrase.`;

// Découpe en phrases, ponctuation conservée
function splitIntoSentences(texte) {
  if (!texte || typeof texte !== 'string') return [];
  return (texte.replace(/\s+/g, ' ')
    .match(/[^.!?…]+[.!?…]+(?:["'»)\]]*)?|\S[^.!?…]*$/g) || [])
    .map(s => s.trim()).filter(Boolean);
}

function dureeDe(texte) {
  return (texte || '').split(/\s+/).filter(Boolean).length / MOTS_PAR_SEC;
}

// Rôle narratif d'une phrase
function classifySentence(phrase) {
  const t = (phrase || '').trim().toLowerCase();
  if (!t) return 'neutre';
  if (t.includes('?')) return 'question';
  if (/^(et )?(mais |or |sauf que|en réalité|en verite|en vérité|voici|voila|voilà|mais voila|mais voilà|le twist|sauf |pourtant|c'est alors|c'est là|c'est la|soudain|jusqu'au jour|ce qu'il ignorait|personne ne savait)/.test(t)) return 'revelation';
  // Ruptures dramatiques : "Et là, silence.", "Et soudain…", "Et puis plus rien."
  if (/^(et là|et la|et soudain|et puis|et d'un coup|et brusquement|puis plus rien|silence)/.test(t)) return 'revelation';
  if (/^(donc |alors |resultat|résultat|c'est pourquoi|du coup|ainsi |par consequent|par conséquent|desormais|désormais|le problème|le probleme)/.test(t)) return 'consequence';
  if (/^(moi,? |toi,? |vous |tu |je t'ai|je t ai|retiens|souviens|imagine|imaginez)/.test(t)) return 'interpellation';
  if (/^(il etait|il était|au debut|au début|a l'epoque|à l'époque|autrefois|d'abord|pour commencer)/.test(t)) return 'preparation';
  return 'neutre';
}

// Empreinte visuelle : ce qui définit l'IMAGE d'une phrase
function empreinteVisuelle(phrase) {
  const t = (phrase || '').toLowerCase();
  const actions = t.match(/\b\w*(brûle|brule|meurt|tombe|sonne|explose|s'effondre|surgit|frappe|court|fuit|fuient|arrive|revient|part|bombard|détruit|detruit|finance|organise|marche|dresse|allie|serre|descend|monte|ouvre|ferme|crie|pleure|rit|regarde|tourne)\w*/g) || [];
  const sujets = t.match(/\b(village|armée|armee|téléphone|telephone|pays|ville|palais|rue|homme|femme|foule|soldat|président|president|renseignement|dissident|coup d'état|coup d'etat|main|porte|voiture|salle|bureau|maison|enfant|mère|mere|père|pere|nuit|jour|ciel|mur)\w*/g) || [];
  return { actions: [...new Set(actions)], sujets: [...new Set(sujets)] };
}

// Détecte une série rhétorique intentionnelle : deux phrases consécutives
// qui ouvrent sur le même patron (anaphore). Dans ce cas, chaque terme
// mérite son propre plan, même s'il est court ou sans image propre.
function detecteSerieRhethorique(precedente, courante) {
  if (!precedente || !courante) return false;
  const prev = (precedente || '').trim().toLowerCase();
  const cur  = (courante  || '').trim().toLowerCase();

  // Mêmes 2 premiers mots → patron anaphorique explicite
  const w = s => s.split(/\s+/).slice(0, 2).join(' ');
  if (w(prev) === w(cur) && w(prev).length > 4) return true;

  // Séries connues
  if (/^comment /.test(prev) && /^comment /.test(cur)) return true;
  if (/^ces /.test(prev)     && /^ces /.test(cur))     return true;
  if (/^(que |ou que )/.test(prev) && /^(que |ou que )/.test(cur)) return true;
  if (/^(à chaque|a chaque|présent à|present a)/.test(prev) &&
      /^(à chaque|a chaque|présent à|present a)/.test(cur))  return true;
  if (/^(les |chaque )/.test(prev) && /^(les |chaque )/.test(cur)) return true;

  return false;
}

// CONTINUITÉ : cette phrase prolonge-t-elle la même image ? (ne JAMAIS couper)
function prolongeLaMemeImage(precedente, courante) {
  // Exception prioritaire : série rhétorique = chaque terme = plan distinct
  if (detecteSerieRhethorique(precedente, courante)) return false;

  const t = (courante || '').trim().toLowerCase();
  // Subordonnée ou énumération parallèle
  if (/^(qui |que |dont |où |ou |et qui |et que |lequel|laquelle)/.test(t) && !t.includes('?')) return true;
  // Précision immédiate : fragment court SANS image propre (ni action ni sujet visuel).
  // Ne s'applique JAMAIS à une révélation, question ou interpellation (elles ouvrent un plan).
  const cls = classifySentence(courante);
  if (dureeDe(courante) < 1.2 && !/[?!]/.test(courante)
      && cls !== 'revelation' && cls !== 'question' && cls !== 'interpellation') {
    const e = empreinteVisuelle(courante);
    if (e.actions.length === 0 && e.sujets.length === 0) return true;
  }
  // Incise de dialogue
  if (/^(puis il|puis elle|dit-il|dit-elle|répondit|repondit|ajouta)/.test(t)) return true;
  return false;
}

// ═══ UNE PHRASE = UN PLAN ═══
//
// La règle du propriétaire, dans ses mots : « chaque phrase courte = nouveau
// plan mental = nouveau prompt dans le storyboard ».
//
// CE QUI SE PASSAIT AVANT, ET POURQUOI C'ÉTAIT LE VRAI DÉFAUT : le découpeur
// REGROUPAIT par défaut et ne coupait que si un score de rupture dépassait un
// seuil. Le rédacteur écrivait donc des phrases courtes, une par image, et le
// découpeur les recollait derrière lui. Mesuré sur un script réel : 10 phrases
// écrites, 6 plans produits, dont un qui écrasait « Une étude de Cambridge l'a
// montré en 2013. Trois cents likes suffisent. Trois cents. » en UNE image,
// alors que ce sont trois temps distincts.
//
// LE SCORE DE RUPTURE A ÉTÉ SUPPRIMÉ, pas désactivé. Il devinait l'image
// mentale à partir de listes de mots écrites à la main (« brûle|meurt|explose »
// pour les actions, « dakar|paris|londres » pour les lieux) : sur un sujet
// qu'aucune de ces listes ne couvre, c'est-à-dire la plupart, il ne voyait
// aucune rupture et collait tout. Une phrase EST une image mentale : c'est vrai
// par construction, pas par vocabulaire.
//
// IL RESTE DEUX EXCEPTIONS, et seulement deux :
//  1. La phrase ne porte pas d'image à elle seule et prolonge la précédente :
//     subordonnée (« qui… », « que… »), fragment de précision sans sujet ni
//     action, incise de dialogue, cartouche d'ouverture (« Paris, 1925. »).
//     C'est prolongeLaMemeImage, qui existait déjà et servait déjà à ça.
//  2. La phrase dure moins d'une seconde. En dessous, l'image n'a pas le temps
//     d'être vue (même plancher que le service de rendu) : on paierait une
//     image générée pour un flash. Elle rejoint sa voisine.
const DUREE_PLAN_SEUL_MIN = 1;   // secondes parlées, plancher de visibilité

// Construit les plans : une phrase, une image ; la durée n'arbitre qu'aux
// extrêmes (regroupement plafonné, et découpe des phrases trop longues).
function buildNarrativeSegments(texte) {
  const phrases = splitIntoSentences(texte);
  if (!phrases.length) return [];

  const plans = [];
  let courant = [];

  for (let i = 0; i < phrases.length; i++) {
    const prev = i > 0 ? phrases[i - 1] : null;
    const cur = phrases[i];

    if (courant.length === 0) { courant.push(cur); continue; }

    const txtCourant = courant.join(' ');
    // Cartouche d'ouverture : "Paris, 1925.", un lieu suivi d'une date, sans
    // verbe. Ce n'est pas une image à lui seul : il rejoint la phrase suivante.
    const estCartouche = /^[A-ZÀ-Ý][\wà-ÿ'-]*\s*,\s*(\d{4}|\d{1,2}\s+\w+|\w+\s+\d{4})\s*\.?$/.test(txtCourant.trim());
    const courantEstFragment = plans.length === 0 && courant.length === 1 && estCartouche;

    const exception = courantEstFragment
      || prolongeLaMemeImage(prev, cur)
      || dureeParleeDe(cur) < DUREE_PLAN_SEUL_MIN
      || dureeParleeDe(txtCourant) < DUREE_PLAN_SEUL_MIN;

    // Le regroupement reste plafonné : deux phrases qui forment vraiment une
    // seule image peuvent aller jusqu'au plafond dur, pas au-delà.
    const rentre = dureeParleeDe(txtCourant + ' ' + cur) <= DUREE_PLAFOND;

    if (exception && rentre) {
      courant.push(cur);
    } else {
      plans.push(txtCourant);
      courant = [cur];
    }
  }
  if (courant.length) plans.push(courant.join(' '));

  // DERNIER PASSAGE : LE PLAFOND DUR. Le regroupement ci-dessus ne sait
  // refuser que d'AJOUTER une phrase ; une phrase seule de cinquante mots
  // arrive ici entière. C'est decouperPlanTropLong qui la ramène sous
  // DUREE_PLAFOND, ou explique pourquoi elle est incassable.
  const final = [];
  for (const plan of plans) final.push(...decouperPlanTropLong(plan));
  return final;
}

// ── OÙ ON A LE DROIT DE COUPER À L'INTÉRIEUR D'UNE PHRASE ──
// Jamais entre deux mots quelconques. Le texte d'un plan sert AUSSI à écrire
// son prompt visuel : un morceau comme « pendant près de » ne décrit aucune
// image, et l'image sera quand même générée et facturée. On ne coupe donc que
// devant un mot qui OUVRE une proposition ou un complément, c'est-à-dire un
// groupe qui, lui, se filme : « dans le faux plafond de sa salle de classe »,
// « avec un sac de riz sur le dos ».
// Volontairement absents : de, du, des, à, au, en (ils coupent au milieu d'un
// groupe nominal : « deux kilomètres / de brousse ») ; si et bien (le plus
// souvent adverbes au milieu d'une phrase).
// Les mots sont comparés SANS ACCENTS (voir _motNu) : un texte collé depuis une
// autre app peut porter des accents décomposés (« ou » suivi d'un accent
// combinant), qui ne sont pas la même chaîne que « où » alors qu'ils
// s'affichent à l'identique.
const MOTS_DE_COUPE = new Set([
  // subordination et relatives
  'qui', 'que', 'qu', 'dont', 'quand', 'lorsque', 'lorsqu',
  'parce', 'puisque', 'puisqu', 'tandis', 'comme', 'quoique',
  // prépositions qui ouvrent un complément visualisable
  'dans', 'sur', 'sous', 'avec', 'sans', 'pour', 'chez', 'vers', 'contre',
  'devant', 'derriere', 'entre', 'depuis', 'avant', 'apres', 'pendant', 'malgre',
  'selon', 'jusqu'
]);

// « par » est volontairement absent : il colle bien plus souvent au mot d'avant
// (« une vidéo PAR jour », « par contre », « par ailleurs ») qu'il n'ouvre un
// complément. Mesuré : il produisait « j'ai publié une vidéo » / « par jour sur
// le problème que mon produit résout ».

// LES CONJONCTIONS SONT UN CAS À PART : elles ouvrent une proposition (« ET IL
// remontait les vivres ») aussi souvent qu'elles relient deux mots d'un même
// groupe (« les allées ET VENUES »). Couper devant n'est donc autorisé que si
// ce qui suit ressemble à un SUJET : un pronom, ou un nom propre (majuscule).
// Sans cette règle, mesuré, le découpeur cassait « les allées / et venues ».
// « où » est traité ici plutôt que dans MOTS_DE_COUPE : sans accents il devient
// « ou », la conjonction, et hérite donc de la même prudence.
const CONJONCTIONS_DE_COUPE = new Set(['et', 'mais', 'ou', 'donc', 'or', 'car', 'ni', 'puis', 'alors']);
const SUJETS = new Set(['il', 'elle', 'ils', 'elles', 'on', 'je', 'j', 'tu', 'nous', 'vous',
  'ca', 'cela', 'ce', 'c', 'personne', 'rien', 'chacun', 'tout', 'tous']);

// UN PLAN NE DOIT JAMAIS SE TERMINER SUR UN MOT-OUTIL. Couper devant « que »
// dans « pour que » laisserait un plan finissant par « pour » : ce n'est ni une
// phrase ni une image, et c'est pourtant ce texte qui sert à écrire le prompt
// visuel du plan.
const MOTS_INTERDITS_EN_FIN = new Set([
  'et', 'ou', 'ni', 'mais', 'donc', 'or', 'car', 'que', 'qu', 'qui', 'dont',
  'a', 'au', 'aux', 'de', 'du', 'des', 'en', 'y', 'dans', 'sur', 'sous', 'avec',
  'sans', 'pour', 'par', 'chez', 'vers', 'contre', 'entre', 'depuis', 'pendant',
  'comme', 'quand', 'parce', 'tandis', 'afin', 'jusqu', 'le', 'la', 'les', 'un',
  'une', 'ce', 'cet', 'cette', 'ces', 'son', 'sa', 'ses', 'leur', 'leurs', 'mon',
  'ma', 'mes', 'ton', 'ta', 'tes', 'notre', 'nos', 'votre', 'vos', 'ne', 'plus',
  'tres', 'si', 'tout', 'toute', 'tous', 'toutes'
]);

// Mot réduit à sa forme comparable : minuscules, sans accents, sans
// ponctuation, coupé à l'apostrophe. « L'élève, » donne « l ».
function _motNu(mot) {
  return String(mot || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .split(/['’]/)[0]
    .replace(/[^a-z]/g, '');
}

// Arbitrage du découpage (voir decouperPlanTropLong). Réglés pour que :
//   - un plan à 6,0 s reste entier, un plan à 6,1 s soit coupé s'il existe une
//     coupe propre (trop-long ×4 est décisif dès la première décimale) ;
//   - on ne fabrique JAMAIS un fragment sous le plancher pour gagner une
//     seconde (trop-court ×6 coûte plus cher que le dépassement qu'il évite) ;
//   - à qualité égale, on produise MOINS de plans (chacun est une image payée).
const POIDS_TROP_LONG = 4;    // par seconde au-dessus de DUREE_PLAFOND
const POIDS_TROP_COURT = 6;   // par seconde sous DUREE_MIN
const POIDS_PAR_PLAN = 0.15;  // prix fixe d'un plan de plus

function _coutMorceau(duree) {
  let cout = POIDS_PAR_PLAN;
  if (duree > DUREE_PLAFOND) cout += (duree - DUREE_PLAFOND) * POIDS_TROP_LONG;
  if (duree < DUREE_MIN) cout += (DUREE_MIN - duree) * POIDS_TROP_COURT;
  return cout;
}

// Peut-on couper devant `mot` ? `motPrecedent` termine le plan de gauche,
// `motSuivant` aide à trancher pour les conjonctions.
function _coupeAutoriseeDevant(motPrecedent, mot, motSuivant) {
  const finPropre = !MOTS_INTERDITS_EN_FIN.has(_motNu(motPrecedent));

  // Ponctuation : la coupe la plus sûre. Elle reste soumise à la règle du
  // mot-outil final (un plan qui finit par « et, » n'existe pas).
  if (/[,;:.!?…]["'»)\]]*$/.test(motPrecedent)) return finPropre;
  if (!finPropre) return false;

  const nu = _motNu(mot);
  if (MOTS_DE_COUPE.has(nu)) return true;
  if (CONJONCTIONS_DE_COUPE.has(nu)) {
    const suivant = String(motSuivant || '').replace(/^[«"'(\[]+/, '');
    if (!suivant) return false;
    // Un sujet derrière la conjonction : elle ouvre bien une proposition.
    if (SUJETS.has(_motNu(suivant))) return true;
    return /^[A-ZÀ-Ý]/.test(suivant);   // nom propre
  }
  return false;
}

// Coupe un plan trop long en morceaux qui se filment chacun.
//
// POURQUOI UN CALCUL GLOBAL ET PAS UNE COUPE AU MILIEU (ce que je faisais, et
// c'était faux) : couper à la ponctuation la plus proche du milieu, puis
// recommencer sur chaque moitié, décide localement et produit des miettes.
// Mesuré sur un récit réel : « Chaque nuit, » (0,8 s), « Le jour, » (0,8 s),
// « À la place, » (1,2 s), trois images générées et payées pour du vide, ET un
// plan de 10 s malgré tout, parce qu'une proposition sans virgule interne
// était déclarée incassable.
//
// On énumère donc TOUTES les coupes autorisées et on choisit la découpe qui
// minimise le coût total (programmation dynamique, O(n²) sur les mots d'un
// plan : quelques centaines d'opérations). Le résultat est déterministe, comme
// tout ce qui décide d'un plan dans Scriptura.
//
// CE QUI RESTE POSSIBLE, ASSUMÉ : une proposition de dix-huit mots sans
// ponctuation ni mot d'ouverture reste un plan long. Aucun découpage ne la
// sauverait sans fabriquer une image sur un bout de phrase. C'est au texte
// d'être écrit plus court, pas au découpeur de mentir.
//
// COUPER À L'INTÉRIEUR D'UNE PHRASE N'ABÎME PAS LA VOIX OFF, vérifié dans
// api/montage-media.js : le texte entier part en UNE SEULE synthèse chez
// ElevenLabs et les durées viennent d'horodatages caractère par caractère.
// Découper déplace donc l'IMAGE, jamais la parole : aucune pause n'apparaît.
function decouperPlanTropLong(plan) {
  if (dureeParleeDe(plan) <= DUREE_PLAFOND) return [plan];

  const mots = String(plan).split(/\s+/).filter(Boolean);
  const n = mots.length;
  if (n < 2) return [plan];

  // Coupes autorisées, exprimées en « avant le mot d'indice i ».
  const autorise = new Array(n + 1).fill(false);
  autorise[0] = true;
  autorise[n] = true;
  for (let i = 1; i < n; i++) autorise[i] = _coupeAutoriseeDevant(mots[i - 1], mots[i], mots[i + 1]);

  const INF = Infinity;
  const cout = new Array(n + 1).fill(INF);
  const origine = new Array(n + 1).fill(-1);
  cout[0] = 0;
  for (let fin = 1; fin <= n; fin++) {
    if (!autorise[fin]) continue;
    for (let debut = 0; debut < fin; debut++) {
      if (!autorise[debut] || cout[debut] === INF) continue;
      const total = cout[debut] + _coutMorceau((fin - debut) / MOTS_PAR_SEC_PARLE);
      if (total < cout[fin]) { cout[fin] = total; origine[fin] = debut; }
    }
  }
  if (cout[n] === INF) return [plan];

  const bornes = [n];
  for (let i = n; i > 0; i = origine[i]) bornes.unshift(origine[i]);
  const morceaux = [];
  for (let i = 0; i < bornes.length - 1; i++) {
    morceaux.push(mots.slice(bornes[i], bornes[i + 1]).join(' '));
  }
  return morceaux.length ? morceaux : [plan];
}

function estimateDuration(texte) {
  // La durée ANNONCÉE au créateur se compte au rythme réellement parlé, pas
  // au seuil interne de découpage : sinon l'app affiche « 4-5 sec » sur un
  // plan qui en dure 5,6 dans la vidéo finale.
  // ENCADRER, PAS ARRONDIR. Avec un arrondi, un plan de 5,6 s s'affichait
  // « 6-7 sec » : la fourchette annoncée ne contenait même pas la durée réelle.
  // On encadre donc : la durée vraie est toujours entre les deux bornes.
  const sec = dureeParleeDe(texte);
  const bas = Math.max(DUREE_MIN, Math.floor(sec));
  const haut = Math.max(bas + 1, Math.ceil(sec));
  return { seconds: sec, label: bas + '-' + haut + ' sec' };
}

// Fonction centrale partagée par tous les modes de storyboard : découpe un
// texte en plans, 100% déterministe, sans appel IA.
function segmentNarrativeStoryboard(texte) {
  return buildNarrativeSegments(texte).map(t => ({
    text: t.trim(),
    duree: estimateDuration(t).label
  }));
}

// ═══ GÉNÉRATION DES VISUELS PAR LOTS ═══
// Le découpage en plans est désormais TOUJOURS fixé avant d'appeler l'IA,
// par le moteur narratif ci-dessus (récit, script généré, script collé), ou
// par le découpage numéroté de l'utilisateur (storyboard-seul). L'IA n'a
// donc plus qu'UN travail : écrire un prompt visuel par plan déjà donné,
// jamais segmenter elle-même. C'est ce qui a remplacé le plafond fixe à 40
// plans : au lieu de brider le nombre de plans d'un contenu long, chaque
// appel IA ne porte plus que sur un LOT de taille fixe (TAILLE_LOT_VISUELS),
// donc reste rapide et fiable quelle que soit la longueur totale, et le
// storyboard s'affiche progressivement, lot après lot, au lieu d'attendre
// une seule réponse géante.
const TAILLE_LOT_VISUELS = 15;

const STRUCTURE_PROMPT_VISUEL = `STRUCTURE OBLIGATOIRE DE CHAQUE PROMPT VISUEL (intègre ces 4 dimensions de façon FLUIDE et naturelle, en une description continue, SANS jamais écrire les étiquettes) :
1. LE DÉCOR : le lieu précis, l'époque, l'ambiance globale de la scène
2. LA MATIÈRE : les détails de structure, les matériaux, les textures
3. LES PERSONNAGES : leur titre/fonction, âge, apparence physique, et SURTOUT leurs vêtements précis ainsi que leurs gestes et postures. Si le segment mentionne un nom ou fait référence à un personnage précis (historique, public, fictif), nomme-le explicitement dans le prompt.
   PERSONNE RÉELLE CONNUE (chef d'État, personnalité publique, figure historique) : en plus de le nommer, décris ses 2 ou 3 SIGNES PHYSIQUES LES PLUS RECONNAISSABLES pour que le portrait peint l'évoque vraiment, forme du visage, coupe/barbe/calvitie caractéristique, lunettes, tenue emblématique, âge à l'époque évoquée. Le but est un portrait peint qui rappelle nettement la personne (une évocation picturale, pas une fausse photo). Reste factuel et neutre, sans caricature ni élément dégradant.
   ORIGINE ETHNIQUE, RÈGLE LA PLUS IMPORTANTE DE TOUT LE PROMPT (les générateurs d'images ont un biais très fort : sans description physique explicite, ils dessinent TOUJOURS des personnes blanches/européennes, même si le pays ou le nom indique clairement le contraire, un script de géopolitique africaine doit montrer des personnages africains) :
   • Déduis l'origine du contexte (pays, région, nom, sujet). Un simple mot de nationalité ("Congolese", "Ivorian") NE SUFFIT PAS : le modèle l'ignore.
   • Décris TOUJOURS l'apparence physique de façon EXPLICITE et CONCRÈTE, teinte de peau, traits du visage, texture des cheveux, placée AU TOUT DÉBUT de la description du personnage, avant les vêtements. Exemples : pour un personnage africain "a Black African man with deep dark brown skin, broad nose, full lips and short tightly-coiled black hair"; pour une femme est-asiatique "an East Asian woman with light warm skin, monolid eyes and straight black hair". Répète l'ascendance ("African", "Black", "of Central African descent"…) au moins une fois de plus dans le prompt pour l'ancrer.
   • Ne te contente JAMAIS d'un mot de nationalité seul : sans les descripteurs physiques ci-dessus, l'image sera fausse. C'est la règle à ne jamais sacrifier, même si le reste du prompt est déjà long.
4. LA VIE DE LA SCÈNE : les éléments secondaires (inscriptions, objets, foule…), la gestion de la lumière et des ombres

Le prompt décrit une IMAGE FIXE unique, un instant figé, pas une séquence. Pas de mouvement de caméra, pas de transition, pas de durée.

STYLE / MÉDIUM, RÈGLE ABSOLUE : le style graphique (peinture, cinéma, aquarelle, etc.) est ajouté AUTOMATIQUEMENT à la fin du prompt selon le choix du créateur. Ne spécifie donc TOI-MÊME aucun médium ni style de rendu (n'écris jamais "oil painting", "photo", "cartoon", "3D render"…). Concentre-toi UNIQUEMENT sur la SCÈNE : composition, décor, matières, couleurs, personnages, et surtout les jeux de LUMIÈRE et d'OMBRE. C'est une IMAGE FIXE : bannis tout vocabulaire de mouvement ou de tournage (mouvement de caméra, réglages d'objectif, grain de pellicule, bruit, son). Chaque prompt doit être riche, précis, visuel et spectaculaire, pour empêcher le scroll.

RÈGLE SUR LES SCÈNES MULTIPLES (IMPORTANT) : Si plusieurs éléments ou lieux doivent coexister, NE FAIS PAS de split, de double cadre, de juxtaposition ni aucune séparation visuelle. Garde LA SCÈNE PRINCIPALE et intègre les éléments secondaires de façon organique dans la même composition (arrière-plan, reflet, détail dans le décor…). Une seule image cohérente, pas de collage.

LANGUE, RÈGLE ABSOLUE : écris CHAQUE prompt visuel intégralement en ANGLAIS, même si tout le reste de cette conversation est en français. Les générateurs d'images (Midjourney, Firefly, Imagen, DALL·E…) sont entraînés très majoritairement sur des prompts anglais et suivent bien plus précisément des instructions en anglais, un prompt en français produit des résultats nettement moins fidèles. Aucun mot de français dans le prompt final.

FOOTER TECHNIQUE OBLIGATOIRE : termine CHAQUE prompt visuel par " 9:16" (le format vertical).`;

// Prompt de la miniature (couverture) : appel séparé, indépendant du nombre
// de plans, toujours rapide, même pour un contenu très long, car sa sortie
// reste courte quelle que soit la taille de l'entrée.
async function genererMiniatureVisuelle(texteComplet, plat) {
  const prompt = `Tu es un directeur artistique expert en création d'images fixes pour ${plat}. Voici le texte complet d'un contenu :
"""
${tronquerSansCouperEmoji(texteComplet || '', 4000)}
"""
Crée UN SEUL prompt visuel pour la MINIATURE (image de couverture) de ce contenu. Elle doit être CAPTIVANTE et ANTI-SCROLL : une image forte qui donne immédiatement envie de cliquer, sujet central percutant, émotion visible, couleurs contrastées, composition qui accroche l'œil instantanément. Elle résume la promesse du contenu.

${STRUCTURE_PROMPT_VISUEL}

Réponds UNIQUEMENT en JSON valide sans texte avant ni après : {"miniature":"le prompt de miniature se terminant par 9:16"}`;
  try {
    const raw = await callAI(MODEL_RAPIDE, 1200, prompt, undefined, undefined, undefined, undefined, undefined, undefined, 'storyboard');
    const parsed = parseAIResponse(raw);
    const m = (parsed && parsed.miniature) ? parsed.miniature : '';
    return m ? assainirPromptVisuel(m, 'Miniature') : '';
  } catch (e) {
    return ''; // jamais bloquant : le storyboard reste utilisable sans miniature
  }
}

// ═══ FICHE DES PERSONNAGES, établie UNE FOIS pour tout le storyboard ═══
// Avant : chaque lot de 15 plans décrivait les personnages de mémoire, sans
// rien vérifier et sans voir les autres lots. Une personne réelle peu connue
// pouvait recevoir des traits inventés avec aplomb, et le même personnage
// changeait d'apparence d'un lot à l'autre. Désormais UN appel lit tout le
// texte, cherche sur internet l'apparence des personnes RÉELLES nommées, et
// fixe la description de chacun ; chaque lot la reçoit comme source de vérité.
// Jamais bloquant : sans fiche, le storyboard se génère exactement comme avant.
const _cacheFichesPersonnages = new Map();

async function genererFichePersonnages(plans) {
  const texte = tronquerSansCouperEmoji(
    plans.map((p, i) => `${i + 1}. ${p.text}`).join('\n'), 6000);
  if (!texte.trim()) return '';
  if (_cacheFichesPersonnages.has(texte)) return _cacheFichesPersonnages.get(texte);

  const prompt = `Tu prépares un storyboard visuel. Voici le texte narré, découpé en plans :
"""
${texte}
"""
Dresse la FICHE DES PERSONNAGES : uniquement ceux qui apparaissent ou sont cités (nom propre, ou rôle précis qui revient, par exemple « le journaliste »). Maximum 8, les plus importants.

Pour chacun :
- "nom" : tel qu'il est écrit dans le texte.
- "reel" : true si c'est une personne réelle (figure publique ou historique), false si c'est un personnage fictif ou générique.
- "apparence" : 1 à 3 phrases EN ANGLAIS, concrètes et visuelles : origine et teinte de peau, âge (celui de l'époque évoquée), traits du visage, cheveux ou barbe, signe distinctif, tenue emblématique ou adaptée à l'époque et au contexte du texte.

RECHERCHE INTERNET : pour une personne RÉELLE nommée, fais une recherche (2 au maximum au total) afin de vérifier son apparence réelle plutôt que de te fier à ta seule mémoire. Ne cherche rien pour un personnage fictif ou générique. Si rien de fiable n'est trouvé sur une personne réelle peu connue, décris seulement ce qui est sûr (origine probable d'après le contexte, âge approximatif, tenue) et n'invente AUCUN trait du visage.
Reste factuel et respectueux, sans caricature ni élément dégradant. S'il n'y a aucun personnage dans le texte, renvoie une liste vide.

Réponds UNIQUEMENT en JSON valide sans texte avant ni après : {"personnages":[{"nom":"...","reel":true,"apparence":"..."}]}`;

  let fiche = '';
  try {
    const raw = await callAI(MODEL_RAPIDE, 1500, prompt, undefined, true, 2, 'storyboardFiche', undefined, undefined, 'storyboard');
    const parsed = parseAIResponse(raw);
    const liste = parsed && Array.isArray(parsed.personnages) ? parsed.personnages : [];
    const lignes = liste.slice(0, 8)
      .filter(p => p && typeof p.nom === 'string' && p.nom.trim() && typeof p.apparence === 'string' && p.apparence.trim())
      .map(p => `- ${p.nom.trim().slice(0, 80)}${p.reel === true ? ' (real person)' : ''} : ${p.apparence.replace(/\s+/g, ' ').trim().slice(0, 450)}`);
    if (lignes.length) {
      fiche = `FICHE DES PERSONNAGES (établie une seule fois pour TOUT le storyboard, c'est la source de vérité) :
${lignes.join('\n')}
Chaque fois qu'un de ces personnages apparaît dans un plan, reprends SA description physique ci-dessus (même visage, mêmes cheveux, même tenue emblématique) pour qu'il soit reconnaissable d'un plan à l'autre. N'invente aucun personnage absent de cette liste ni aucun détail qui la contredit. Un personnage absent de la liste se décrit comme d'habitude.`;
    }
  } catch (e) { fiche = ''; /* jamais bloquant */ }
  _cacheFichesPersonnages.set(texte, fiche);
  return fiche;
}

// Génère le prompt visuel de chaque plan {text}, lot par lot. onLot(lot,
// indexDepart) est appelé après CHAQUE lot avec les plans de ce lot (déjà
// enrichis de leur .visuel), pour un affichage progressif.
// Produit réel chargé par le créateur (objectif Ventes) : sa vraie photo part
// désormais AU GÉNÉRATEUR D'IMAGES, en référence.
//
// L'HISTOIRE, parce qu'elle explique la forme de cette règle. Le propriétaire
// demandait depuis longtemps « que le produit soit représenté exactement,
// parce que c'est un produit à vendre ». On avait répondu non, deux fois,
// pour une raison qui était vraie à ce moment-là : notre code n'envoyait
// qu'un TEXTE au générateur, qui ne pouvait donc produire qu'un SOSIE, faux
// logo et étiquette en charabia. La tentative suivante, DÉTOURER la photo
// pour la coller dans un décor généré, a raté deux fois côté Carrousel, d'où
// l'abandon : « si l'app ne peut pas détourer parfaitement, on laisse tomber ».
//
// Le détourage n'était pas la bonne route, et la limite du texte seul était
// celle de NOTRE CODE, pas de l'état de l'art. On ne découpe plus rien : la
// photo est passée au modèle d'images comme référence, et c'est lui qui
// redessine la scène autour du vrai produit (voir api/montage-media.js).
//
// D'où l'inversion complète de cette règle : au lieu d'interdire le produit
// partout, on demande au directeur artistique de MARQUER les plans qui
// doivent le montrer, et d'écrire ces plans-là comme une scène d'usage.
//
// LE POINT QUI FAIT TOUTE LA DIFFÉRENCE : sur ces plans, il ne faut SURTOUT
// PAS décrire à quoi ressemble le produit. La photo porte déjà sa forme, sa
// couleur, son logo, son étiquette. Une description entrerait en concurrence
// avec elle et ferait dériver le modèle vers un objet inventé, c'est-à-dire
// exactement le sosie qu'on cherche à éviter depuis le début.
function regleProduitReelVisuels(produit, infosLot) {
  if (!produit) return '';
  // Le produit tel que l'app l'a reconnu sur la photo (voir
  // poserIdentificationProduit, js/niche-auto.js). Absent si la détection a
  // échoué : la règle reste alors entièrement valable, elle parle du
  // « produit » sans le nommer.
  const nom = (produit && produit.produitNom) ? String(produit.produitNom) : '';
  const usages = (produit && Array.isArray(produit.produitUsages)) ? produit.produitUsages : [];
  const quoi = nom ? `\nCE QU'EST LE PRODUIT, reconnu sur sa photo : ${nom}.` : '';
  const scenes = usages.length
    ? `\nSES SITUATIONS D'USAGE RÉELLES, à reprendre telles quelles ou à enrichir : ${usages.join(' / ')}.`
    : '';
  // COMBIEN DE PLANS, ET DANS CE LOT-CI. Les visuels sont écrits par lots de
  // 15 plans (voir genererVisuelsParLots) : une consigne « marque 3 plans »
  // se répéterait à chaque lot et un script de 40 plans en recevrait 9. Le
  // compte total est donc calculé UNE FOIS sur tout le storyboard, puis
  // réparti lot par lot, et c'est ce quota-là qui arrive ici.
  const lot = (infosLot && typeof infosLot.quota === 'number') ? infosLot : null;
  const combien = lot
    ? (lot.quota > 0
      ? `\n1. DANS CE LOT, marque EXACTEMENT ${lot.quota} plan${lot.quota > 1 ? 's' : ''}${lot.total ? ` (le storyboard entier en compte ${lot.total} au total, réparti sur plusieurs lots)` : ''}.`
      : '\n1. DANS CE LOT, ne marque AUCUN plan : le compte du storyboard est déjà atteint sur les lots précédents. Écris des prompts sans le produit.')
    : '\n1. MARQUE 2 à 4 plans, pas plus.';
  const obligatoires = lot && lot.quota > 0
    ? `\n2. DEUX MOMENTS PASSENT AVANT TOUT LE RESTE, si ce lot les contient : LA RÉVÉLATION, le plan où l'on découvre enfin la solution au problème, et LE DERNIER PLAN du script, celui qui demande l'action. C'est là que le spectateur décide d'acheter : voir le produit à cet instant précis est ce qui transforme une vue en commande.${lot.dernierIci ? ' CE LOT CONTIENT LE DERNIER PLAN DU SCRIPT : marque-le.' : ''}`
    : '';
  return `
PRODUIT RÉEL DU CRÉATEUR, RÈGLE MAJEURE : le créateur vend un produit précis, et sa VRAIE PHOTO sera transmise au générateur d'images comme image de référence, sur les plans que TU auras marqués. C'est donc son produit exact qui apparaîtra, pas une imitation.${quoi}${scenes}${combien}${obligatoires}
Ces plans montrent le produit EN USAGE RÉEL, là où il vit vraiment : un bracelet AU POIGNET de quelqu'un, une chemise PORTÉE par un homme ou une femme, une pommade APPLIQUÉE sur la peau ou tenue en main pendant qu'on l'applique, un outil tenu en main pendant qu'on s'en sert, une huile VERSÉE dans un moteur. Un plan peut aussi le montrer posé, mis en valeur comme un bel objet, sur une table, à côté de son emballage.
Jamais plus que le compte demandé : le produit sur CHAQUE plan transformerait la vidéo en publicité, et une publicité, on la fait défiler.
3. Sur un plan marqué, désigne-le par "the product shown in the reference image" et décris TOUT LE RESTE avec la même richesse que d'habitude : la personne (couleur de peau, âge, mains, vêtements), son geste précis, la partie du corps concernée, le décor, la lumière, le cadrage.
   LE PRODUIT EST AU PREMIER PLAN, NET, ET PARFAITEMENT LISIBLE. Il est tenu, porté, appliqué, versé, utilisé. INTERDIT de l'écrire "in the background", "partially visible", "on a shelf", "in the soft-focus background" ou "blurred" : un produit flou au fond ne se reconnaît pas, donc il ne vend pas, et l'image aura coûté pour rien. Si le flou d'arrière-plan (depth of field) est mentionné, le produit doit être du côté NET.
   N'écris "the product shown in the reference image" QUE sur les plans que tu marques. Sur un plan non marqué, cette phrase désignerait une photo qui ne sera pas envoyée.
4. INTERDICTION ABSOLUE sur ces plans : ne décris JAMAIS l'apparence du produit, ni sa couleur, ni sa forme, ni sa matière, ni son emballage, ni son étiquette, ni son logo, ni le moindre texte écrit dessus. L'image de référence porte déjà tout cela. Le décrire ferait dériver le modèle vers un objet inventé, et le créateur recevrait un faux produit.
5. Sur tous les plans NON marqués, le produit n'apparaît pas du tout : filme la scène, le problème, l'émotion, le décor, le résultat ressenti.

FORMAT DE RÉPONSE POUR CES PLANS : un plan marqué s'écrit {"prompt":"le prompt en anglais se terminant par 9:16","produit":true} au lieu d'une simple chaîne. Les autres plans restent des chaînes.`;
}

// COMBIEN DE PLANS MONTRENT LE PRODUIT, selon la longueur du script.
//
// Choix du propriétaire, après discussion, sur un constat juste de sa part :
// « sur un script de 16 plans, le produit n'apparaît que sur deux, est-ce
// bon ? » Un compte fixe ne tenait pas la route. Sur une minute il tombait
// juste, sur trois minutes le produit se serait vu une fois toutes les
// 45 secondes.
//
// COMPTÉ EN PLANS, PAS EN MINUTES, et c'est plus juste que ça n'en a l'air :
// une minute peut faire 12 plans lents ou 20 plans rapides. Ce que le
// spectateur ressent, c'est le nombre de plans qui passent entre deux
// apparitions, jamais un total de secondes.
//
// PLAFOND À CINQ, volontairement. Au-delà on n'ajoute plus de moments, on
// répète : la vidéo devient une publicité, et une publicité on la fait
// défiler. Chaque plan produit est aussi une image de plus sur le quota du
// mois, et une occasion de plus d'être mal écrit.
function nbPlansProduitCible(nbPlans) {
  return Math.min(5, Math.max(2, Math.round(nbPlans / 5)));
}

async function genererVisuelsParLots(plans, plat, onLot, aUnProduit) {
  // Le compte est calculé UNE FOIS sur tout le storyboard, puis réparti entre
  // les lots. Posé dans chaque lot tel quel, il se serait multiplié par le
  // nombre de lots.
  const cibleProduit = aUnProduit ? nbPlansProduitCible(plans.length) : 0;
  let resteAMarquer = cibleProduit;
  // Une seule fois, avant le premier lot (voir genererFichePersonnages).
  const fichePersonnages = await genererFichePersonnages(plans);

  for (let i = 0; i < plans.length; i += TAILLE_LOT_VISUELS) {
    const lot = plans.slice(i, i + TAILLE_LOT_VISUELS);
    const dernierLot = (i + lot.length) >= plans.length;
    // Réparti au prorata des plans restants, et le dernier lot ramasse tout
    // ce qui n'a pas été placé : sans ça, un arrondi pourrait laisser le
    // compte incomplet et surtout le dernier plan non marqué.
    const restePlans = plans.length - i;
    const quotaLot = !cibleProduit ? 0
      : (dernierLot ? resteAMarquer
        : Math.min(resteAMarquer, Math.round(resteAMarquer * lot.length / restePlans)));
    resteAMarquer -= quotaLot;
    const infosLot = cibleProduit
      ? { quota: quotaLot, total: cibleProduit, dernierIci: dernierLot }
      : null;
    const listeTextes = lot.map((p, k) => `${k + 1}. "${p.text}"`).join('\n');
    const prompt = `Tu es un directeur artistique expert en création d'images fixes pour ${plat}.

Voici une liste de textes narrés, déjà découpés en plans (NE LES MODIFIE PAS, NE LES FUSIONNE PAS, NE LES DIVISE PAS) :
${listeTextes}

Pour CHACUN, dans le même ordre, écris un prompt destiné à un générateur d'images (Midjourney, Firefly, Imagen…), d'une richesse exceptionnelle.

${STRUCTURE_PROMPT_VISUEL}
${fichePersonnages ? fichePersonnages + '\n' : ''}${regleProduitReelVisuels(aUnProduit, infosLot)}

Réponds UNIQUEMENT en JSON valide sans texte avant ni après, avec EXACTEMENT ${lot.length} éléments dans le tableau, dans le même ordre que la liste ci-dessus :
{"visuels":["prompt du texte 1 se terminant par 9:16","prompt du texte 2 se terminant par 9:16"]}`;

    // callAI a déjà ses propres tentatives internes ; on retente le LOT entier
    // une fois de plus avant d'abandonner, pour ne marquer un plan en échec
    // qu'en dernier recours plutôt qu'au premier accroc réseau.
    let visuels = [];
    for (let tentative = 0; tentative < 2 && visuels.length < lot.length; tentative++) {
      try {
        const raw = await callAI(MODEL_RAPIDE, Math.max(2000, lot.length * 350), prompt, undefined, undefined, undefined, undefined, undefined, undefined, 'storyboard');
        const parsed = parseAIResponse(raw);
        if (parsed && Array.isArray(parsed.visuels)) visuels = parsed.visuels;
      } catch (e) { /* nouvelle tentative si le budget le permet encore */ }
    }

    for (let k = 0; k < lot.length; k++) {
      // Deux formes tolérées : une simple chaîne (les plans ordinaires), ou
      // un objet {prompt, produit} pour les plans qui montrent le vrai
      // produit du créateur (voir regleProduitReelVisuels). La forme objet
      // sert aussi de compatibilité : un storyboard enregistré à l'époque de
      // l'ancienne insertion produit, rouvert depuis l'historique, garde ses
      // visuels au lieu de se retrouver vide.
      const brut = visuels[k];
      const texte = (brut && typeof brut === 'object') ? brut.prompt : brut;
      lot[k].visuel = texte
        ? assainirPromptVisuel(texte, 'Plan ' + (i + k + 1))
        : 'Prompt visuel indisponible pour ce plan, clique sur ↻ Régénérer pour réessayer.';
      // LE PROMPT FAIT FOI, AUTANT QUE LE MARQUAGE.
      //
      // Défaut trouvé sur un vrai storyboard du propriétaire (16 plans, huile
      // moteur) : un plan écrivait « the product shown in the reference
      // image » SANS être marqué. Le modèle avait rédigé la scène produit et
      // oublié le drapeau. Conséquence, silencieuse et exactement le sosie
      // qu'on refuse : aucune photo n'aurait été envoyée pour ce plan, et le
      // générateur, sommé de montrer « le produit de l'image de référence »
      // sans référence, en aurait inventé un.
      // Un prompt qui PARLE de la photo la reçoit donc, drapeau ou pas.
      const parleDeLaReference = /reference image|image de r[ée]f[ée]rence/i.test(texte || '');
      const marqueParLeModele = !!(brut && typeof brut === 'object' && brut.produit);
      // Le marquage ne vaut que si on a VRAIMENT une photo à envoyer : sans
      // elle, un plan marqué demanderait « le produit de l'image de
      // référence » sans référence, donc un objet inventé.
      lot[k].produit = !!(aUnProduit && texte && (marqueParLeModele || parleDeLaReference));
      // Le miroir : sans photo, la mention n'a plus de sens et devient une
      // consigne fantôme. On la retire du prompt plutôt que de la laisser
      // désigner une image qui n'existe pas.
      if (!aUnProduit && parleDeLaReference) {
        lot[k].visuel = lot[k].visuel
          .replace(/\bthe product shown in the reference image\b/gi, 'the product')
          .replace(/\bthe product from the reference image\b/gi, 'the product')
          .replace(/,?\s*the product shown in the reference image\b/gi, '');
      }
    }
    if (onLot) onLot(lot, i);
  }
  // FILET, même raison que côté Carrousel (voir garantirUneSlideProduit,
  // js/carrousel.js) : la consigne demande 2 à 4 plans montrant le produit,
  // et un modèle peut tous les oublier. L'oubli serait SILENCIEUX, le
  // créateur ayant joint sa photo pour ça. On marque alors le DERNIER plan,
  // celui de la conclusion et de l'appel à l'action : si le produit ne doit
  // se voir qu'une fois, c'est au moment où le spectateur décide.
  // Jamais au-delà : dès qu'un plan est marqué, on ne touche à rien.
  if (aUnProduit && plans.length && !plans.some(p => p.produit)) {
    plans[plans.length - 1].produit = true;
  }
  return plans;
}


async function generateStoryStoryboard() {
  if (!currentStory || !currentStoryText) return;
  if (!_regenGratuiteEnCours) resetRegen('storyboardStory');

  const btn = document.getElementById('storyStoryboardBtn');
  const out = document.getElementById('storyStoryboardOutput');
  btn.disabled = true;
  document.getElementById('storyboardSpinner2').style.display = 'block';
  document.getElementById('storyStoryboardText').textContent = 'Création du storyboard…';
  const progBar2 = document.getElementById('sbProgBar2');
  if (progBar2) progBar2.style.display = 'flex';
  const setPctSb2 = (p) => {
    const fill = document.getElementById('sbProgFill2');
    const pct = document.getElementById('sbProgPct2');
    if (fill) fill.style.width = p + '%';
    if (pct) pct.textContent = p + '%';
  };

  const plat = storyPlatform || 'TikTok';

  const carteMiniature = (m) => `
      <div class="sb-segment sb-miniature">
        <div class="sb-head">
          <span class="sb-time">★ Miniature</span>
          <span class="sb-index">Couverture</span>
        </div>
        <div class="sb-visual-label">${ICO('image')} Prompt de la miniature (anti-scroll)</div>
        <div class="sb-visual">${auditEsc(m)}</div>
        ${blocGenImage(storeCopyText(m))}
      </div>`;
  const cartePlan = (i, p) => `
      <div class="sb-segment">
        <div class="sb-head">
          <span class="sb-time">${auditEsc(p.duree || '')}</span>
          <span class="sb-index">Plan ${String(i + 1).padStart(2, '0')}</span>
        </div>
        <div class="sb-dit">"${auditEsc(p.text || '')}"</div>
        <div class="sb-visual-label">${ICO('image')} Prompt visuel</div>
        <div class="sb-visual">${auditEsc(p.visuel || '')}</div>
        ${blocGenImage(storeCopyText(p.visuel || ''), p.produit)}
      </div>`;

  // Déclaré AVANT le try (bug corrigé, retour terrain, audit du 2 septembre
  // 2026) : un `const prog` déclaré DANS le try n'est pas visible dans le
  // `finally` (portée de bloc), le minuteur de progression pouvait tourner
  // indéfiniment après une erreur précoce (ex. "Récit vide"). Même correctif
  // que js/generation.js/js/serie.js.
  let prog = null;
  try {
    // Découpage narratif déterministe (moteur en tête de fichier), AVANT tout
    // appel IA : le nombre de plans n'est plus limité par ce qu'une seule
    // requête peut produire dans son budget de temps.
    const plans = segmentNarrativeStoryboard(currentStoryText);
    if (!plans.length) throw new Error('Récit vide');

    // Un jalon RÉEL par lot (le nombre de lots dépend du nombre de plans,
    // connu seulement maintenant) : le % avance à chaque lot VRAIMENT reçu,
    // pas sur un minuteur (voir creerProgressionReelle, plus haut).
    const nbLots = Math.max(1, Math.ceil(plans.length / TAILLE_LOT_VISUELS));
    prog = creerProgressionReelle(setPctSb2, Array(nbLots).fill(1));
    prog.start();

    out.innerHTML = `<div class="sb-actions-top"><button class="btn-regenerate sb-regen" onclick="regenererContenu('storyboardStory')">↻ Régénérer</button></div><div class="sb-aide">${ICO('bulb')} Clique sur un logo (ChatGPT ou Gemini) sous chaque prompt : le texte est copié automatiquement et l'app s'ouvre.</div><div class="storyboard-grid" id="storyStoryboardGrid" style="margin-top:18px"></div>`;
    const grid = document.getElementById('storyStoryboardGrid');

    let miniature = '';
    const promesseMiniature = genererMiniatureVisuelle(currentStoryText, plat).then(m => {
      miniature = m;
      if (m) grid.insertAdjacentHTML('afterbegin', carteMiniature(m));
    });

    // Les plans s'affichent lot par lot, au fur et à mesure que l'IA répond,
    // pas d'attente d'une réponse géante unique pour tout voir apparaître.
    await genererVisuelsParLots(plans, plat, (lot, indexDepart) => {
      const html = lot.map((p, k) => cartePlan(indexDepart + k, p)).join('');
      grid.insertAdjacentHTML('beforeend', html);
      const fait = Math.min(indexDepart + lot.length, plans.length);
      document.getElementById('storyStoryboardText').textContent = `Création du storyboard… ${fait}/${plans.length} plans`;
      prog.etapeTerminee(Math.floor(indexDepart / TAILLE_LOT_VISUELS));
    });
    await promesseMiniature;

    prog.finish();
    setTimeout(() => { const pb = document.getElementById('sbProgBar2'); if (pb) pb.style.display = 'none'; }, 600);

    const sbFullText = (miniature ? `MINIATURE : ${miniature}\n\n` : '') + plans.map((p, i) => `Plan ${i + 1} (${p.duree || ''})\n${p.text || ''}\nVisuel : ${p.visuel || ''}`).join('\n\n');
    grid.insertAdjacentHTML('beforeend', `
      <div class="sb-actions-fin">
        <button class="icon-btn" title="Copier tous les prompts" onclick="copyText(this, '${storeCopyText(sbFullText)}')">${ICON_COPY}</button>
        <button class="icon-btn" title="Partager" onclick="shareText(this, '${storeCopyText(sbFullText)}')">${ICON_SHARE}</button>
        ${montageBoutonHTML('montageBtnStory', plans)}
      </div>
      ${typeof guideMontageBlocHTML === 'function' ? guideMontageBlocHTML('Story', plans, '', updateGenerationGuideMontage) : ''}`);

    // Sauvegarder le storyboard pour qu'il reste après réouverture, mêmes
    // champs qu'avant (segment/duree/texte/visuel), pour rester compatible
    // avec l'historique et le rapport fusionné.
    const storyboardPourSauvegarde = plans.map((p, i) => ({ segment: String(i + 1), duree: p.duree, texte: p.text, visuel: p.visuel || '' }));
    updateGenerationStoryboard({ storyboard: storyboardPourSauvegarde, miniature: miniature || null, isStory: true });

    // Masquer le bouton + le texte descriptif après génération (le bouton Régénérer prend le relais)
    if (btn) {
      btn.style.display = 'none';
      // Masquer le paragraphe descriptif juste avant le bouton
      const descP = btn.previousElementSibling;
      if (descP && descP.tagName === 'P') descP.style.display = 'none';
    }

  } catch(e) {
    // Ajouté APRÈS ce qui a déjà pu s'afficher (plans des lots précédents) :
    // un échec en cours de route ne fait plus disparaître ce qui a déjà réussi.
    out.insertAdjacentHTML('beforeend', `<div class="error-box" style="display:block;margin-top:14px">Erreur : ${e.message}</div>`);
  } finally {
    if (prog) prog.stop();
    const pb2 = document.getElementById('sbProgBar2'); if (pb2) setTimeout(() => { pb2.style.display = 'none'; }, 600);
    btn.disabled = false;
    document.getElementById('storyboardSpinner2').style.display = 'none';
    document.getElementById('storyStoryboardText').textContent = 'Générer le storyboard visuel';
  }
}

// Registre global des textes à copier (évite les problèmes d'encodage HTML)
window._copyStore = window._copyStore || {};

function copyText(btn, text) {
  // Si text est une clé du registre, récupérer le vrai texte
  let realText = text;
  if (typeof text === 'string' && text.startsWith('__copykey_') && window._copyStore[text]) {
    realText = window._copyStore[text];
  }
  // Sécurité : si realText n'est pas une string valide, ne rien faire
  if (typeof realText !== 'string') {
    console.error('copyText: texte invalide');
    return;
  }
  const label = btn.innerHTML;
  // .copie-ok : confirmation en émeraude (doctrine de la palette, --emerald
  // dans css/style.css), retirée en même temps que le libellé d'origine.
  const done = () => {
    btn.textContent = '✓ Copié !';
    btn.classList.add('copie-ok');
    setTimeout(() => { btn.innerHTML = label; btn.classList.remove('copie-ok'); }, 2000);
  };
  navigator.clipboard.writeText(realText).then(done).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = realText; ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch(e) {}
    document.body.removeChild(ta);
    done();
  });
}

// Enregistre un texte et retourne sa clé
// Retire les hashtags (#mot) d'un texte de légende
function sansHashtags(txt) {
  if (!txt) return '';
  return txt.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/[ \t]{2,}/g, ' ').replace(/\s+\n/g, '\n').trim();
}
function storeCopyText(text) {
  const key = '__copykey_' + (window._copyKeyCounter = (window._copyKeyCounter || 0) + 1);
  window._copyStore[key] = text;
  return key;
}

// ── PARTAGE NATIF (menu du téléphone : WhatsApp, Instagram, etc.) ──
async function shareText(btn, text) {
  // Récupérer le vrai texte si c'est une clé du registre
  let realText = text;
  if (typeof text === 'string' && text.startsWith('__copykey_') && window._copyStore[text]) {
    realText = window._copyStore[text];
  }
  if (typeof realText !== 'string') { console.error('shareText: texte invalide'); return; }
  realText = realText.replace(/\u200B/g, '').trim();

  // API de partage native (mobile)
  if (navigator.share) {
    try {
      await navigator.share({ text: realText + '\n\nCréé avec Scriptura' });
    } catch(e) { /* l'utilisateur a annulé, on ne fait rien */ }
  } else {
    // Repli desktop : copier dans le presse-papier + message
    try {
      await navigator.clipboard.writeText(realText);
      const label = btn.innerHTML;
      btn.textContent = '✓ Copié (partage indispo)';
      setTimeout(() => btn.innerHTML = label, 2500);
    } catch(err) {
      alert('Le partage n\'est pas disponible sur cet appareil.');
    }
  }
}

// Partage du récit complet
async function shareStory(btn) {
  const text = document.getElementById('storyOutput').dataset.fulltext || '';
  await shareText(btn, text);
}

// Partage d'une idée
async function shareIdea(index, btn) {
  const idea = generatedIdeas[index];
  if (!idea) return;
  const text = idea.titre + '\n\nAngle : ' + idea.angle + '\n\nPourquoi ça marche : ' + idea.pourquoi + '\n\nHook : ' + idea.hook;
  await shareText(btn, text);
}

// ═══════════════════════════════════════════════════════════
//  GÉNÉRATION D'IMAGE, pont vers ChatGPT ou Gemini
// ═══════════════════════════════════════════════════════════
// Ouvre une boîte de dialogue, copie le prompt, puis ouvre l'app choisie.
let _promptAGenerer = '';

// Icônes SVG pour les boutons Copier / Partager
const ICON_COPY = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ICON_SHARE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>';
const ICON_PDF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';

// Logos ChatGPT et Gemini pour le sélecteur de génération d'image
const LOGO_CHATGPT = `<svg viewBox="0 0 24 24" width="26" height="26" fill="#fff"><path d="M22.28 9.82a5.98 5.98 0 0 0-.52-4.91 6.05 6.05 0 0 0-6.51-2.9A6.07 6.07 0 0 0 4.98 4.18a5.98 5.98 0 0 0-3.99 2.9 6.05 6.05 0 0 0 .74 7.1 5.98 5.98 0 0 0 .51 4.91 6.05 6.05 0 0 0 6.52 2.9A5.98 5.98 0 0 0 13.26 22a6.05 6.05 0 0 0 5.77-4.2 5.98 5.98 0 0 0 3.99-2.9 6.05 6.05 0 0 0-.74-7.09zm-9.02 12.6a4.48 4.48 0 0 1-2.88-1.04l.14-.08 4.78-2.76a.78.78 0 0 0 .39-.68v-6.74l2.02 1.17a.07.07 0 0 1 .04.06v5.58a4.5 4.5 0 0 1-4.49 4.49zM3.6 18.3a4.47 4.47 0 0 1-.54-3.01l.14.09 4.78 2.76a.78.78 0 0 0 .78 0l5.84-3.37v2.33a.08.08 0 0 1-.03.07l-4.83 2.79a4.5 4.5 0 0 1-6.14-1.65zM2.34 7.9a4.48 4.48 0 0 1 2.34-1.97V11.6a.77.77 0 0 0 .39.68l5.84 3.37-2.02 1.17a.07.07 0 0 1-.07 0l-4.83-2.79A4.5 4.5 0 0 1 2.34 7.9zm16.6 3.86l-5.84-3.37 2.02-1.16a.07.07 0 0 1 .07 0l4.83 2.78a4.49 4.49 0 0 1-.68 8.1v-5.67a.77.77 0 0 0-.4-.68zm2.01-3.02l-.14-.09-4.78-2.76a.78.78 0 0 0-.78 0L9.4 9.26V6.93a.08.08 0 0 1 .03-.07l4.83-2.79a4.49 4.49 0 0 1 6.68 4.65zM8.3 12.86l-2.02-1.17a.07.07 0 0 1-.04-.06V6.05a4.49 4.49 0 0 1 7.37-3.44l-.14.08-4.78 2.76a.78.78 0 0 0-.39.68zm1.1-2.37l2.6-1.5 2.6 1.5v3l-2.6 1.5-2.6-1.5z"/></svg>`;
const LOGO_GEMINI = `<svg viewBox="0 0 24 24" width="26" height="26"><defs><linearGradient id="gemGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#4285F4"/><stop offset="50%" stop-color="#9B72CB"/><stop offset="100%" stop-color="#D96570"/></linearGradient></defs><path fill="url(#gemGrad)" d="M12 2c.34 4.9 4.8 9.36 9.7 9.7v.6C16.8 12.64 12.34 17.1 12 22h-.6C11.06 17.1 6.6 12.64 1.7 12.3v-.6C6.6 11.36 11.06 6.9 11.4 2z"/></svg>`;

// Génère le bloc "Générer l'image : [logo ChatGPT] [logo Gemini]" pour un prompt donné.
// promptKey est une clé du registre _copyStore (via storeCopyText).
function blocGenImage(promptKey, montreProduit) {
  // TROU REPÉRÉ SUR LE STORYBOARD DU MODE SCRIPT. Les plans qui montrent le
  // produit disent, dans leur prompt, « the product shown in the reference
  // image ». C'est juste quand l'image est générée PAR L'APP : elle joint la
  // photo elle-même. Mais ces deux boutons-là copient le prompt et ouvrent
  // ChatGPT ou Gemini, qui n'ont AUCUNE photo. Sans le dire, le créateur
  // colle un prompt qui parle d'une image de référence absente, et le modèle
  // invente un produit : le sosie qu'on refuse depuis le début, arrivé par la
  // porte de derrière.
  const note = montreProduit
    ? `<p class="genimg-produit-note">Ce plan montre ton vrai produit. Ici, joins ta photo au message
       ChatGPT ou Gemini, sinon il en inventera un. Avec « Générer la vidéo », l'app l'envoie toute seule.</p>`
    : '';
  return `<div class="genimg-inline">
    <span class="genimg-inline-label">Générer l'image :</span>
    <button class="genimg-logo-btn" title="Ouvrir dans ChatGPT" onclick="genImageDirect('chatgpt', '${promptKey}')">${LOGO_CHATGPT}</button>
    <button class="genimg-logo-btn" title="Ouvrir dans Gemini" onclick="genImageDirect('gemini', '${promptKey}')">${LOGO_GEMINI}</button>
  </div>${note}`;
}

// Clic direct sur un logo : copie le prompt + ouvre l'app choisie (sans boîte de dialogue)
function genImageDirect(cible, promptKey) {
  let texte = promptKey;
  if (typeof promptKey === 'string' && promptKey.startsWith('__copykey_') && window._copyStore[promptKey]) {
    texte = window._copyStore[promptKey];
  }
  texte = (texte || '').replace(/\u200B/g, '').trim();

  // Le prompt contient déjà le style + le format choisis avant génération
  // (footer ajouté par assainirPromptVisuel) : on le copie tel quel.

  // Copier en parallèle (sans bloquer l'ouverture de l'app)
  try { navigator.clipboard.writeText(texte); } catch(e) {}

  let appUrl, webUrl;
  if (cible === 'chatgpt') {
    appUrl = 'chatgpt://?q=' + encodeURIComponent(texte);
    webUrl = 'https://chatgpt.com/?q=' + encodeURIComponent(texte);
  } else {
    appUrl = 'googlegemini://';
    webUrl = 'https://gemini.google.com/app';
  }

  // Repli vers le site si l'app ne s'ouvre pas
  const bascule = setTimeout(() => {
    if (!document.hidden) { window.location.href = webUrl; }
  }, 1500);
  const annuler = () => { clearTimeout(bascule); cleanup(); };
  const onHide = () => { if (document.hidden) annuler(); };
  function cleanup() {
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('blur', annuler);
    window.removeEventListener('pagehide', annuler);
  }
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('blur', annuler);
  window.addEventListener('pagehide', annuler);

  window.location.href = appUrl;
}

function ouvrirGenImage(promptText) {
  // Récupérer le vrai texte si c'est une clé du registre
  let realText = promptText;
  if (typeof promptText === 'string' && promptText.startsWith('__copykey_') && window._copyStore[promptText]) {
    realText = window._copyStore[promptText];
  }
  _promptAGenerer = (realText || '').replace(/\u200B/g, '').trim();
  const modal = document.getElementById('genImageModal');
  if (modal) modal.classList.add('active');
}

function fermerGenImage() {
  const modal = document.getElementById('genImageModal');
  if (modal) modal.classList.remove('active');
}

// Copie le prompt puis ouvre l'app choisie (chatgpt / gemini)
function lancerGenImage(cible) {
  const texte = _promptAGenerer;

  // 1. Copier le prompt EN PARALLÈLE (sans attendre, sinon iOS bloque l'ouverture d'app)
  try { navigator.clipboard.writeText(texte); } catch(e) { /* silencieux */ }

  // 2. Préparer les liens
  let appUrl, webUrl;
  if (cible === 'chatgpt') {
    appUrl = 'chatgpt://?q=' + encodeURIComponent(texte);
    webUrl = 'https://chatgpt.com/?q=' + encodeURIComponent(texte);
  } else {
    appUrl = 'googlegemini://';  // schéma de l'app Gemini dédiée (app séparée depuis février 2025)
    webUrl = 'https://gemini.google.com/app';
  }

  fermerGenImage();

  // 3. Repli vers le site UNIQUEMENT si rien ne s'est passé (ni app ouverte, ni dialogue affiché).
  // Le blur (perte de focus) détecte aussi le dialogue iOS "Ouvrir dans..." → on annule le repli
  // pour respecter le choix de l'utilisateur s'il annule.
  const bascule = setTimeout(() => {
    if (!document.hidden) { window.location.href = webUrl; }
  }, 1500);
  const annuler = () => { clearTimeout(bascule); cleanup(); };
  const onHide = () => { if (document.hidden) annuler(); };
  function cleanup() {
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('blur', annuler);
    window.removeEventListener('pagehide', annuler);
  }
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('blur', annuler);      // le dialogue iOS fait perdre le focus → annule le repli
  window.addEventListener('pagehide', annuler);

  // 4. Ouvrir l'app IMMÉDIATEMENT (synchrone, dans le contexte du clic, exigé par iOS)
  window.location.href = appUrl;
}

// ═══════════════════════════════════════════════════════════
//  BARRE DE PROGRESSION ESTIMÉE (storyboard)
// ═══════════════════════════════════════════════════════════
// La barre monte de façon crédible vers 90% pendant que l'IA travaille,
// puis saute à 100% PILE quand le storyboard est prêt et affiché.
// 100% = storyboard visible, toujours.
function createProgress(setLabel, dureeEstimee) {
  let pct = 0;
  let timer = null;
  const DUREE_ESTIMEE = dureeEstimee || 9000; // durée moyenne estimée (défaut ~9s)
  const debut = Date.now();

  function tick() {
    const ecoule = Date.now() - debut;
    // Courbe qui ralentit en approchant 90% (asymptote)
    const ratio = ecoule / DUREE_ESTIMEE;
    const cible = 90 * (1 - Math.exp(-ratio * 1.8)); // monte vers 90% sans jamais dépasser
    pct = Math.min(90, Math.max(pct, cible));
    setLabel(Math.round(pct));
    timer = setTimeout(tick, 120);
  }

  return {
    start() { pct = 0; setLabel(0); tick(); },
    // Termine : saute à 100% (à appeler quand le storyboard est affiché)
    finish() {
      if (timer) clearTimeout(timer);
      pct = 100;
      setLabel(100);
    },
    stop() { if (timer) clearTimeout(timer); },
    // No-op : cette barre est une pure estimation de temps, sans notion de
    // jalon ou de flux. Présents uniquement pour que TOUT appelant puisse
    // appeler ces deux méthodes sans jamais avoir à savoir laquelle des deux
    // barres (estimée ou réelle, voir creerProgressionReelle) est active.
    etapeTerminee() {},
    etapeFluxProgres() {}
  };
}

// ═══════════════════════════════════════════════════════════
//  BARRE DE PROGRESSION RÉELLE (phases à jalons + flux continu)
// ═══════════════════════════════════════════════════════════
// Contrairement à createProgress ci-dessus (estimation de temps pure, qui
// monte tout seul même si le serveur est bloqué), celle-ci reflète le VRAI
// travail en cours (retour direct du propriétaire : "que le pourcentage
// progresse réellement au rythme réel du travail de génération") :
// - chaque étape ATOMIQUE (pas de flux, ex. le brief ou la critique) fait
//   sauter le % à sa borne haute dès qu'elle se termine VRAIMENT
//   (etapeTerminee), jamais avant ;
// - l'étape qui fait le vrai gros du travail (l'écriture, en flux via
//   onApercu/api/generate.js, voir js/api.js callAI) avance en CONTINU,
//   proportionnellement aux caractères RÉELLEMENT reçus du modèle jusqu'ici
//   (etapeFluxProgres) : si le réseau ou le modèle cale, le % cale aussi,
//   jamais une fausse impression de mouvement.
// `poidsEtapes` : poids relatif de chaque étape du pipeline. On utilise le
// max_tokens de l'appel qui la compose comme proxy (le meilleur repère
// disponible du temps réel qu'elle prendra), pas une durée devinée à la main.
// `dureeEstimeeTotale` (optionnel, ms) : calibre le FLUAGE ci-dessous ; à
// défaut, ~8s par étape (repère raisonnable pour un appel IA courant).
//
// Retour direct du propriétaire : sur une étape ATOMIQUE un peu longue (le
// brief, la critique, la révision…), le % restait figé du début à la fin de
// l'appel puis sautait d'un coup, donnant l'impression que "ça ne bouge
// qu'à la fin" alors que l'IA travaille depuis le début de l'étape. Un
// FLUAGE comble maintenant cette attente : pendant qu'une étape est en
// cours SANS jalon ni flux reçu, le % avance tout seul vers la borne haute
// de CETTE étape (jamais au-delà, jamais 100%), sur une courbe qui ralentit
// en approchant la borne (même principe que createProgress ci-dessus, mais
// bornée à la bande de l'étape courante au lieu de toute la barre). Dès
// qu'un jalon réel (etapeTerminee) ou un flux réel (etapeFluxProgres)
// arrive, il prend le dessus (appliquer() est monotone, le plus grand des
// deux gagne) : le fluage ne fait jamais mentir un jalon réel, il comble
// seulement le silence entre deux jalons.
function creerProgressionReelle(setPct, poidsEtapes, dureeEstimeeTotale) {
  const total = poidsEtapes.reduce((s, w) => s + w, 0) || 1;
  const cumul = [0];
  poidsEtapes.forEach(w => cumul.push(cumul[cumul.length - 1] + w));
  const dureeTotale = dureeEstimeeTotale || poidsEtapes.length * 8000;

  let etapeCourante = 0;
  let dernierPct = 0;
  let debutEtape = Date.now();
  let timerFluage = null;
  function appliquer(p) {
    // Jamais en arrière, jamais 100% avant finish() (réservé à la vraie fin
    // du pipeline, voir plus bas) : un jalon intermédiaire ne doit jamais
    // laisser croire que c'est terminé.
    dernierPct = Math.max(dernierPct, Math.min(99, Math.round(p)));
    setPct(dernierPct);
  }
  function tickFluage() {
    const basIdx = Math.min(etapeCourante, cumul.length - 1);
    const hautIdx = Math.min(etapeCourante + 1, cumul.length - 1);
    const bas = cumul[basIdx] / total, haut = cumul[hautIdx] / total;
    const dureeEtape = Math.max(1000, ((poidsEtapes[basIdx] || 1) / total) * dureeTotale);
    const ratio = (Date.now() - debutEtape) / dureeEtape;
    // Va jusqu'à 92% de la bande de l'étape en cours, jamais plus : seul un
    // jalon réel peut franchir cette borne (etapeTerminee/etapeFluxProgres).
    const cibleBande = bas + Math.min(0.92, 1 - Math.exp(-ratio * 1.5)) * (haut - bas);
    appliquer(cibleBande * 100);
    timerFluage = setTimeout(tickFluage, 200);
  }
  return {
    // Marque l'étape `i` (0-based) comme réellement terminée : le % saute
    // au moins à sa borne haute. Monotone (jamais en arrière), sans effet
    // si `i` a déjà été dépassée.
    etapeTerminee(i) {
      etapeCourante = Math.max(etapeCourante, i + 1);
      debutEtape = Date.now();
      appliquer((cumul[etapeCourante] / total) * 100);
    },
    // Progression CONTINUE à l'intérieur de l'étape `i`, celle qui reçoit
    // un flux : `fraction` (0..1) = travail réellement reçu jusqu'ici pour
    // cette étape (voir fractionFlux ci-dessous).
    etapeFluxProgres(i, fraction) {
      const bas = cumul[i] / total, haut = cumul[i + 1] / total;
      appliquer((bas + Math.min(1, Math.max(0, fraction)) * (haut - bas)) * 100);
    },
    start() {
      dernierPct = 0; etapeCourante = 0; debutEtape = Date.now(); setPct(0);
      if (timerFluage) clearTimeout(timerFluage);
      tickFluage();
    },
    // Termine : saute à 100% (à appeler quand le résultat est réellement affiché).
    finish() {
      if (timerFluage) clearTimeout(timerFluage);
      dernierPct = 100; setPct(100);
    },
    stop() { if (timerFluage) clearTimeout(timerFluage); }
  };
}

// Estimation grossière de la longueur de texte à attendre pour UN appel IA
// donné, à partir de son max_tokens (le seul repère disponible avant coup) :
// sert UNIQUEMENT à calibrer la vitesse d'avancement du %, jamais à couper
// la génération réelle. ~3.3 caractères par token en français (mesuré sur
// les générations Scriptura). La fraction est de toute façon plafonnée à 1
// si le texte réellement reçu dépasse cette estimation (le modèle a écrit
// plus long que prévu, ça arrive), le % ne dépasse simplement jamais la
// borne haute de l'étape avant qu'elle soit vraiment marquée terminée.
function fractionFlux(bufferLength, maxTokens) {
  const caracteresCibles = Math.max(200, maxTokens * 3.3);
  return Math.min(1, bufferLength / caracteresCibles);
}

function copyStory(btn) {
  const text = document.getElementById('storyOutput').dataset.fulltext || '';
  const label = btn.innerHTML;
  const confirmer = () => {
    btn.textContent = '✓ Copié !';
    btn.classList.add('copie-ok');
    setTimeout(() => { btn.innerHTML = label; btn.classList.remove('copie-ok'); }, 2000);
  };
  navigator.clipboard.writeText(text).then(confirmer).catch(() => {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); document.body.removeChild(ta);
    confirmer();
  });
}
