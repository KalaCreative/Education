/* =====================================================================
   Kala Creative LMS - lapisan sinkronisasi Supabase
   Dimuat SEBELUM script utama di index.html. Semua akses ke variabel
   aplikasi (D, ME, PUB, save, render, ...) terjadi di dalam fungsi,
   yaitu setelah script utama selesai dijalankan.

   Pembagian data:
   - site_content  : konten publik website (kursus, materi, agenda, dll.)
   - profiles      : akun pengguna (username, nama, role)
   - progress      : progres belajar tiap peserta
   - results       : hasil pre-test / post-test
   - certificates  : link e-sertifikat (hanya terlihat oleh pemiliknya)
   - registrations : pendaftar pelatihan (hanya admin yang bisa membaca)
   - messages      : pesan dari halaman Kontak (hanya admin yang bisa membaca)
   - Storage "media": gambar & PDF yang diunggah admin/trainer
   ===================================================================== */
(function () {
  'use strict';

  const CFG = window.KALA_CONFIG || {};
  const K = { on: false, client: null, counts: null, lb: null };
  window.KalaSync = K;

  const configured = CFG.SUPABASE_URL && CFG.SUPABASE_KEY && !/ISI_/.test(CFG.SUPABASE_URL + CFG.SUPABASE_KEY);
  if (configured && window.supabase && window.supabase.createClient) {
    try {
      K.client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
      });
      K.on = true;
    } catch (e) { console.error('[KalaSync] gagal membuat client', e); }
  }
  const sb = () => K.client;
  const DOMAIN = CFG.EMAIL_DOMAIN || 'kala-lms.app';
  const toEmail = u => String(u).trim().toLowerCase() + '@' + DOMAIN;

  /* ---------- util ---------- */
  const SJ = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x))
    ? Object.keys(x).sort().reduce((o, key) => (o[key] = x[key], o), {}) : x);
  const syncKeys = () => PUB.filter(k => k !== 'certs');
  const isStaff = () => !!ME && (ME.role === 'admin' || ME.role === 'trainer');
  const isAdmin = () => !!ME && ME.role === 'admin';
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('Waktu tunggu habis')), ms))]);
  let status = '';

  /* snapshot data di server, untuk mendeteksi perubahan */
  let remoteHash = {};
  let remoteRows = { res: {}, regs: {}, msgs: {}, certs: {} };
  let remoteProg = null;
  let remoteUsers = {};

  const resObj = r => ({ id: r.id, uid: r.uid, qid: r.qid, score: +r.score || 0, pass: !!r.pass, date: r.date || '' });

  function cacheLocal() {
    try { const c = {}; PUB.forEach(k => c[k] = D[k]); c.pub = D.pub; localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) { /* cache penuh: abaikan */ }
  }
  function clearPrivate() {
    D.users = []; D.res = []; D.regs = []; D.msgs = []; D.prog = {}; D.certs = [];
    remoteRows = { res: {}, regs: {}, msgs: {}, certs: {} }; remoteProg = null; remoteUsers = {};
  }

  /* ---------- memuat data ---------- */
  async function loadPublic() {
    const [c, cnt, lb] = await Promise.all([
      sb().from('site_content').select('key,data'),
      sb().rpc('event_counts'),
      sb().rpc('get_leaderboard')
    ]);
    if (c.error) throw c.error;
    remoteHash = {};
    const keys = syncKeys();
    (c.data || []).forEach(r => {
      if (keys.includes(r.key)) { remoteHash[r.key] = SJ(r.data); D[r.key] = r.data; }
    });
    /* lengkapi field baru yang belum ada di data lama */
    const s0 = seed();
    Object.keys(s0.site).forEach(k => { if (D.site[k] === undefined) D.site[k] = s0.site[k]; });
    keys.forEach(k => { if (D[k] === undefined || D[k] === null) D[k] = s0[k]; });
    K.counts = cnt.error ? null : Object.fromEntries((cnt.data || []).map(x => [x.event, +x.total]));
    K.lb = lb.error ? null : (lb.data || []);
    clearPrivate();
    cacheLocal();
  }

  async function attachSession(user) {
    const { data: p, error } = await sb().from('profiles').select('id,username,name,role').eq('id', user.id).single();
    if (error || !p) throw error || new Error('Profil tidak ditemukan');
    ME = { id: p.id, u: p.username, name: p.name, role: p.role };
    await loadPrivate();
    return ME;
  }

  async function loadPrivate() {
    const staff = isStaff(), admin = isAdmin();
    const [pg, rs, ce, us, rg, ms] = await Promise.all([
      sb().from('progress').select('enr,done').eq('user_id', ME.id).maybeSingle(),
      sb().from('results').select('id,user_id,qid,score,pass,date').order('created_at', { ascending: true }),
      sb().from('certificates').select('id,data'),
      staff ? sb().from('profiles').select('id,username,name,role').order('created_at', { ascending: true }) : null,
      admin ? sb().from('registrations').select('id,data').order('created_at', { ascending: true }) : null,
      admin ? sb().from('messages').select('id,data').order('created_at', { ascending: true }) : null
    ]);
    clearPrivate();

    const prog = { enr: (pg && pg.data && pg.data.enr) || [], done: (pg && pg.data && pg.data.done) || [] };
    D.prog[ME.id] = prog; remoteProg = SJ(prog);

    D.res = ((rs && rs.data) || []).map(r => ({ id: r.id, uid: r.user_id, qid: r.qid, score: r.score, pass: r.pass, date: r.date }));
    D.res.forEach(r => remoteRows.res[r.id] = SJ(resObj(r)));

    D.certs = ((ce && ce.data) || []).map(x => ({ ...x.data, id: x.id }));
    D.certs.forEach(c => remoteRows.certs[c.id] = SJ(c));

    if (staff && us && us.data) {
      D.users = us.data.map(p => ({ id: p.id, u: p.username, name: p.name, role: p.role }));
      D.users.forEach(u => remoteUsers[u.id] = SJ({ name: u.name, role: u.role }));
    } else D.users = [ME];

    if (admin) {
      D.regs = ((rg && rg.data) || []).map(x => ({ ...x.data, id: x.id }));
      D.regs.forEach(r => remoteRows.regs[r.id] = SJ(r));
      D.msgs = ((ms && ms.data) || []).map(x => ({ ...x.data, id: x.id }));
      D.msgs.forEach(m => remoteRows.msgs[m.id] = SJ(m));
    }
  }

  async function refreshPublicCounters() {
    try {
      const [cnt, lb] = await Promise.all([sb().rpc('event_counts'), sb().rpc('get_leaderboard')]);
      if (!cnt.error) K.counts = Object.fromEntries((cnt.data || []).map(x => [x.event, +x.total]));
      if (!lb.error) K.lb = lb.data || [];
    } catch (e) { /* abaikan */ }
  }

  /* ---------- init ---------- */
  K.init = async function () {
    if (!K.on) { status = 'Supabase belum dikonfigurasi (isi config.js).'; return; }
    try {
      await withTimeout(loadPublic(), 12000);
      const { data } = await sb().auth.getSession();
      if (data && data.session) {
        try { await withTimeout(attachSession(data.session.user), 12000); K.push({ onlyMissing: true }); }
        catch (e) { console.warn('[KalaSync] sesi tidak valid', e); ME = null; clearPrivate(); }
      }
    } catch (e) {
      console.error('[KalaSync]', e);
      status = 'Gagal memuat data dari Supabase: ' + (e.message || e) + '. Menampilkan data cadangan di browser.';
    }
    sb().auth.onAuthStateChange(ev => {
      if (ev === 'SIGNED_OUT' && ME) { ME = null; clearPrivate(); render(); }
    });
  };

  /* ---------- auth ---------- */
  K.login = async function (u, p) {
    if (!K.on) return { error: 'Supabase belum dikonfigurasi. Isi config.js terlebih dahulu.' };
    const email = u.indexOf('@') > -1 ? u.trim().toLowerCase() : toEmail(u);
    const { data, error } = await sb().auth.signInWithPassword({ email, password: p });
    if (error) {
      if (/invalid login/i.test(error.message)) return { error: 'Username atau kata sandi salah.' };
      if (/not confirmed/i.test(error.message)) return { error: 'Email akun belum dikonfirmasi. Matikan "Confirm email" di pengaturan Supabase Auth.' };
      return { error: 'Gagal masuk: ' + error.message };
    }
    try { await attachSession(data.user); }
    catch (e) { return { error: 'Profil tidak dapat dimuat: ' + (e.message || e) }; }
    K.push({ onlyMissing: true });
    return { me: ME };
  };

  K.register = async function (name, u, p) {
    if (!K.on) return { error: 'Supabase belum dikonfigurasi. Isi config.js terlebih dahulu.' };
    u = u.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(u)) return { error: 'Username 3-30 karakter: huruf, angka, titik, strip, atau garis bawah (tanpa spasi).' };
    const av = await sb().rpc('username_available', { p_username: u });
    if (!av.error && av.data === false) return { error: 'Username sudah dipakai.' };
    const { data, error } = await sb().auth.signUp({ email: toEmail(u), password: p, options: { data: { username: u, name: name.trim() } } });
    if (error) {
      if (/already registered|already been registered/i.test(error.message)) return { error: 'Username sudah dipakai.' };
      return { error: 'Gagal membuat akun: ' + error.message };
    }
    if (!data.session) return { error: 'Akun dibuat, tetapi belum bisa langsung masuk. Matikan "Confirm email" di Supabase (Authentication > Sign In / Providers > Email), lalu coba masuk.' };
    try { await attachSession(data.user); }
    catch (e) { return { error: 'Akun dibuat, tetapi profil tidak dapat dimuat: ' + (e.message || e) }; }
    return { me: ME };
  };

  K.logout = function () {
    if (K.on) sb().auth.signOut().catch(() => {});
    clearPrivate();
  };

  /* ---------- kirim form publik ---------- */
  K.submitReg = async function (reg) {
    if (!K.on) { D.regs.push(reg); return save() ? { ok: true } : { error: 'penyimpanan penuh' }; }
    const { error } = await sb().from('registrations').insert({
      id: reg.id, event: reg.event || '', name: reg.name || '', wa: reg.wa || '', data: reg
    });
    if (error) {
      if (error.code === '23505') return { dup: true };
      if (/quota_full/.test(error.message || '')) return { error: 'Kuota pelatihan ini sudah penuh.' };
      return { error: error.message };
    }
    if (isAdmin()) { D.regs.push(reg); remoteRows.regs[reg.id] = SJ(reg); }
    refreshPublicCounters();
    return { ok: true };
  };

  K.submitMsg = async function (msg) {
    if (!K.on) { D.msgs.push(msg); return save() ? { ok: true } : { error: 'penyimpanan penuh' }; }
    const { error } = await sb().from('messages').insert({ id: msg.id, data: msg });
    if (error) return { error: error.message };
    if (isAdmin()) { D.msgs.push(msg); remoteRows.msgs[msg.id] = SJ(msg); }
    return { ok: true };
  };

  /* ---------- hapus (eksplisit, bukan lewat perbandingan data) ---------- */
  K.del = async function (k, id) {
    if (!K.on || !ME) return;
    if (k === 'users') {
      const { error } = await sb().rpc('admin_delete_user', { target: id });
      if (error) alert('Gagal menghapus pengguna: ' + error.message); else delete remoteUsers[id];
      return;
    }
    const table = { res: 'results', regs: 'registrations', msgs: 'messages', certs: 'certificates' }[k];
    if (!table) return;
    const { error } = await sb().from(table).delete().eq('id', id);
    if (error) alert('Gagal menghapus data di server: ' + error.message); else delete remoteRows[k][id];
  };

  /* ---------- unggah media (data: URI -> Supabase Storage) ---------- */
  const isDataUri = v => typeof v === 'string' && v.startsWith('data:') && v.length > 2000;
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'application/pdf': 'pdf' };

  async function uploadDataUri(u) {
    const m = /^data:([^;,]+)((?:;[^;,]+)*),([\s\S]*)$/.exec(u);
    if (!m) return u;
    const mime = m[1], isB64 = /;base64/.test(m[2]);
    let bytes;
    if (isB64) { const bin = atob(m[3]); bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); }
    else bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
    let name;
    try {
      const h = await crypto.subtle.digest('SHA-256', bytes);
      name = Array.from(new Uint8Array(h)).slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { name = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
    const path = 'content/' + name + '.' + (EXT[mime] || 'bin');
    const { error } = await sb().storage.from('media').upload(path, new Blob([bytes], { type: mime }), { contentType: mime, upsert: false, cacheControl: '31536000' });
    if (error && !/already exists|duplicate|409/i.test((error.message || '') + (error.statusCode || ''))) throw error;
    return sb().storage.from('media').getPublicUrl(path).data.publicUrl;
  }
  async function uploadMedia() {
    const walk = async o => {
      if (Array.isArray(o)) {
        for (let i = 0; i < o.length; i++) { if (isDataUri(o[i])) o[i] = await uploadDataUri(o[i]); else await walk(o[i]); }
      } else if (o && typeof o === 'object') {
        for (const key of Object.keys(o)) { if (isDataUri(o[key])) o[key] = await uploadDataUri(o[key]); else await walk(o[key]); }
      }
    };
    for (const k of syncKeys()) await walk(D[k]);
  }

  /* ---------- push perubahan ke Supabase ---------- */
  let pushing = false, again = false;
  K.push = function (opts) {
    if (!K.on || !ME) return;
    if (pushing) { again = true; return; }
    pushing = true;
    run(opts || {})
      .then(() => { status = ''; })
      .catch(e => { console.error('[KalaSync] push gagal', e); status = 'Sebagian perubahan belum tersimpan di server: ' + (e.message || e); toastSafe(status); })
      .finally(() => { pushing = false; if (again) { again = false; K.push(); } });
  };
  const toastSafe = t => { try { toast(t); } catch (e) { /* abaikan */ } };

  async function run(o) {
    const admin = isAdmin();

    /* 1. konten website (admin & trainer) */
    if (isStaff()) {
      await uploadMedia();
      for (const k of syncKeys()) {
        const j = SJ(D[k]);
        if (remoteHash[k] === j) continue;
        if (o.onlyMissing && remoteHash[k] !== undefined) continue;
        const { error } = await sb().from('site_content').upsert({ key: k, data: D[k], updated_by: ME.id, updated_at: new Date().toISOString() });
        if (error) throw error;
        remoteHash[k] = j;
      }
      cacheLocal();
    }
    if (o.onlyMissing) return;

    /* 2. progres belajar milik sendiri */
    const mine = D.prog[ME.id];
    if (mine && SJ(mine) !== remoteProg) {
      const { error } = await sb().from('progress').upsert({ user_id: ME.id, enr: mine.enr, done: mine.done, updated_at: new Date().toISOString() });
      if (error) throw error;
      remoteProg = SJ(mine);
    }

    /* 3. hasil assessment */
    let newResult = false;
    for (const r of D.res) {
      const j = SJ(resObj(r)), known = remoteRows.res[r.id];
      if (known === j) continue;
      const row = { id: r.id, user_id: r.uid, qid: r.qid, score: Math.max(0, Math.min(100, +r.score || 0)), pass: !!r.pass, date: r.date || '' };
      if (known === undefined) {
        if (!admin && r.uid !== ME.id) continue;
        const { error } = await sb().from('results').insert(row);
        if (error) throw error;
        newResult = true;
      } else if (admin) {
        const { error } = await sb().from('results').upsert(row);
        if (error) throw error;
      } else continue;
      remoteRows.res[r.id] = j;
    }

    /* 4. khusus admin: pendaftar, pesan, e-sertifikat, pengguna */
    if (admin) {
      for (const r of D.regs) {
        const j = SJ(r); if (remoteRows.regs[r.id] === j) continue;
        const { error } = await sb().from('registrations').upsert({ id: r.id, event: r.event || '', name: r.name || '', wa: r.wa || '', data: r });
        if (error) throw error; remoteRows.regs[r.id] = j;
      }
      for (const m of D.msgs) {
        const j = SJ(m); if (remoteRows.msgs[m.id] === j) continue;
        const { error } = await sb().from('messages').upsert({ id: m.id, data: m });
        if (error) throw error; remoteRows.msgs[m.id] = j;
      }
      for (const c of D.certs) {
        const j = SJ(c); if (remoteRows.certs[c.id] === j) continue;
        const { error } = await sb().from('certificates').upsert({ id: c.id, u: c.u || '', rilis: c.rilis || 'auto', data: c });
        if (error) throw error; remoteRows.certs[c.id] = j;
      }
      for (const u of D.users) {
        const known = remoteUsers[u.id]; if (known === undefined) continue;
        const j = SJ({ name: u.name, role: u.role }); if (known === j) continue;
        const { error } = await sb().from('profiles').update({ name: u.name, role: u.role }).eq('id', u.id);
        if (error) throw error; remoteUsers[u.id] = j;
      }
    }

    if (newResult) {
      await refreshPublicCounters();
      const h = location.hash;
      if (h.startsWith('#/leader') || h.startsWith('#/dash')) render();
    }
  }

  K.statusText = function () {
    if (!K.on) return 'Supabase belum dikonfigurasi. Isi SUPABASE_URL dan SUPABASE_KEY di config.js.';
    let host = '';
    try { host = new URL(CFG.SUPABASE_URL).host; } catch (e) { /* abaikan */ }
    return 'Terhubung ke Supabase (' + host + '). Perubahan konten, kursus, agenda, dan pengaturan tersimpan otomatis dan langsung terlihat oleh semua pengunjung.' + (status ? ' ' + status : '');
  };
})();
