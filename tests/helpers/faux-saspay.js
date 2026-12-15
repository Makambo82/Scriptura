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
function monde({ statutSaspay = 'SUCCESS', montantSaspay, deviseSaspay, refusCreation = null, verifyHttp = null, charged = null } = {}) {
  const etat = { paiements: [], abonnes: [], appelsSaspay: [], corpsCreation: null, entetesCreation: null };
  const cfgSupabase = { SUPABASE_URL: 'https://exemple.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'cle-service-role-test', SASPAY_SECRET_KEY: CLE_SECRETE, CODE_ADMIN: 'ADMIN-TEST' };
  const rep = (corps, ok = true, status = 200) => ({ ok, status, json: async () => corps });

  global.fetch = async (url, opts = {}) => {
    const u = String(url);
    const methode = (opts.method || 'GET').toUpperCase();
    const corps = opts.body ? JSON.parse(opts.body) : null;

    if (u.startsWith('https://api.saspay.me')) {
      etat.appelsSaspay.push({ u, methode, entetes: opts.headers || {}, corps });
      if (u.endsWith('/payments/softpay/')) {
        etat.corpsCreation = corps; etat.entetesCreation = opts.headers;
        if (refusCreation) return rep({ success: false, message: refusCreation }, false, 400);
        return rep({ success: true, code: 201, data: { id: 'sp-123', status: 'PENDING', checkout_url: '', instructions: '' } }, true, 201);
      }
      if (/\/payments\/sp-123\/verify\/$/.test(u)) {
        if (verifyHttp) return rep({ success: false, message: 'indisponible' }, false, verifyHttp);
        const d = { id: 'sp-123', status: statutSaspay, net_amount: '5800.00', currency: deviseSaspay || 'XOF' };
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

const CLIENT = { prenom: 'Awa', nom: 'Sossou', email: 'awa@example.com', telephone: '+22997505050', reseau: 'mtn_bj', pays: 'BJ' };
const CFG_SB = (env) => ({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });


module.exports = { CLE_SECRETE, creerRes, monde, chargerLibs, avecEnv, CLIENT, CFG_SB };
