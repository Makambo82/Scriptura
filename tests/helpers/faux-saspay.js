// Faux Supabase (tables paiements + abonnes en mémoire) et faux SasPay,
// partagés par les tests du paiement SasPay.
const CLE_SECRETE = 'sk_test_CLE_TRES_SECRETE_123';

function creerRes() {
  const res = { statutRecu: null, corpsRecu: null };
  res.status = (s) => { res.statutRecu = s; return res; };
  res.json = (b) => { res.corpsRecu = b; return res; };
  return res;
}

// Faux Supabase (tables paiements + abonnes en mémoire) et faux SasPay.
function monde({ statutSaspay = 'SUCCESS', montantSaspay, deviseSaspay, refusCreation = null, verifyHttp = null, charged = null, codeSmsValide = null, confirmHttp = null, avecSenegal = false, signalOtp = false } = {}) {
  // codeSmsValide : le paiement reste PENDING chez SasPay tant que ce code SMS n'a pas été confirmé.
  const etat = { paiements: [], abonnes: [], appelsSaspay: [], corpsCreation: null, entetesCreation: null, confirmations: [], codeConfirme: false };
  const cfgSupabase = { SUPABASE_URL: 'https://exemple.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'cle-service-role-test', SASPAY_SECRET_KEY: CLE_SECRETE, CODE_ADMIN: 'ADMIN-TEST', SASPAY_CATALOGUE_SANS_CACHE: '1' };
  const rep = (corps, ok = true, status = 200) => ({ ok, status, json: async () => corps });

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const methode = (opts.method || 'GET').toUpperCase();
    const corps = opts.body ? JSON.parse(opts.body) : null;

    if (u.startsWith('https://api.saspay.me')) {
      etat.appelsSaspay.push({ u, methode, entetes: opts.headers || {}, corps });
      if (u.endsWith('/pricing/my-rates/')) return rep({ success: true, code: 200, data: avecSenegal ? [...LIGNES_TARIFS_TEST, ligneTarif('SN', 'Sénégal', 'XOF', 'wizall_sn', 'Wizall Money Sénégal'), ligneTarif('SN', 'Sénégal', 'XOF', 'wave_sn', 'Wave Sénégal')] : LIGNES_TARIFS_TEST });
      if (u.endsWith('/payments/softpay/')) {
        etat.corpsCreation = corps; etat.entetesCreation = opts.headers;
        if (refusCreation) return rep({ success: false, message: refusCreation }, false, 400);
        return rep({ success: true, code: 201, data: { id: 'sp-123', status: signalOtp ? 'PENDING_OTP' : 'PENDING', checkout_url: '', instructions: '' } }, true, 201);
      }
      if (/\/payments\/sp-123\/confirm-otp\/$/.test(u)) {
        etat.confirmations.push(corps);
        if (confirmHttp) return rep({ success: false, message: 'indisponible' }, false, confirmHttp);
        if (corps && corps.otp === codeSmsValide) { etat.codeConfirme = true; return rep({ success: true, code: 200, data: {} }); }
        return rep({ success: false, error: { code: 'invalid_otp', message: 'Code OTP invalide ou expiré.' } }, false, 422);
      }
      if (/\/payments\/sp-123\/verify\/$/.test(u)) {
        if (verifyHttp) return rep({ success: false, message: 'indisponible' }, false, verifyHttp);
        const d = { id: 'sp-123', status: (codeSmsValide && !etat.codeConfirme) ? 'PENDING' : statutSaspay, net_amount: '5800.00', currency: deviseSaspay || 'XOF' };
        if (montantSaspay != null) d.amount = String(montantSaspay);
        if (charged != null) d.charged = String(charged);
        return rep({ success: true, code: 200, data: d });
      }
      return rep({ success: false }, false, 404);
    }

    if (u.includes('/rest/v1/abonnes')) {
      const code = decodeURIComponent((/code=ilike\.([^&]+)/.exec(u) || [])[1] || '');
      if (methode === 'GET') return rep(etat.abonnes.filter(a => a.code.toLowerCase() === code.toLowerCase()));
      if (methode === 'POST') { etat.abonnes.push(corps); return rep(null, true, 201); }
      if (methode === 'PATCH') { etat.abonnes.filter(a => a.code.toLowerCase() === code.toLowerCase()).forEach(a => Object.assign(a, corps)); return rep(null, true, 204); }
    }

    if (u.includes('/rest/v1/paiements')) {
      const id = (/[?&]id=eq\.([^&]+)/.exec(u) || [])[1];
      if (methode === 'POST') { etat.paiements.push({ active_le: null, code_acces: null, saspay_id: null, ...corps }); return rep(null, true, 201); }
      const sid = (/[?&]saspay_id=eq\.([^&]+)/.exec(u) || [])[1];
      if (methode === 'GET') return rep(etat.paiements.filter(p => id ? p.id === id : (sid ? p.saspay_id === decodeURIComponent(sid) : true)));
      if (methode === 'PATCH') {
        const cible = etat.paiements.filter(p => p.id === id
          && (!/statut=eq\.en_attente/.test(u) || p.statut === 'en_attente')
          && (!/code_acces=is\.null/.test(u) || p.code_acces == null)
          && (!/or=\(active_le\.is\.null/.test(u) || p.active_le == null || new Date(p.active_le) < new Date(Date.now() - 2 * 60 * 1000))
          && (!/active_le=is\.null/.test(u) || /or=/.test(u) || p.active_le == null));
        cible.forEach(p => Object.assign(p, corps));
        return rep(/return=representation/.test(opts.headers.Prefer || '') ? cible.map(p => ({ ...p })) : null, true, 200);
      }
    }
    return rep({}, true, 200);
  };
  return { etat, env: cfgSupabase };
}

async function chargerLibs() {
  const bust = '?t=' + Date.now() + Math.random();
  const saspay = await import('../../api/_lib/saspay.js' + bust);
  const paiements = await import('../../api/_lib/paiements.js' + bust);
  return { saspay, paiements };
}
function avecEnv(env) { const avant = { ...process.env }; Object.assign(process.env, env); return () => { process.env = avant; }; }

// Lignes au format de GET /pricing/my-rates/ (structure réelle de SasPay).
function ligneTarif(pays, nomPays, devise, reseau, nomReseau, { otp = false, consigne = '', tiers = true, dispo = true } = {}) {
  return {
    country_code: pays, country_name: nomPays, currency: devise, network_code: reseau, network_name: nomReseau,
    payin: { available: dispo, is_custom: false, tiers: tiers ? [{ min_fee: 8, min_amount: 200, max_amount: 100000000, currency: devise, percent: 3.7, fixed: 0, fee_charge_mode: 'ADD_ON' }] : [], otp_required: otp, otp_instructions: consigne },
    payout: { available: true, tiers: [], otp_required: false, otp_instructions: '' }
  };
}
const LIGNES_TARIFS_TEST = [
  ligneTarif('BJ', 'Bénin', 'XOF', 'celtiis_bj', 'Celtiis Cash Bénin'),
  ligneTarif('BJ', 'Bénin', 'XOF', 'mtn_bj', 'MTN Bénin'),
  ligneTarif('BJ', 'Bénin', 'XOF', 'moov_bj', 'Moov Bénin'),
  ligneTarif('CI', "Côte d'Ivoire", 'XOF', 'orange_ci', 'Orange Money CI', { otp: true, consigne: 'Sur votre téléphone, composez #144*82# puis choisissez l\'option 2 pour obtenir votre code de paiement.' }),
  ligneTarif('CI', "Côte d'Ivoire", 'XOF', 'wave_ci', 'Wave CI'),
  ligneTarif('CI', "Côte d'Ivoire", 'XOF', 'mtn_ci', 'MTN MoMo CI'),
  ligneTarif('GH', 'Ghana', 'GHS', 'mtn_gh', 'MTN MoMo Ghana')
];
// Catalogue tel que le construit api/_lib/saspay-catalogue.js sur ces lignes.
const CATALOGUE_TEST = [
  { code: 'BJ', nom: 'Bénin', devise: 'XOF', indicatif: '229', taux: 1, reseaux: [
    { code: 'celtiis_bj', nom: 'Celtiis Cash Bénin', otp: false, otpInstructions: '' },
    { code: 'moov_bj', nom: 'Moov Bénin', otp: false, otpInstructions: '' },
    { code: 'mtn_bj', nom: 'MTN Bénin', otp: false, otpInstructions: '' }] },
  { code: 'CI', nom: "Côte d'Ivoire", devise: 'XOF', indicatif: '225', taux: 1, reseaux: [
    { code: 'mtn_ci', nom: 'MTN MoMo CI', otp: false, otpInstructions: '' },
    { code: 'orange_ci', nom: 'Orange Money CI', otp: true, otpInstructions: 'Composez #144*82#' },
    { code: 'wave_ci', nom: 'Wave CI', otp: false, otpInstructions: '' }] }
];

const CLIENT = { prenom: 'Awa', nom: 'Sossou', email: 'awa@example.com', telephone: '+22997505050', reseau: 'mtn_bj', pays: 'BJ', catalogue: CATALOGUE_TEST };
const CFG_SB = (env) => ({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });


module.exports = { CLE_SECRETE, creerRes, monde, chargerLibs, avecEnv, CLIENT, CFG_SB, ligneTarif, LIGNES_TARIFS_TEST, CATALOGUE_TEST };
