// Uji web UIB L&F di jsdom dengan Supabase tiruan (tanpa menyentuh database asli)
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const ROOT = process.argv[2] || path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

const OWNER = 'aaaaaaaa-0000-0000-0000-000000000001';
const OTHER = 'bbbbbbbb-0000-0000-0000-000000000002';
const now = Date.now();
const iso = d => new Date(now - d * 864e5).toISOString();
function fixtures() {
  return [
    { id: 1, created_at: iso(1), jenis_laporan: 'found', nama_barang: 'Dompet kulit hitam', kategori: 'Perlengkapan Pribadi', lokasi_di_uib: 'Kantin UIB', no_whatsapp_aktif: '081234567890', status: 'aktif', waktu_selesai: null, deskripsi: 'Dompet hitam isi KTM', foto_url: null, user_id: OTHER },
    { id: 2, created_at: iso(2), jenis_laporan: 'lost', nama_barang: 'iPhone 13', kategori: 'Elektronik', lokasi_di_uib: 'Gedung A', no_whatsapp_aktif: '081200000000', status: 'aktif', waktu_selesai: null, deskripsi: 'Case biru', foto_url: 'https://dhhptyzyjiqjhwfayzyh.supabase.co/storage/v1/object/public/foto_barang/' + OWNER + '/123-abc.jpg', user_id: OWNER },
    { id: 3, created_at: iso(40), jenis_laporan: 'found', nama_barang: 'Kunci motor Honda', kategori: 'Kunci & Aksesoris', lokasi_di_uib: 'Parkiran', no_whatsapp_aktif: '6281211111111', status: 'selesai', waktu_selesai: iso(38), deskripsi: '', foto_url: null, user_id: OWNER },
    { id: 4, created_at: iso(10), jenis_laporan: 'found', nama_barang: '<img src=x onerror=alert(1)>', kategori: 'Lainnya', lokasi_di_uib: 'Perpustakaan', no_whatsapp_aktif: '', status: 'selesai', waktu_selesai: iso(9), deskripsi: 'xss', foto_url: null, user_id: OTHER },
  ];
}

function makeEnv({ email, uid, hash = '' }) {
  const dom = new JSDOM(html, { url: 'https://uib-lnf.netlify.app/' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const log = { rpc: [], signUp: [], reset: [], removed: [], updates: [], selects: 0, blobs: [], toasts: [] };
  let rows = fixtures();
  let rtHandler = null;
  const claimsFor = () => {
    const all = [{ laporan_id: 3, nama_pengambil: 'Budi Santoso', npm_pengambil: '2331001' }, { laporan_id: 4, nama_pengambil: 'Siti Aminah', npm_pengambil: '2331002' }];
    if (email === 'admin@uib.edu') return all;
    return all.filter(c => rows.find(r => r.id === c.laporan_id && r.user_id === uid));
  };
  const session = uid ? { user: { id: uid, email } } : null;
  let authCb = null;
  const q = (table) => {
    const res = () => table === 'klaim_barang' ? { data: claimsFor(), error: null } : { data: rows.slice(), error: null };
    const chain = {
      select() { log.selects++; return chain; },
      order() { return Promise.resolve(res()); },
      then(r, j) { return Promise.resolve(res()).then(r, j); },
      update(p) { log.updates.push(p); return { eq: (k, v) => ({ select: () => Promise.resolve({ data: [{ id: v }], error: null }) }) }; },
      delete() { return { eq: (k, v) => ({ select: () => { rows = rows.filter(r => String(r.id) !== String(v)); return Promise.resolve({ data: [{ id: v }], error: null }); } }) }; },
      insert() { return Promise.resolve({ error: null }); },
    };
    return chain;
  };
  w.supabase = { createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: (cb) => { authCb = cb; setTimeout(() => cb(hash.includes('recovery') ? 'PASSWORD_RECOVERY' : 'INITIAL_SESSION', session), 0); },
      signInWithPassword: async () => ({ data: { user: session && session.user }, error: null }),
      signUp: async (a) => { log.signUp.push(a); return { data: { session: null }, error: null }; },
      resetPasswordForEmail: async (e, o) => { log.reset.push([e, o]); return { error: null }; },
      updateUser: async () => ({ error: null }),
      signOut: async () => ({}),
    },
    from: q,
    rpc: async (fn, args) => { log.rpc.push([fn, args]); return { error: null }; },
    storage: { from: () => ({ remove: async (p) => { log.removed.push(...p); return { error: null }; }, upload: async () => ({ error: null }), getPublicUrl: (p) => ({ data: { publicUrl: 'https://x/storage/v1/object/public/foto_barang/' + p } }) }) },
    channel: () => ({ on(_, __, h) { rtHandler = h; return this; }, subscribe(cb) { cb('SUBSCRIBED'); return this; } }),
    removeChannel: () => {},
  }) };
  w.lucide = { createIcons() {} };
  w.matchMedia = () => ({ matches: false });
  w.scrollTo = () => {};
  w.confirm = () => true;
  w.URL.createObjectURL = (b) => { log.blobs.push(b); return 'blob:x'; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () { log.download = this.download; };
  let fired = 0;
  w.document.addEventListener('DOMContentLoaded', () => fired++);
  w.eval(appJs);
  setTimeout(() => { if (!fired) w.document.dispatchEvent(new w.Event('DOMContentLoaded')); log.dcl = fired; }, 0);
  const toastObs = new w.MutationObserver(() => log.toasts.push(w.document.getElementById('toast').textContent));
  toastObs.observe(w.document.getElementById('toast'), { childList: true, characterData: true, subtree: true });
  return { w, d: w.document, log, fire: (p) => rtHandler && rtHandler(p), setRows: f => { rows = f(rows); } };
}
const blobText = (w, b) => new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(b); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra = '') { if (cond) { pass++; console.log('  OK  ' + name); } else { fail++; console.log('  GAGAL ' + name + ' ' + extra); } }
function click(env, sel) { const el = env.d.querySelector(sel); el.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true })); }
function submit(env, id) { env.d.getElementById(id).dispatchEvent(new env.w.Event('submit', { bubbles: true, cancelable: true })); }
function type(env, id, v) { const el = env.d.getElementById(id); el.value = v; el.dispatchEvent(new env.w.Event('input', { bubbles: true })); }

(async () => {
  console.log('== User biasa (pemilik laporan 2 & 3) ==');
  let e = makeEnv({ email: 'yus@uib.edu', uid: OWNER });
  await sleep(50);
  const cat = e.d.getElementById('catalogGrid');
  check('katalog tampil 2 barang aktif', cat.querySelectorAll('.item-card').length === 2);
  check('query tidak lagi pakai select(*)', !/select\('\*'\)/.test(appJs));
  check('nav Dashboard tersembunyi untuk user biasa', e.d.getElementById('navDashboard').style.display === 'none');
  click(e, '.nav-link[data-goto="dashboard"]');
  check('user biasa tidak bisa buka dashboard', !e.d.getElementById('view-dashboard').classList.contains('active'));
  check('indikator Live menyala', e.d.getElementById('livePill').classList.contains('on'));
  click(e, '.filter-btn[data-filter="done"]'); await sleep(10);
  const archiveText = cat.textContent;
  check('arsip milik sendiri tampil nama pengambil', archiveText.includes('Budi Santoso'));
  check('arsip orang lain: nama pengambil terkunci', !archiveText.includes('Siti Aminah') && archiveText.includes('hanya bisa dilihat pemilik'));
  check('XSS di nama barang di-escape', !cat.querySelector('img[src="x"]') && cat.innerHTML.includes('&lt;img'));
  click(e, '.nav-link[data-goto="saya"]'); await sleep(10);
  check('Laporan Saya hanya laporan sendiri (2)', e.d.getElementById('myGrid').querySelectorAll('.item-card').length === 2 && e.d.getElementById('myTotal').textContent === '2');
  check('Laporan Saya: 1 aktif, 1 selesai', e.d.getElementById('myActive').textContent === '1' && e.d.getElementById('myDone').textContent === '1');

  // Saran cocok
  click(e, '.nav-link[data-goto="lapor"]');
  e.d.getElementById('reportType').value = 'lost';
  type(e, 'itemName', 'Dompet hitam');
  type(e, 'itemDescription', 'dompet kulit isi KTM');
  await sleep(300);
  const mp = e.d.getElementById('matchPanel');
  check('saran cocok muncul untuk dompet hilang', mp.style.display === 'block' && mp.textContent.includes('Dompet kulit hitam'), mp.textContent);
  type(e, 'itemName', 'Payung'); type(e, 'itemDescription', 'payung merah'); await sleep(300);
  check('saran cocok hilang untuk barang tidak mirip', mp.style.display === 'none');

  // Klaim
  click(e, '.nav-link[data-goto="saya"]'); await sleep(10);
  click(e, '#myGrid .complete-btn');
  e.d.getElementById('pickerName').value = 'Andi';
  e.d.getElementById('pickerNpm').value = '23A01';
  submit(e, 'completeForm'); await sleep(20);
  check('NPM bukan angka ditolak', e.log.rpc.length === 0);
  e.d.getElementById('pickerNpm').value = '2331005';
  submit(e, 'completeForm'); await sleep(50);
  check('klaim lewat RPC klaim_laporan', e.log.rpc[0] && e.log.rpc[0][0] === 'klaim_laporan' && e.log.rpc[0][1].p_id === 2 && e.log.rpc[0][1].p_npm === '2331005');

  // Hapus laporan ikut hapus foto
  e = makeEnv({ email: 'yus@uib.edu', uid: OWNER }); await sleep(50);
  click(e, '.nav-link[data-goto="saya"]'); await sleep(10);
  click(e, '#myGrid .item-card[data-detail="2"] .delete-btn'); await sleep(50);
  check('hapus laporan juga hapus fotonya di storage', e.log.removed[0] === OWNER + '/123-abc.jpg', JSON.stringify(e.log.removed));

  // Realtime
  const before = e.log.selects;
  e.setRows(r => [{ id: 9, created_at: new Date().toISOString(), jenis_laporan: 'found', nama_barang: 'Botol tumbler', kategori: 'Lainnya', lokasi_di_uib: 'Lab', no_whatsapp_aktif: '0812', status: 'aktif', waktu_selesai: null, deskripsi: '', foto_url: null, user_id: OTHER }, ...r]);
  e.fire({ eventType: 'INSERT', new: { id: 9, nama_barang: 'Botol tumbler', jenis_laporan: 'found', user_id: OTHER } });
  e.fire({ eventType: 'UPDATE', new: { id: 1 } });
  await sleep(600);
  check('realtime: 2 event beruntun = 1 kali ambil data', e.log.selects - before === 2, String(e.log.selects - before));
  check('realtime: barang baru langsung muncul', e.d.getElementById('catalogGrid').textContent.includes('Botol tumbler'), e.d.getElementById('catalogGrid').textContent.slice(0,200));
  check('realtime: notifikasi laporan baru', e.log.toasts.some(t => t.includes('Laporan baru: Botol tumbler')), JSON.stringify(e.log.toasts));

  console.log('== Admin ==');
  e = makeEnv({ email: 'admin@uib.edu', uid: 'cccccccc-0000-0000-0000-000000000003' }); await sleep(50);
  check('nav Dashboard tampil untuk admin', e.d.getElementById('navDashboard').style.display !== 'none');
  click(e, '.nav-link[data-goto="dashboard"]'); await sleep(10);
  check('dashboard terbuka', e.d.getElementById('view-dashboard').classList.contains('active'));
  check('total laporan 4, tingkat klaim 50%', e.d.getElementById('dashTotal').textContent === '4' && e.d.getElementById('dashRate').textContent === '50%');
  check('rata-rata waktu klaim terisi', /hari|jam|menit/.test(e.d.getElementById('dashAvg').textContent), e.d.getElementById('dashAvg').textContent);
  check('grafik bulanan 6 batang', e.d.querySelectorAll('#chartMonthly .bar-col').length === 6);
  check('grafik kategori terisi', e.d.querySelectorAll('#chartCategory .hbar-row').length >= 3);
  click(e, '#exportArchiveBtn');
  const csv = await blobText(e.w, e.log.blobs[0]);
  check('CSV arsip berisi nama & NPM pengambil', csv.includes('Budi Santoso') && csv.includes('2331002') && e.log.download.startsWith('uib-lnf-arsip-klaim-'));
  click(e, '#exportAllBtn');
  const csv2 = await blobText(e.w, e.log.blobs[1]);
  check('CSV semua: 4 baris + header', csv2.trim().split('\r\n').length === 5);
  click(e, '.filter-btn[data-filter="done"]'); await sleep(10);
  click(e, '.reopen-btn'); await sleep(30);
  check('aktifkan lagi lewat RPC aktifkan_lagi', e.log.rpc.some(r => r[0] === 'aktifkan_lagi'));

  console.log('== Belum login: daftar & lupa password ==');
  e = makeEnv({}); await sleep(50);
  check('halaman login aktif', e.d.getElementById('view-login').classList.contains('active'));
  click(e, '.auth-tab[data-auth-tab="register"]');
  check('tab Daftar menampilkan form daftar', e.d.getElementById('registerForm').classList.contains('active'));
  e.d.getElementById('registerName').value = 'Yus';
  e.d.getElementById('registerEmail').value = 'yus@gmail.com';
  e.d.getElementById('registerPassword').value = 'rahasia123';
  e.d.getElementById('registerPassword2').value = 'rahasia123';
  submit(e, 'registerForm'); await sleep(20);
  check('email non-UIB ditolak', e.log.signUp.length === 0);
  e.d.getElementById('registerEmail').value = '2331001@uib.ac.id';
  e.d.getElementById('registerPassword2').value = 'beda';
  submit(e, 'registerForm'); await sleep(20);
  check('password tidak sama ditolak', e.log.signUp.length === 0);
  e.d.getElementById('registerPassword2').value = 'rahasia123';
  submit(e, 'registerForm'); await sleep(20);
  check('daftar email UIB memanggil signUp dengan nama', e.log.signUp[0] && e.log.signUp[0].email === '2331001@uib.ac.id' && e.log.signUp[0].options.data.nama === 'Yus');
  check('setelah daftar kembali ke tab Masuk', e.d.getElementById('loginForm').classList.contains('active'));
  click(e, '.link-btn[data-auth-tab="forgot"]');
  e.d.getElementById('forgotEmail').value = 'yus@uib.edu';
  submit(e, 'forgotForm'); await sleep(20);
  check('lupa password kirim link dengan redirect ke web', e.log.reset[0] && e.log.reset[0][1].redirectTo === 'https://uib-lnf.netlify.app/');

  e = makeEnv({ email: 'yus@uib.edu', uid: OWNER, hash: '#access_token=x&type=recovery' }); await sleep(50);
  check('link reset dari email membuka form password baru', e.d.getElementById('newPasswordForm').classList.contains('active') && e.d.getElementById('view-login').classList.contains('active'));

  console.log(`\nHasil: ${pass} lulus, ${fail} gagal`);
  process.exit(fail ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
