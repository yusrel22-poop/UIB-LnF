// ================= KONFIGURASI SUPABASE =================
const SUPABASE_URL = 'https://dhhptyzyjiqjhwfayzyh.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_CzOeKPNQ1Auk8fw_I79XFA_CD0EVOPq';
const TABLE_NAME = 'uib_lnf';
const STORAGE_BUCKET = 'foto_barang';
const CLAIM_TABLE = 'klaim_barang'; // nama & NPM pengambil (dikunci RLS: hanya pemilik laporan & admin)
const UIB_EMAIL = /@(uib\.edu|uib\.ac\.id)$/i;
const MAX_UPLOAD_BYTES = 1.9 * 1024 * 1024; // batas bucket 2 MB, sisakan ruang
const ADMIN_EMAIL = 'admin@uib.edu';

const DEFAULT_CATEGORIES = [
    'Dokumen & KTM',
    'Elektronik',
    'Kunci & Aksesoris',
    'Perlengkapan Pribadi'
];

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

document.addEventListener('DOMContentLoaded', function () {
    const PAGE_SIZE = 12;
    let items = [];
    let currentFilter = 'all';
    let currentCategoryFilter = 'all';
    let currentUser = null;
    let selectedPhotoFile = null;
    let loaded = false;
    let visibleCount = PAGE_SIZE;
    let lastKey = '';
    let detailItem = null;
    let claims = {};            // laporan_id -> { nama, npm } (hanya yang boleh dibaca user ini)
    let recoveryMode = false;   // true saat user datang dari link reset password
    let realtimeChannel = null;
    let realtimeTimer = null;
    let pendingInserts = [];
    let editPhotoFile = null;
    // Link reset password dari email membawa type=recovery di URL
    if (/type=recovery/.test(location.hash)) recoveryMode = true;

    function refreshIcons() {
        if (window.lucide && typeof window.lucide.createIcons === 'function') {
            window.lucide.createIcons();
        }
    }

    function escapeHTML(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function isAdmin() {
        return Boolean(currentUser && (currentUser.email || '').toLowerCase() === ADMIN_EMAIL);
    }

    // Pemilik laporan atau admin boleh mengelola (database juga menegakkan aturan ini lewat RLS)
    function canManage(item) {
        return isAdmin() || Boolean(currentUser && item.userId && item.userId === currentUser.id);
    }

    function friendlyError(err) {
        const m = (err && err.message) || String(err || '');
        if (m.startsWith('File harus')) return m;
        if (m.includes('Batas 5 laporan')) return 'Batas 5 laporan per hari tercapai. Coba lagi besok.';
        if (m.includes('row-level security') || m.includes('permission') || m.includes('izin')) return 'Kamu tidak punya izin untuk aksi ini.';
        if (m.includes('cek_panjang') || m.includes('violates check')) return 'Isi laporan terlalu pendek atau terlalu panjang.';
        if (m.includes('maximum allowed size') || m.includes('too large')) return 'Ukuran foto terlalu besar (maks 2 MB).';
        if (m.includes('mime type')) return 'Tipe foto tidak diizinkan (pakai JPG, PNG, atau WebP).';
        if (m.includes('Invalid login')) return 'Email atau password salah.';
        if (m.includes('Email not confirmed')) return 'Email belum dikonfirmasi. Cek inbox email kampus kamu.';
        if (m.includes('Pendaftaran hanya')) return 'Pendaftaran hanya untuk email UIB (@uib.edu / @uib.ac.id).';
        if (m.includes('already registered') || m.includes('already been registered')) return 'Email ini sudah terdaftar. Silakan masuk atau reset password.';
        if (m.includes('Password should') || m.includes('weak')) return 'Password terlalu lemah. Pakai minimal 8 karakter.';
        if (m.includes('rate limit') || m.includes('only request this')) return 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.';
        if (m.includes('npm_pengambil')) return 'NPM harus berupa angka (5-20 digit).';
        if (m.includes('duplicate key') && m.includes('klaim')) return 'Barang ini sudah tercatat diklaim.';
        if (m.includes('Hanya admin')) return 'Hanya admin yang dapat melakukan aksi ini.';
        if (m.toLowerCase().includes('failed to fetch')) return 'Koneksi bermasalah. Periksa internet kamu.';
        return 'Terjadi kesalahan. Coba lagi.';
    }

    // Update/hapus yang ditolak RLS tidak error, hanya 0 baris: deteksi di sini
    function failed(error, data) {
        if (error) { showToast(friendlyError(error)); return true; }
        if (!data || !data.length) { showToast('Kamu tidak punya izin untuk aksi ini.'); return true; }
        return false;
    }

    function showToast(msg) {
        const toast = document.getElementById('toast');
        toast.textContent = msg;
        toast.classList.add('show');
        clearTimeout(window.__toastTimer);
        window.__toastTimer = setTimeout(() => toast.classList.remove('show'), 3000);
    }

    // ================= DARK MODE =================
    const themeBtn = document.getElementById('themeBtn');

    function applyTheme(t) {
        document.documentElement.dataset.theme = t;
        try { localStorage.setItem('theme', t); } catch (e) { /* abaikan */ }
        themeBtn.innerHTML = `<i data-lucide="${t === 'dark' ? 'sun' : 'moon'}"></i>`;
        refreshIcons();
    }

    let savedTheme = null;
    try { savedTheme = localStorage.getItem('theme'); } catch (e) { /* abaikan */ }
    applyTheme(savedTheme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

    themeBtn.addEventListener('click', () => {
        applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    });

    // ================= IKON LUCIDE DINAMIS (cocok per kata utuh) =================
    const ICON_RULES = [
        ['smartphone', ['hp', 'handphone', 'iphone', 'android', 'samsung', 'ponsel']],
        ['laptop', ['laptop', 'macbook', 'notebook', 'tablet', 'ipad']],
        ['cable', ['charger', 'kabel', 'powerbank', 'headset', 'earphone', 'airpods', 'mouse', 'flashdisk']],
        ['id-card', ['ktm', 'ktp', 'sim', 'kartu', 'atm', 'ijazah', 'berkas']],
        ['key-round', ['kunci', 'motor', 'mobil', 'gembok']],
        ['wallet', ['dompet', 'uang']],
        ['backpack', ['tas', 'ransel', 'backpack', 'totebag', 'pouch']],
        ['cup-soda', ['botol', 'tumbler', 'minum']],
        ['glasses', ['kacamata', 'glasses']],
        ['umbrella', ['payung']],
        ['watch', ['jam', 'watch']],
        ['book-open', ['buku', 'catatan', 'pulpen', 'binder']]
    ];

    function getItemLucideIcon(name = '', category = '') {
        const words = `${name} ${category}`.toLowerCase().split(/[^a-z0-9]+/);
        for (const [icon, keys] of ICON_RULES) {
            if (keys.some(k => words.includes(k))) return icon;
        }
        const cat = category.toLowerCase();
        if (cat.includes('dokumen') || cat.includes('ktm')) return 'file-text';
        if (cat.includes('elektronik')) return 'cpu';
        if (cat.includes('kunci') || cat.includes('aksesoris')) return 'sparkles';
        if (cat.includes('perlengkapan')) return 'briefcase';
        return 'package';
    }

    // ================= FORMAT WHATSAPP =================
    function formatWhatsAppNumber(rawPhone) {
        let digits = String(rawPhone || '').replace(/\D/g, '');
        if (!digits) return '';
        if (digits.startsWith('0')) {
            digits = '62' + digits.slice(1);
        } else if (digits.startsWith('8')) {
            digits = '62' + digits;
        }
        return digits;
    }

    function buildWhatsAppUrl(phone, itemName, itemType) {
        const waNumber = formatWhatsAppNumber(phone);
        if (!waNumber) return '';
        const actionText = itemType === 'found'
            ? `Halo, saya ingin mengonfirmasi terkait barang temuan "${itemName}" di UIB L&F.`
            : `Halo, saya ingin mengonfirmasi terkait laporan barang hilang "${itemName}" di UIB L&F.`;
        return `https://wa.me/${waNumber}?text=${encodeURIComponent(actionText)}`;
    }

    // ================= KATEGORI CUSTOM & FILTER DROPDOWN =================
    function toggleCustomCategoryInput(selectEl, groupEl, inputEl) {
        const isOther = selectEl.value === 'Lainnya';
        groupEl.style.display = isOther ? 'block' : 'none';
        inputEl.required = isOther;
        if (!isOther) {
            inputEl.value = '';
        }
    }

    const reportCategorySelect = document.getElementById('itemCategory');
    const customCategoryGroup = document.getElementById('customCategoryGroup');
    const customCategoryInput = document.getElementById('customCategoryInput');

    reportCategorySelect.addEventListener('change', () => {
        toggleCustomCategoryInput(reportCategorySelect, customCategoryGroup, customCategoryInput);
    });

    const editCategorySelect = document.getElementById('editItemCategory');
    const editCustomCategoryGroup = document.getElementById('editCustomCategoryGroup');
    const editCustomCategoryInput = document.getElementById('editCustomCategoryInput');

    editCategorySelect.addEventListener('change', () => {
        toggleCustomCategoryInput(editCategorySelect, editCustomCategoryGroup, editCustomCategoryInput);
    });

    function populateCategoryFilterDropdown() {
        const select = document.getElementById('categoryFilterSelect');
        const previousVal = currentCategoryFilter;

        const dynamicCategories = items
            .map(i => (i.category || '').trim())
            .filter(Boolean);

        const allCategories = Array.from(new Set([...DEFAULT_CATEGORIES, ...dynamicCategories]))
            .sort((a, b) => a.localeCompare(b, 'id'));

        select.innerHTML = `<option value="all">Semua Kategori</option>` +
            allCategories.map(cat => `<option value="${escapeHTML(cat)}">${escapeHTML(cat)}</option>`).join('');

        if (previousVal !== 'all' && allCategories.includes(previousVal)) {
            select.value = previousVal;
        } else {
            currentCategoryFilter = 'all';
            select.value = 'all';
        }
    }

    document.getElementById('categoryFilterSelect').addEventListener('change', function () {
        currentCategoryFilter = this.value;
        renderCatalog();
    });

    // ================= NAVIGASI =================
    function switchPage(pageId) {
        if (!currentUser && pageId !== 'login') {
            pageId = 'login';
        }
        if (pageId === 'dashboard' && !isAdmin()) {
            pageId = 'beranda';
        }

        document.querySelectorAll('.page-view').forEach(page => page.classList.remove('active'));
        const targetPage = document.getElementById('view-' + pageId);
        if (targetPage) targetPage.classList.add('active');

        document.querySelectorAll('.nav-link').forEach(link => {
            link.classList.toggle('active', link.getAttribute('data-goto') === pageId);
        });

        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (pageId === 'katalog') renderCatalog();
        if (pageId === 'saya') renderMyReports();
        if (pageId === 'dashboard') renderDashboard();
        updateStats();
        refreshIcons();
    }

    // ================= AUTH STATE =================
    function updateAuthUI() {
        const portalNav = document.getElementById('portalNav');
        const authBadge = document.getElementById('authBadge');
        const submitBtn = document.getElementById('submitReportBtn');
        const subtitle = document.getElementById('catalogSubtitle');

        if (recoveryMode) {
            // Datang dari link reset password: tampilkan form password baru dulu
            portalNav.style.display = 'none';
            authBadge.style.display = 'none';
            showAuthForm('newpass');
            document.querySelectorAll('.page-view').forEach(page => page.classList.remove('active'));
            document.getElementById('view-login').classList.add('active');
            refreshIcons();
            return;
        }

        document.getElementById('navDashboard').style.display = isAdmin() ? 'inline-flex' : 'none';

        if (currentUser) {
            portalNav.style.display = 'flex';
            authBadge.style.display = 'inline-flex';

            if (isAdmin()) {
                authBadge.classList.add('admin');
                authBadge.innerHTML = `<i data-lucide="shield"></i><span>Admin (${escapeHTML(currentUser.email)})</span>`;
                subtitle.textContent = 'Mode Admin: edit laporan, hapus data tidak valid, catat klaim, atau pantau arsip selesai';
            } else {
                authBadge.classList.remove('admin');
                authBadge.innerHTML = `<i data-lucide="user-check"></i><span>${escapeHTML(currentUser.email)}</span>`;
                subtitle.textContent = 'Cari barang aktif, hubungi via WhatsApp, kelola laporanmu sendiri, atau cek Arsip Selesai';
            }

            submitBtn.disabled = false;

            const activeView = document.querySelector('.page-view.active');
            if (!activeView || activeView.id === 'view-login') {
                switchPage('beranda');
            }
        } else {
            portalNav.style.display = 'none';
            authBadge.style.display = 'none';
            submitBtn.disabled = true;
            switchPage('login');
        }

        updateStats();
        renderCatalog();
        renderMyReports();
        refreshIcons();
    }

    async function initSession() {
        const { data: { session } } = await supabaseClient.auth.getSession();
        currentUser = session ? session.user : null;
        updateAuthUI();

        supabaseClient.auth.onAuthStateChange((event, session) => {
            currentUser = session ? session.user : null;
            if (event === 'PASSWORD_RECOVERY') {
                recoveryMode = true;
            }
            if (!session) {
                items = [];
                claims = {};
                loaded = false;
                stopRealtime();
            } else if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
                // setTimeout supaya tidak deadlock di dalam callback auth
                setTimeout(() => { fetchItems(); startRealtime(); }, 0);
            }
            updateAuthUI();
        });
    }


    document.getElementById('loginForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        const email = document.getElementById('loginEmail').value.trim().toLowerCase();
        const password = document.getElementById('loginPassword').value;

        if (!UIB_EMAIL.test(email) && email !== ADMIN_EMAIL) {
            showToast('Gunakan email resmi UIB (@uib.edu / @uib.ac.id) atau akun admin.');
            return;
        }

        const btn = document.getElementById('loginSubmitBtn');
        btn.disabled = true;
        btn.innerHTML = `<i data-lucide="loader-2"></i><span>Memproses...</span>`;
        refreshIcons();

        const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });

        btn.disabled = false;
        btn.innerHTML = `<i data-lucide="shield-check"></i><span>Masuk &amp; Lanjutkan</span>`;

        if (error) {
            showToast(friendlyError(error));
            refreshIcons();
            return;
        }

        currentUser = data.user;
        updateAuthUI();
        showToast('Berhasil login sebagai ' + data.user.email);
        switchPage('beranda');
    });

    // ================= TAB MASUK / DAFTAR / LUPA PASSWORD =================
    const AUTH_TEXT = {
        login: ['Masuk ke UIB L&F', 'Masuk menggunakan akun civitas untuk melapor, mengedit laporan, memproses klaim, dan mengecek arsip.'],
        register: ['Buat Akun UIB L&F', 'Daftar dengan email kampus. Setelah itu cek inbox untuk link konfirmasi (kalau diminta), lalu masuk.'],
        forgot: ['Lupa Password', 'Masukkan email kampus kamu. Link untuk membuat password baru akan dikirim ke email itu.'],
        newpass: ['Buat Password Baru', 'Ketik password baru untuk akun kamu, lalu simpan.']
    };

    function showAuthForm(name) {
        document.querySelectorAll('.auth-form').forEach(f => f.classList.toggle('active', f.dataset.authForm === name));
        document.querySelectorAll('.auth-tab').forEach(t => t.classList.toggle('active', t.dataset.authTab === name));
        document.querySelector('.auth-tabs').classList.toggle('hidden', name === 'forgot' || name === 'newpass');
        document.getElementById('authTitle').textContent = AUTH_TEXT[name][0];
        document.getElementById('authSubtitle').textContent = AUTH_TEXT[name][1];
        refreshIcons();
    }

    document.querySelectorAll('[data-auth-tab]').forEach(el => {
        el.addEventListener('click', () => showAuthForm(el.dataset.authTab));
    });

    function setBusy(btn, busy, html) {
        btn.disabled = busy;
        if (busy) {
            btn.dataset.html = btn.innerHTML;
            btn.innerHTML = `<i data-lucide="loader-2"></i><span>${html || 'Memproses...'}</span>`;
        } else if (btn.dataset.html) {
            btn.innerHTML = btn.dataset.html;
        }
        refreshIcons();
    }

    document.getElementById('registerForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        const nama = document.getElementById('registerName').value.trim();
        const email = document.getElementById('registerEmail').value.trim().toLowerCase();
        const pass = document.getElementById('registerPassword').value;
        const pass2 = document.getElementById('registerPassword2').value;

        if (!UIB_EMAIL.test(email)) { showToast('Gunakan email kampus (@uib.edu / @uib.ac.id).'); return; }
        if (pass.length < 8) { showToast('Password minimal 8 karakter.'); return; }
        if (pass !== pass2) { showToast('Kedua password tidak sama.'); return; }

        const btn = document.getElementById('registerSubmitBtn');
        setBusy(btn, true, 'Mendaftarkan...');
        const { data, error } = await supabaseClient.auth.signUp({
            email,
            password: pass,
            options: {
                data: { nama },
                emailRedirectTo: location.origin + location.pathname
            }
        });
        setBusy(btn, false);

        if (error) { showToast(friendlyError(error)); return; }

        this.reset();
        if (data.session) {
            showToast('Akun berhasil dibuat. Selamat datang, ' + nama + '!');
        } else {
            showToast('Akun dibuat! Cek email ' + email + ' untuk konfirmasi, lalu masuk.');
            document.getElementById('loginEmail').value = email;
            showAuthForm('login');
        }
    });

    document.getElementById('forgotForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        const email = document.getElementById('forgotEmail').value.trim().toLowerCase();
        if (!UIB_EMAIL.test(email) && email !== ADMIN_EMAIL) { showToast('Gunakan email kampus (@uib.edu / @uib.ac.id).'); return; }

        const btn = document.getElementById('forgotSubmitBtn');
        setBusy(btn, true, 'Mengirim...');
        const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
            redirectTo: location.origin + location.pathname
        });
        setBusy(btn, false);

        if (error) { showToast(friendlyError(error)); return; }
        // Pesan sama untuk email terdaftar/tidak, supaya daftar akun tidak bisa ditebak
        showToast('Kalau email itu terdaftar, link reset sudah dikirim. Cek inbox kamu.');
        showAuthForm('login');
    });

    document.getElementById('newPasswordForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        const pass = document.getElementById('newPassword').value;
        if (pass.length < 8) { showToast('Password minimal 8 karakter.'); return; }

        const btn = document.getElementById('newPasswordBtn');
        setBusy(btn, true, 'Menyimpan...');
        const { error } = await supabaseClient.auth.updateUser({ password: pass });
        setBusy(btn, false);

        if (error) { showToast(friendlyError(error)); return; }
        recoveryMode = false;
        this.reset();
        history.replaceState(null, '', location.pathname);
        showAuthForm('login');
        showToast('Password baru tersimpan.');
        updateAuthUI();
    });

    document.getElementById('logoutBtn').addEventListener('click', async () => {
        await supabaseClient.auth.signOut();
        showToast('Kamu telah keluar.');
        switchPage('login');
    });

    // ================= FETCH DATA DARI SUPABASE =================
    async function fetchItems() {
        const [res, claimRes] = await Promise.all([
            supabaseClient
                .from(TABLE_NAME)
                .select('id, created_at, jenis_laporan, nama_barang, kategori, lokasi_di_uib, no_whatsapp_aktif, status, waktu_selesai, deskripsi, foto_url, user_id')
                .order('id', { ascending: false }),
            // RLS hanya mengembalikan klaim milik laporan user ini (atau semua jika admin)
            supabaseClient
                .from(CLAIM_TABLE)
                .select('laporan_id, nama_pengambil, npm_pengambil')
        ]);
        const { data, error } = res;

        claims = {};
        if (!claimRes.error) {
            (claimRes.data || []).forEach(c => {
                claims[c.laporan_id] = { nama: c.nama_pengambil, npm: c.npm_pengambil };
            });
        }

        if (error) {
            console.error('Supabase fetch error:', error);
            loaded = true;
            showToast('Gagal memuat data dari Supabase.');
            updateStats();
            renderCatalog();
            return;
        }

        items = (data || []).map(row => ({
            id: row.id,
            type: row.jenis_laporan,
            name: row.nama_barang || '',
            category: row.kategori || 'Lainnya',
            location: row.lokasi_di_uib || '',
            description: row.deskripsi || '',
            contact: row.no_whatsapp_aktif || '',
            photoUrl: row.foto_url || '',
            createdAt: row.created_at || '',
            userId: row.user_id || '',
            status: row.status || 'aktif',
            pickerName: (claims[row.id] && claims[row.id].nama) || '',
            pickerNpm: (claims[row.id] && claims[row.id].npm) || '',
            completedAt: row.waktu_selesai || '',
            icon: getItemLucideIcon(row.nama_barang, row.kategori)
        }));
        loaded = true;

        populateCategoryFilterDropdown();
        updateStats();
        renderCatalog();
        renderMyReports();
        if (document.getElementById('view-dashboard').classList.contains('active')) renderDashboard();
        updateMatches();
        refreshIcons();
    }

    // ================= REALTIME: katalog update otomatis =================
    function setLive(on) {
        document.getElementById('livePill').classList.toggle('on', on);
    }

    function startRealtime() {
        if (realtimeChannel) return;
        realtimeChannel = supabaseClient
            .channel('uib-lnf-katalog')
            .on('postgres_changes', { event: '*', schema: 'public', table: TABLE_NAME }, payload => {
                const row = payload.new || {};
                if (payload.eventType === 'INSERT' && row.user_id !== (currentUser && currentUser.id)) {
                    pendingInserts.push(row);
                }
                // Gabungkan banyak perubahan beruntun jadi satu kali ambil data
                clearTimeout(realtimeTimer);
                realtimeTimer = setTimeout(async () => {
                    const baru = pendingInserts.splice(0);
                    await fetchItems();
                    if (baru.length === 1) {
                        showToast(`Laporan baru: ${baru[0].nama_barang || 'barang'} (${baru[0].jenis_laporan === 'found' ? 'ditemukan' : 'dicari'})`);
                    } else if (baru.length > 1) {
                        showToast(`${baru.length} laporan baru masuk.`);
                    }
                    baru.forEach(r => {
                        const card = document.querySelector(`.item-card[data-detail="${r.id}"]`);
                        if (card) card.classList.add('flash');
                    });
                }, 400);
            })
            .subscribe(status => setLive(status === 'SUBSCRIBED'));
    }

    function stopRealtime() {
        if (realtimeChannel) {
            supabaseClient.removeChannel(realtimeChannel);
            realtimeChannel = null;
        }
        setLive(false);
    }

    // ================= NAVIGASI & RIPPLE =================
    document.querySelectorAll('[data-goto]').forEach(el => {
        el.addEventListener('click', function () {
            switchPage(this.getAttribute('data-goto'));
        });
    });

    document.body.addEventListener('click', function (e) {
        const btn = e.target.closest('.btn, .nav-link, .filter-btn');
        if (!btn) return;

        const ripple = document.createElement('span');
        const diameter = Math.max(btn.clientWidth, btn.clientHeight);
        const radius = diameter / 2;
        const rect = btn.getBoundingClientRect();

        ripple.style.width = ripple.style.height = `${diameter}px`;
        ripple.style.left = `${e.clientX - rect.left - radius}px`;
        ripple.style.top = `${e.clientY - rect.top - radius}px`;
        ripple.classList.add('ripple');

        const existing = btn.querySelector('.ripple');
        if (existing) existing.remove();
        btn.appendChild(ripple);
    });

    // ================= STATISTIK & KATALOG =================
    function getActiveItems() {
        return items.filter(i => i.status !== 'selesai');
    }

    function getDoneItems() {
        return items.filter(i => i.status === 'selesai');
    }

    function updateStats() {
        const activeItems = getActiveItems();
        const doneItems = getDoneItems();
        const f = v => loaded ? v : '–';
        document.getElementById('statTotal').textContent = f(activeItems.length);
        document.getElementById('statFound').textContent = f(activeItems.filter(i => i.type === 'found').length);
        document.getElementById('statLost').textContent = f(activeItems.filter(i => i.type === 'lost').length);
        document.getElementById('statDone').textContent = f(doneItems.length);
    }

    function formatDateTime(isoStr) {
        if (!isoStr) return '-';
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return isoStr;
        return d.toLocaleString('id-ID', {
            dateStyle: 'medium',
            timeStyle: 'short'
        });
    }

    function timeAgo(iso) {
        const d = new Date(iso);
        if (!iso || isNaN(d)) return '-';
        const s = (Date.now() - d) / 1000;
        if (s < 60) return 'Baru saja';
        if (s < 3600) return Math.floor(s / 60) + ' menit lalu';
        if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
        if (s < 2592000) return Math.floor(s / 86400) + ' hari lalu';
        return formatDateTime(iso);
    }

    function isNew(iso) {
        const t = new Date(iso).getTime();
        return !isNaN(t) && Date.now() - t < 864e5;
    }

    function createCardHTML(item) {
        const isDone = item.status === 'selesai';
        const isFound = item.type === 'found';
        const admin = isAdmin();
        const manage = canManage(item);
        const iconName = getItemLucideIcon(item.name, item.category);
        const waUrl = buildWhatsAppUrl(item.contact, item.name, item.type);
        const newBadge = (!isDone && isNew(item.createdAt)) ? '<span class="badge-new">BARU</span>' : '';

        let statusBadge = isFound
            ? `<span class="badge-status"><i data-lucide="package-check"></i><span>Ditemukan</span></span>`
            : `<span class="badge-status badge-lost"><i data-lucide="search-x"></i><span>Dicari</span></span>`;

        if (isDone) {
            statusBadge = `<span class="badge-status badge-done"><i data-lucide="archive"></i><span>Arsip Selesai</span></span>`;
        }

        const thumbContent = item.photoUrl
            ? `<img src="${escapeHTML(item.photoUrl)}" alt="${escapeHTML(item.name)}" loading="lazy" onerror="this.style.display='none'; this.nextElementSibling.style.display='grid';">
               <div class="item-icon-placeholder" style="display:none;"><i data-lucide="${iconName}"></i></div>`
            : `<div class="item-icon-placeholder"><i data-lucide="${iconName}"></i></div>`;

        // Nama & NPM hanya dikirim database ke pemilik laporan & admin (tabel klaim_barang + RLS)
        const archiveInfo = isDone
            ? `<div class="archive-box">
                ${item.pickerName
                    ? `<div><strong>Pengambil:</strong> ${escapeHTML(item.pickerName)}</div>
                       <div><strong>NPM:</strong> ${escapeHTML(item.pickerNpm || '-')}</div>`
                    : `<div class="claim-locked">Data pengambil hanya bisa dilihat pemilik laporan &amp; admin.</div>`}
                <div><strong>Waktu Diklaim:</strong> ${escapeHTML(formatDateTime(item.completedAt))}</div>
               </div>`
            : '';

        const whatsappButton = waUrl
            ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp">
                <i data-lucide="message-circle"></i>
                <span>WhatsApp (${escapeHTML(item.contact)})</span>
               </a>`
            : `<button type="button" class="btn btn-outline" disabled>
                <i data-lucide="phone-off"></i>
                <span>Kontak Tidak Tersedia</span>
               </button>`;

        const editButton = (!isDone && manage)
            ? `<button type="button" class="btn btn-outline btn-sm edit-btn" data-id="${item.id}">
                <i data-lucide="pencil"></i>
                <span>Edit</span>
               </button>`
            : '';

        const claimButton = !isDone
            ? !manage ? '' : `<button type="button" class="btn btn-success btn-sm complete-btn" data-id="${item.id}" data-name="${escapeHTML(item.name)}">
                <i data-lucide="user-check"></i>
                <span>Klaim Barang</span>
               </button>`
            : (admin
                ? `<button type="button" class="btn btn-outline btn-sm reopen-btn" data-id="${item.id}">
                    <i data-lucide="rotate-ccw"></i>
                    <span>Aktifkan Lagi</span>
                   </button>`
                : '');

        const adminDeleteButton = manage
            ? `<div class="admin-delete-row">
                <button type="button" class="btn btn-danger btn-sm btn-block delete-btn" data-id="${item.id}" data-name="${escapeHTML(item.name)}">
                    <i data-lucide="trash-2"></i>
                    <span>Hapus Laporan</span>
                </button>
               </div>`
            : '';

        return `
            <div class="item-card" data-detail="${item.id}" tabindex="0">
                <div class="item-thumb">
                    ${statusBadge}
                    ${newBadge}
                    ${thumbContent}
                </div>
                <div class="item-body">
                    <div class="item-category">
                        <i data-lucide="tag"></i>
                        <span>${escapeHTML(item.category)}</span>
                    </div>
                    <h3 class="item-title">${escapeHTML(item.name)}</h3>
                    ${item.description ? `<p class="item-desc">${escapeHTML(item.description)}</p>` : ''}
                    <div class="item-meta">
                        <span class="meta-row">
                            <i data-lucide="map-pin"></i>
                            <span>${escapeHTML(item.location)}</span>
                        </span>
                        <span class="meta-row">
                            <i data-lucide="clock"></i>
                            <span>Diupload: ${escapeHTML(timeAgo(item.createdAt))}</span>
                        </span>
                        ${archiveInfo}
                    </div>
                    <div class="item-footer">
                        ${whatsappButton}
                        <div class="card-secondary-actions">
                            ${editButton}
                            ${claimButton}
                        </div>
                        ${adminDeleteButton}
                    </div>
                </div>
            </div>
        `;
    }

    function renderCatalog() {
        const grid = document.getElementById('catalogGrid');

        // Skeleton selama data belum dimuat
        if (!loaded) {
            grid.innerHTML = '<div class="skeleton"></div>'.repeat(6);
            document.getElementById('loadMoreWrap').style.display = 'none';
            return;
        }

        const keyword = (document.getElementById('searchInput').value || '').toLowerCase().trim();
        const showArchive = currentFilter === 'done';
        const archiveNotice = document.getElementById('archiveNotice');
        if (archiveNotice) {
            archiveNotice.style.display = showArchive ? 'flex' : 'none';
        }

        const filtered = items.filter(item => {
            const isDone = item.status === 'selesai';
            if (showArchive && !isDone) return false;
            if (!showArchive && isDone) return false;

            const matchText = !keyword ||
                (item.name || '').toLowerCase().includes(keyword) ||
                (item.description || '').toLowerCase().includes(keyword) ||
                (item.location || '').toLowerCase().includes(keyword) ||
                (item.category || '').toLowerCase().includes(keyword);

            const matchCategory = currentCategoryFilter === 'all' ||
                (item.category || '').toLowerCase() === currentCategoryFilter.toLowerCase();

            const matchType = currentFilter === 'all' || currentFilter === 'done' || item.type === currentFilter;
            return matchText && matchCategory && matchType;
        });

        // Urutkan
        const sortVal = document.getElementById('sortSelect').value;
        const t = x => new Date(x.createdAt).getTime() || 0;
        filtered.sort((a, b) => sortVal === 'old' ? t(a) - t(b) : t(b) - t(a));

        // Reset jumlah tampil saat filter berubah
        const key = [keyword, currentCategoryFilter, currentFilter, sortVal].join('|');
        if (key !== lastKey) {
            lastKey = key;
            visibleCount = PAGE_SIZE;
        }
        const visible = filtered.slice(0, visibleCount);

        grid.innerHTML = visible.length
            ? visible.map(i => createCardHTML(i)).join('')
            : `<p style="color:var(--text-muted); grid-column:1/-1; text-align:center; padding:2.2rem;">
                ${showArchive ? 'Belum ada barang di Arsip Selesai.' : 'Tidak ada laporan barang yang cocok dengan filter atau pencarian.'}
               </p>`;

        document.getElementById('loadMoreWrap').style.display = filtered.length > visibleCount ? 'flex' : 'none';
        refreshIcons();
    }

    document.getElementById('searchInput').addEventListener('input', renderCatalog);
    document.getElementById('sortSelect').addEventListener('change', renderCatalog);

    document.getElementById('loadMoreBtn').addEventListener('click', () => {
        visibleCount += PAGE_SIZE;
        renderCatalog();
    });

    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.addEventListener('click', function () {
            const targetFilter = this.getAttribute('data-filter');
            document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
            this.classList.add('active');
            currentFilter = targetFilter;
            renderCatalog();
        });
    });

    // ================= MODAL DETAIL BARANG + BAGIKAN =================
    const detailModal = document.getElementById('detailModal');

    function openDetail(id) {
        const it = items.find(i => String(i.id) === String(id));
        if (!it) return;
        detailItem = it;
        const icon = getItemLucideIcon(it.name, it.category);
        const waUrl = buildWhatsAppUrl(it.contact, it.name, it.type);
        const typeLabel = it.status === 'selesai' ? 'Arsip Selesai' : (it.type === 'found' ? 'Ditemukan' : 'Dicari');

        document.getElementById('detailBody').innerHTML = `
            ${it.photoUrl
                ? `<img class="detail-photo" src="${escapeHTML(it.photoUrl)}" alt="${escapeHTML(it.name)}">`
                : `<div class="detail-icon"><i data-lucide="${icon}"></i></div>`}
            <div class="item-category"><i data-lucide="tag"></i><span>${escapeHTML(it.category)} · ${typeLabel}</span></div>
            <h3 class="modal-title" id="detailTitle">${escapeHTML(it.name)}</h3>
            <p class="detail-desc">${escapeHTML(it.description) || 'Tidak ada deskripsi.'}</p>
            <div class="detail-meta">
                <span class="meta-row"><i data-lucide="map-pin"></i><span>${escapeHTML(it.location)}</span></span>
                <span class="meta-row"><i data-lucide="clock"></i><span>${escapeHTML(timeAgo(it.createdAt))}</span></span>
            </div>
            ${waUrl ? `<a href="${waUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp btn-block">
                <i data-lucide="message-circle"></i><span>Hubungi via WhatsApp</span></a>` : ''}`;

        detailModal.classList.add('show');
        refreshIcons();
    }

    document.getElementById('closeDetailBtn').addEventListener('click', () => detailModal.classList.remove('show'));
    detailModal.addEventListener('click', e => { if (e.target === detailModal) detailModal.classList.remove('show'); });

    document.getElementById('shareBtn').addEventListener('click', async () => {
        if (!detailItem) return;
        const text = `${detailItem.type === 'found' ? 'Ditemukan' : 'Dicari'}: ${detailItem.name} di ${detailItem.location} (UIB L&F)`;
        try {
            if (navigator.share) {
                await navigator.share({ title: 'UIB L&F', text, url: location.href });
            } else {
                await navigator.clipboard.writeText(`${text} ${location.href}`);
                showToast('Teks disalin ke clipboard.');
            }
        } catch (e) { /* dibatalkan user */ }
    });

    // Klik kartu (selain tombol/link) = buka detail
    ['catalogGrid', 'myGrid'].forEach(gridId => {
        document.getElementById(gridId).addEventListener('click', e => {
            const card = e.target.closest('.item-card');
            if (card && !e.target.closest('a, button')) openDetail(card.dataset.detail);
        });
    });

    // ================= KEYBOARD =================
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-backdrop.show').forEach(m => m.classList.remove('show'));
        }
        if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('item-card')) {
            openDetail(e.target.dataset.detail);
        }
    });

    document.querySelector('.brand').addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.currentTarget.click();
        }
    });

    // ================= MODAL KLAIM (NAMA & NPM -> ARSIP SELESAI) =================
    const completeModal = document.getElementById('completeModal');

    function openCompleteModal(itemId, itemName) {
        if (!currentUser) {
            showToast('Silakan login terlebih dahulu.');
            return;
        }
        document.getElementById('completeItemId').value = itemId;
        document.getElementById('completeModalItemName').textContent = `Barang: ${itemName}`;
        document.getElementById('pickerName').value = '';
        document.getElementById('pickerNpm').value = '';
        completeModal.classList.add('show');
        refreshIcons();
        document.getElementById('pickerName').focus();
    }

    // ================= MODAL EDIT LAPORAN (KHUSUS ADMIN) =================
    const editModal = document.getElementById('editModal');

    function openEditModal(item) {
        if (!canManage(item)) {
            showToast('Kamu hanya bisa mengedit laporan milikmu sendiri.');
            return;
        }
        document.getElementById('editItemId').value = item.id;
        document.getElementById('editReportType').value = item.type || 'found';
        document.getElementById('editItemName').value = item.name || '';
        document.getElementById('editItemLocation').value = item.location || '';
        document.getElementById('editItemDescription').value = item.description || '';
        document.getElementById('editItemContact').value = item.contact || '';
        document.getElementById('editItemPhoto').value = '';
        document.getElementById('editPhotoHint').textContent = 'Kosongkan kalau foto tidak diganti. Foto lama otomatis dihapus dari penyimpanan.';
        editPhotoFile = null;

        if (DEFAULT_CATEGORIES.includes(item.category)) {
            editCategorySelect.value = item.category;
            toggleCustomCategoryInput(editCategorySelect, editCustomCategoryGroup, editCustomCategoryInput);
        } else {
            editCategorySelect.value = 'Lainnya';
            toggleCustomCategoryInput(editCategorySelect, editCustomCategoryGroup, editCustomCategoryInput);
            editCustomCategoryInput.value = item.category || '';
        }

        editModal.classList.add('show');
        refreshIcons();
    }

    document.body.addEventListener('click', async function (e) {
        const editBtn = e.target.closest('.edit-btn');
        if (editBtn) {
            const id = editBtn.getAttribute('data-id');
            const targetItem = items.find(i => String(i.id) === String(id));
            if (targetItem) {
                openEditModal(targetItem);
            }
            return;
        }

        const completeBtn = e.target.closest('.complete-btn');
        if (completeBtn) {
            openCompleteModal(completeBtn.getAttribute('data-id'), completeBtn.getAttribute('data-name'));
            return;
        }

        const reopenBtn = e.target.closest('.reopen-btn');
        if (reopenBtn) {
            if (!isAdmin()) {
                showToast('Hanya admin yang dapat mengaktifkan kembali arsip.');
                return;
            }
            const id = reopenBtn.getAttribute('data-id');
            const { error } = await supabaseClient.rpc('aktifkan_lagi', { p_id: Number(id) });

            if (error) {
                showToast(friendlyError(error));
                return;
            }
            showToast('Barang diaktifkan kembali ke katalog.');
            await fetchItems();
            return;
        }

        const deleteBtn = e.target.closest('.delete-btn');
        if (deleteBtn) {
            const id = deleteBtn.getAttribute('data-id');
            const name = deleteBtn.getAttribute('data-name');
            const target = items.find(i => String(i.id) === String(id));
            const yakin = confirm(`Hapus permanen laporan "${name}"? Gunakan ini khusus untuk spam/laporan tidak valid.`);
            if (!yakin) return;

            const { data, error } = await supabaseClient
                .from(TABLE_NAME)
                .delete()
                .eq('id', id)
                .select();

            if (failed(error, data)) {
                return;
            }
            if (target && target.photoUrl) await removePhoto(target.photoUrl);
            showToast('Laporan berhasil dihapus.');
            await fetchItems();
        }
    });

    // Tutup / submit modal klaim
    document.getElementById('cancelCompleteBtn').addEventListener('click', () => {
        completeModal.classList.remove('show');
    });

    completeModal.addEventListener('click', (e) => {
        if (e.target === completeModal) completeModal.classList.remove('show');
    });

    document.getElementById('completeForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        if (!currentUser) return;

        const id = document.getElementById('completeItemId').value;
        const pickerName = document.getElementById('pickerName').value.trim();
        const pickerNpm = document.getElementById('pickerNpm').value.trim();

        if (!pickerName || !pickerNpm) {
            showToast('Nama dan NPM pengambil wajib diisi.');
            return;
        }
        if (!/^[0-9]{5,20}$/.test(pickerNpm)) {
            showToast('NPM harus berupa angka (5-20 digit).');
            return;
        }

        const btn = document.getElementById('saveCompleteBtn');
        btn.disabled = true;
        btn.innerHTML = `<i data-lucide="loader-2"></i><span>Menyimpan...</span>`;
        refreshIcons();

        // Satu transaksi di database: catat pengambil di klaim_barang + ubah status jadi selesai
        const { error } = await supabaseClient.rpc('klaim_laporan', {
            p_id: Number(id),
            p_nama: pickerName,
            p_npm: pickerNpm
        });

        btn.disabled = false;
        btn.innerHTML = `<i data-lucide="archive"></i><span>Simpan &amp; Pindahkan ke Arsip</span>`;

        if (error) {
            showToast(friendlyError(error));
            refreshIcons();
            return;
        }

        completeModal.classList.remove('show');
        showToast('Klaim tercatat! Barang dipindahkan ke Arsip Selesai.');
        await fetchItems();
    });

    // Tutup / submit modal edit (khusus Admin)
    document.getElementById('cancelEditBtn').addEventListener('click', () => {
        editModal.classList.remove('show');
    });

    editModal.addEventListener('click', (e) => {
        if (e.target === editModal) editModal.classList.remove('show');
    });

    document.getElementById('editForm').addEventListener('submit', async function (e) {
        e.preventDefault();

        const id = document.getElementById('editItemId').value;
        const selectedCat = editCategorySelect.value;
        const finalCategory = selectedCat === 'Lainnya'
            ? editCustomCategoryInput.value.trim()
            : selectedCat;

        if (!finalCategory) {
            showToast('Silakan tulis kategori barang terlebih dahulu.');
            return;
        }

        const updatedPayload = {
            jenis_laporan: document.getElementById('editReportType').value,
            nama_barang: document.getElementById('editItemName').value.trim(),
            kategori: finalCategory,
            lokasi_di_uib: document.getElementById('editItemLocation').value.trim(),
            deskripsi: document.getElementById('editItemDescription').value.trim(),
            no_whatsapp_aktif: document.getElementById('editItemContact').value.trim()
        };

        const btn = document.getElementById('saveEditBtn');
        btn.disabled = true;
        btn.innerHTML = `<i data-lucide="loader-2"></i><span>Menyimpan...</span>`;
        refreshIcons();

        const oldItem = items.find(i => String(i.id) === String(id));
        let newPhotoUrl = '';
        if (editPhotoFile) {
            try {
                newPhotoUrl = await uploadOptionalPhoto(editPhotoFile);
                updatedPayload.foto_url = newPhotoUrl;
            } catch (uploadErr) {
                btn.disabled = false;
                btn.innerHTML = `<i data-lucide="save"></i><span>Simpan Perubahan</span>`;
                showToast(friendlyError(uploadErr));
                refreshIcons();
                return;
            }
        }

        const { data, error } = await supabaseClient
            .from(TABLE_NAME)
            .update(updatedPayload)
            .eq('id', id)
                .select();

        btn.disabled = false;
        btn.innerHTML = `<i data-lucide="save"></i><span>Simpan Perubahan</span>`;

        if (failed(error, data)) {
            if (newPhotoUrl) await removePhoto(newPhotoUrl); // batal: buang foto yang baru diupload
            refreshIcons();
            return;
        }
        if (newPhotoUrl && oldItem && oldItem.photoUrl) await removePhoto(oldItem.photoUrl);

        editModal.classList.remove('show');
        editPhotoFile = null;
        showToast(isAdmin() ? 'Laporan berhasil diperbarui oleh Admin.' : 'Laporan berhasil diperbarui.');
        await fetchItems();
    });

    // ================= PREVIEW FOTO OPSIONAL & UPLOAD BUCKET foto_barang =================
    const photoInput = document.getElementById('itemPhoto');
    const photoPreviewWrap = document.getElementById('photoPreviewWrap');
    const photoPreviewImg = document.getElementById('photoPreviewImg');
    const clearPhotoBtn = document.getElementById('clearPhotoBtn');

    photoInput.addEventListener('change', function () {
        const file = this.files && this.files[0];
        if (!file) {
            selectedPhotoFile = null;
            photoPreviewWrap.style.display = 'none';
            return;
        }
        selectedPhotoFile = file;
        showCompressedSize(file, document.getElementById('photoHint'));
        const reader = new FileReader();
        reader.onload = (ev) => {
            photoPreviewImg.src = ev.target.result;
            photoPreviewWrap.style.display = 'flex';
            refreshIcons();
        };
        reader.readAsDataURL(file);
    });

    async function showCompressedSize(file, hintEl) {
        hintEl.textContent = 'Mengompres foto...';
        const out = await compressImage(file);
        hintEl.textContent = out === file
            ? `Ukuran foto ${formatBytes(file.size)}, langsung diupload.`
            : `Foto dikompres otomatis: ${formatBytes(file.size)} → ${formatBytes(out.size)}.`;
    }

    document.getElementById('editItemPhoto').addEventListener('change', function () {
        editPhotoFile = (this.files && this.files[0]) || null;
        if (editPhotoFile) showCompressedSize(editPhotoFile, document.getElementById('editPhotoHint'));
    });

    clearPhotoBtn.addEventListener('click', () => {
        selectedPhotoFile = null;
        photoInput.value = '';
        photoPreviewImg.src = '';
        photoPreviewWrap.style.display = 'none';
    });

    // Kompres foto sebelum upload: mulai 1280px JPEG 80%, lalu diperkecil
    // bertahap sampai di bawah batas bucket (2 MB). Hemat kuota & upload cepat.
    async function compressImage(file) {
        const steps = [[1280, 0.8], [1280, 0.65], [1024, 0.6], [800, 0.55], [640, 0.5]];
        let bmp;
        try {
            bmp = await createImageBitmap(file);
        } catch (e) {
            return file; // browser tidak bisa membaca gambar ini, kirim apa adanya
        }
        let best = null;
        for (const [max, quality] of steps) {
            const r = Math.min(1, max / Math.max(bmp.width, bmp.height));
            const c = document.createElement('canvas');
            c.width = Math.round(bmp.width * r);
            c.height = Math.round(bmp.height * r);
            c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
            const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', quality));
            if (!blob) break;
            best = blob;
            if (blob.size <= MAX_UPLOAD_BYTES) break;
        }
        if (!best || (best.size >= file.size && file.size <= MAX_UPLOAD_BYTES && /image\/(jpeg|png|webp)/.test(file.type))) {
            return file;
        }
        return new File([best], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
    }

    function formatBytes(n) {
        if (n < 1024) return n + ' B';
        if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
        return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
    }

    // Ambil path file dari URL publik Supabase lalu hapus dari bucket
    function photoPathFromUrl(url) {
        const marker = `/object/public/${STORAGE_BUCKET}/`;
        const i = String(url || '').indexOf(marker);
        return i === -1 ? '' : decodeURIComponent(url.slice(i + marker.length).split('?')[0]);
    }

    async function removePhoto(url) {
        const path = photoPathFromUrl(url);
        if (!path) return;
        const { error } = await supabaseClient.storage.from(STORAGE_BUCKET).remove([path]);
        if (error) console.warn('Foto lama tidak terhapus:', error.message);
    }

    async function uploadOptionalPhoto(file) {
        if (!file) return '';
        if (!file.type.startsWith('image/')) {
            throw new Error('File harus berupa gambar.');
        }
        file = await compressImage(file);
        if (file.size > MAX_UPLOAD_BYTES) {
            throw new Error('File harus di bawah 2 MB. Coba foto lain.');
        }

        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
        const filePath = `${currentUser ? currentUser.id : 'anon'}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

        const { error: uploadError } = await supabaseClient.storage
            .from(STORAGE_BUCKET)
            .upload(filePath, file, {
                cacheControl: '3600',
                upsert: false
            });

        if (uploadError) {
            throw new Error(uploadError.message);
        }

        const { data } = supabaseClient.storage
            .from(STORAGE_BUCKET)
            .getPublicUrl(filePath);

        return data?.publicUrl || '';
    }

    // ================= POP-UP NOTIFIKASI BERHASIL UPLOAD =================
    const uploadSuccessModal = document.getElementById('uploadSuccessModal');

    function showUploadSuccessPopup(itemName, category) {
        document.getElementById('uploadSuccessDetail').textContent =
            `Laporan "${itemName}" (${category}) berhasil diupload ke database UIB L&F.`;
        uploadSuccessModal.classList.add('show');
        refreshIcons();
    }

    document.getElementById('closeSuccessPopupBtn').addEventListener('click', () => {
        uploadSuccessModal.classList.remove('show');
    });

    document.getElementById('goToCatalogFromPopup').addEventListener('click', () => {
        uploadSuccessModal.classList.remove('show');
        currentFilter = 'all';
        document.querySelectorAll('.filter-btn').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-filter') === 'all');
        });
        switchPage('katalog');
    });

    uploadSuccessModal.addEventListener('click', (e) => {
        if (e.target === uploadSuccessModal) uploadSuccessModal.classList.remove('show');
    });

    // ================= SUBMIT LAPORAN KE SUPABASE =================
    document.getElementById('reportForm').addEventListener('submit', async function (e) {
        e.preventDefault();

        if (!currentUser) {
            showToast('Silakan login akun UIB terlebih dahulu.');
            switchPage('login');
            return;
        }

        const selectedCat = reportCategorySelect.value;
        const finalCategory = selectedCat === 'Lainnya'
            ? customCategoryInput.value.trim()
            : selectedCat;

        if (!finalCategory) {
            showToast('Silakan tulis kategori barang terlebih dahulu.');
            customCategoryInput.focus();
            return;
        }

        const itemName = document.getElementById('itemName').value.trim();
        const btn = document.getElementById('submitReportBtn');
        btn.disabled = true;
        btn.innerHTML = `<i data-lucide="loader-2"></i><span>Mengupload...</span>`;
        refreshIcons();

        let uploadedPhotoUrl = '';
        if (selectedPhotoFile) {
            try {
                uploadedPhotoUrl = await uploadOptionalPhoto(selectedPhotoFile);
            } catch (uploadErr) {
                btn.disabled = false;
                btn.innerHTML = `<i data-lucide="send"></i><span>Publikasikan Laporan</span>`;
                showToast(friendlyError(uploadErr));
                refreshIcons();
                return;
            }
        }

        const payload = {
            jenis_laporan: document.getElementById('reportType').value,
            nama_barang: itemName,
            kategori: finalCategory,
            lokasi_di_uib: document.getElementById('itemLocation').value.trim(),
            deskripsi: document.getElementById('itemDescription').value.trim(),
            no_whatsapp_aktif: document.getElementById('itemContact').value.trim(),
            foto_url: uploadedPhotoUrl || null,
            status: 'aktif'
        };

        const { error } = await supabaseClient
            .from(TABLE_NAME)
            .insert([payload]);

        btn.disabled = false;
        btn.innerHTML = `<i data-lucide="send"></i><span>Publikasikan Laporan</span>`;

        if (error) {
            console.error('Insert error:', error);
            showToast(friendlyError(error));
            refreshIcons();
            return;
        }

        this.reset();
        selectedPhotoFile = null;
        photoPreviewWrap.style.display = 'none';
        document.getElementById('photoHint').textContent = 'Boleh dikosongkan. Foto otomatis dikompres sebelum diunggah, jadi hemat kuota.';
        updateMatches();
        toggleCustomCategoryInput(reportCategorySelect, customCategoryGroup, customCategoryInput);

        showToast('Laporan berhasil diupload!');
        await fetchItems();
        showUploadSuccessPopup(itemName, finalCategory);
        refreshIcons();
    });

    // ================= SARAN BARANG COCOK =================
    // Bandingkan kata pada laporan yang sedang diisi dengan laporan aktif jenis kebalikannya.
    const STOP_WORDS = new Set(['dan', 'yang', 'di', 'ke', 'dari', 'warna', 'saya', 'ada', 'ini', 'itu', 'dengan', 'untuk', 'atau', 'the', 'lantai', 'gedung', 'uib']);

    function tokens(text) {
        return new Set(String(text || '').toLowerCase()
            .split(/[^a-z0-9]+/)
            .filter(w => w.length >= 2 && !STOP_WORDS.has(w)));
    }

    function matchScore(draft, item) {
        const nameA = tokens(draft.name);
        const nameB = tokens(item.name);
        const allA = tokens(`${draft.name} ${draft.description} ${draft.location}`);
        const allB = tokens(`${item.name} ${item.description} ${item.location}`);
        if (!nameA.size || !allB.size) return 0;

        let nameHit = 0;
        nameA.forEach(w => { if (nameB.has(w)) nameHit++; });
        let allHit = 0;
        allA.forEach(w => { if (allB.has(w)) allHit++; });

        let score = (nameHit / nameA.size) * 0.6 + (allHit / Math.max(allA.size, 1)) * 0.3;
        if (draft.category && draft.category === item.category) score += 0.1;
        return Math.min(1, score);
    }

    function findMatches(draft, limit = 3) {
        const wantType = draft.type === 'lost' ? 'found' : 'lost';
        return items
            .filter(i => i.status !== 'selesai' && i.type === wantType)
            .map(i => ({ item: i, score: matchScore(draft, i) }))
            .filter(m => m.score >= 0.3)
            .sort((a, b) => b.score - a.score)
            .slice(0, limit);
    }

    function updateMatches() {
        const panel = document.getElementById('matchPanel');
        const cat = reportCategorySelect.value === 'Lainnya' ? customCategoryInput.value.trim() : reportCategorySelect.value;
        const draft = {
            type: document.getElementById('reportType').value,
            name: document.getElementById('itemName').value,
            description: document.getElementById('itemDescription').value,
            location: document.getElementById('itemLocation').value,
            category: cat
        };
        const matches = draft.name.trim().length >= 2 ? findMatches(draft) : [];
        if (!matches.length) {
            panel.style.display = 'none';
            panel.innerHTML = '';
            return;
        }
        const title = draft.type === 'lost'
            ? 'Mungkin barangmu sudah ditemukan orang lain:'
            : 'Ada yang sedang mencari barang mirip ini:';
        panel.innerHTML = `<h4><i data-lucide="sparkles"></i><span>${title}</span></h4>` +
            matches.map(m => `
                <button type="button" class="match-item" data-match="${m.item.id}">
                    <i data-lucide="${getItemLucideIcon(m.item.name, m.item.category)}"></i>
                    <span class="match-info">
                        <strong>${escapeHTML(m.item.name)}</strong>
                        <small>${escapeHTML(m.item.location)} · ${escapeHTML(timeAgo(m.item.createdAt))}</small>
                    </span>
                    <span class="match-score">${Math.round(m.score * 100)}% cocok</span>
                </button>`).join('');
        panel.style.display = 'block';
        refreshIcons();
    }

    let matchTimer = null;
    ['reportType', 'itemName', 'itemDescription', 'itemLocation', 'itemCategory', 'customCategoryInput'].forEach(id => {
        const el = document.getElementById(id);
        el.addEventListener('input', () => { clearTimeout(matchTimer); matchTimer = setTimeout(updateMatches, 250); });
        el.addEventListener('change', updateMatches);
    });
    document.getElementById('matchPanel').addEventListener('click', e => {
        const b = e.target.closest('[data-match]');
        if (b) openDetail(b.dataset.match);
    });

    // ================= LAPORAN SAYA =================
    function renderMyReports() {
        const grid = document.getElementById('myGrid');
        if (!grid) return;
        const mine = currentUser ? items.filter(i => i.userId === currentUser.id) : [];
        const f = v => loaded ? v : '–';
        document.getElementById('myTotal').textContent = f(mine.length);
        document.getElementById('myActive').textContent = f(mine.filter(i => i.status !== 'selesai').length);
        document.getElementById('myDone').textContent = f(mine.filter(i => i.status === 'selesai').length);

        if (!loaded) {
            grid.innerHTML = '<div class="skeleton"></div>'.repeat(3);
            return;
        }
        grid.innerHTML = mine.length
            ? mine.map(i => createCardHTML(i)).join('')
            : `<div class="empty-state">Kamu belum membuat laporan. Klik <strong>Buat Laporan Baru</strong> untuk mulai.</div>`;
        refreshIcons();
    }

    // ================= DASHBOARD ADMIN =================
    function formatDuration(ms) {
        const h = ms / 36e5;
        if (h < 1) return Math.max(1, Math.round(ms / 6e4)) + ' menit';
        if (h < 48) return Math.round(h) + ' jam';
        return Math.round(h / 24) + ' hari';
    }

    function renderHBars(elId, counts, limit = 6) {
        const el = document.getElementById(elId);
        const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, limit);
        const max = Math.max(1, ...rows.map(r => r[1]));
        el.innerHTML = rows.length
            ? rows.map(([name, n]) => `
                <div class="hbar-row">
                    <span class="hbar-name" title="${escapeHTML(name)}">${escapeHTML(name)}</span>
                    <span class="hbar-track"><span class="hbar-fill" style="width:${(n / max) * 100}%"></span></span>
                    <span class="hbar-num">${n}</span>
                </div>`).join('')
            : '<p class="empty-state">Belum ada data.</p>';
    }

    function renderDashboard() {
        if (!isAdmin()) return;
        const total = items.length;
        const done = items.filter(i => i.status === 'selesai');
        document.getElementById('dashTotal').textContent = loaded ? total : '–';
        document.getElementById('dashRate').textContent = loaded && total ? Math.round(done.length / total * 100) + '%' : '–';

        const durations = done
            .map(i => new Date(i.completedAt) - new Date(i.createdAt))
            .filter(ms => ms > 0 && isFinite(ms));
        document.getElementById('dashAvg').textContent = durations.length
            ? formatDuration(durations.reduce((a, b) => a + b, 0) / durations.length)
            : '–';
        document.getElementById('dashUsers').textContent = loaded ? new Set(items.map(i => i.userId).filter(Boolean)).size : '–';

        // Grafik per bulan (6 bulan terakhir)
        const now = new Date();
        const months = [];
        for (let k = 5; k >= 0; k--) {
            const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
            months.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('id-ID', { month: 'short' }), found: 0, lost: 0 });
        }
        items.forEach(i => {
            const d = new Date(i.createdAt);
            const m = months.find(x => x.key === `${d.getFullYear()}-${d.getMonth()}`);
            if (m) m[i.type === 'lost' ? 'lost' : 'found']++;
        });
        const maxM = Math.max(1, ...months.map(m => m.found + m.lost));
        document.getElementById('chartMonthly').innerHTML = months.map(m => `
            <div class="bar-col" title="${m.label}: ${m.found} ditemukan, ${m.lost} hilang">
                <span class="bar-val">${m.found + m.lost}</span>
                <div class="bar-stack" style="height:${((m.found + m.lost) / maxM) * 140}px">
                    <div class="bar-seg found" style="height:${m.found + m.lost ? (m.found / (m.found + m.lost)) * 100 : 0}%"></div>
                    <div class="bar-seg lost" style="height:${m.found + m.lost ? (m.lost / (m.found + m.lost)) * 100 : 0}%"></div>
                </div>
                <span class="bar-label">${m.label}</span>
            </div>`).join('');

        const byCat = {};
        const byLoc = {};
        items.forEach(i => {
            byCat[i.category || 'Lainnya'] = (byCat[i.category || 'Lainnya'] || 0) + 1;
            const loc = (i.location || '-').trim();
            byLoc[loc] = (byLoc[loc] || 0) + 1;
        });
        renderHBars('chartCategory', byCat);
        renderHBars('chartLocation', byLoc, 5);
        refreshIcons();
    }

    // ================= EXPORT CSV =================
    function csvCell(v) {
        let t = String(v == null ? '' : v);
        if (/^[=+\-@]/.test(t)) t = "'" + t; // cegah formula injection di Excel
        return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    }

    function downloadCSV(filename, header, rows) {
        const csv = '﻿' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    const today = () => new Date().toISOString().slice(0, 10);
    const typeText = t => t === 'lost' ? 'Hilang' : 'Ditemukan';

    document.getElementById('exportAllBtn').addEventListener('click', () => {
        if (!isAdmin()) return;
        downloadCSV(`uib-lnf-semua-${today()}.csv`,
            ['ID', 'Dibuat', 'Jenis', 'Nama Barang', 'Kategori', 'Lokasi', 'Deskripsi', 'WhatsApp', 'Status', 'Foto'],
            items.map(i => [i.id, formatDateTime(i.createdAt), typeText(i.type), i.name, i.category, i.location, i.description, i.contact, i.status, i.photoUrl]));
        showToast(`${items.length} laporan diexport ke CSV.`);
    });

    document.getElementById('exportArchiveBtn').addEventListener('click', () => {
        if (!isAdmin()) return;
        const done = getDoneItems();
        downloadCSV(`uib-lnf-arsip-klaim-${today()}.csv`,
            ['ID', 'Nama Barang', 'Jenis', 'Kategori', 'Lokasi', 'Dilaporkan', 'Diklaim', 'Nama Pengambil', 'NPM Pengambil'],
            done.map(i => [i.id, i.name, typeText(i.type), i.category, i.location, formatDateTime(i.createdAt), formatDateTime(i.completedAt), i.pickerName, i.pickerNpm]));
        showToast(`${done.length} arsip klaim diexport ke CSV.`);
    });

    // Jalankan saat halaman dimuat (data diambil otomatis saat sesi login terdeteksi)
    initSession();
    refreshIcons();
});
