// ================= KONFIGURASI SUPABASE =================
const SUPABASE_URL = 'https://dhhptyzyjiqjhwfayzyh.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_CzOeKPNQ1Auk8fw_I79XFA_CD0EVOPq';
const TABLE_NAME = 'uib_lnf';
const STORAGE_BUCKET = 'foto_barang';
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

    function maskName(n) {
        const w = String(n || '').trim().split(/\s+/).filter(Boolean);
        if (!w.length) return '-';
        return w[0] + (w.length > 1 ? ' ' + w.slice(1).map(x => x[0].toUpperCase() + '.').join(' ') : '');
    }

    function maskNpm(n) {
        const s = String(n || '').trim();
        if (!s) return '-';
        return s.length <= 4 ? s[0] + '***' : s.slice(0, 4) + '*'.repeat(s.length - 4);
    }

    function friendlyError(err) {
        const m = (err && err.message) || String(err || '');
        if (m.startsWith('File harus')) return m;
        if (m.includes('Batas 5 laporan')) return 'Batas 5 laporan per hari tercapai. Coba lagi besok.';
        if (m.includes('row-level security') || m.includes('permission')) return 'Kamu tidak punya izin untuk aksi ini.';
        if (m.includes('cek_panjang') || m.includes('violates check')) return 'Isi laporan terlalu pendek atau terlalu panjang.';
        if (m.includes('maximum allowed size') || m.includes('too large')) return 'Ukuran foto terlalu besar (maks 2 MB).';
        if (m.includes('mime type')) return 'Tipe foto tidak diizinkan (pakai JPG, PNG, atau WebP).';
        if (m.includes('Invalid login')) return 'Email atau password salah.';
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

        document.querySelectorAll('.page-view').forEach(page => page.classList.remove('active'));
        const targetPage = document.getElementById('view-' + pageId);
        if (targetPage) targetPage.classList.add('active');

        document.querySelectorAll('.nav-link').forEach(link => {
            link.classList.toggle('active', link.getAttribute('data-goto') === pageId);
        });

        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (pageId === 'katalog') renderCatalog();
        updateStats();
        refreshIcons();
    }

    // ================= AUTH STATE =================
    function updateAuthUI() {
        const portalNav = document.getElementById('portalNav');
        const authBadge = document.getElementById('authBadge');
        const submitBtn = document.getElementById('submitReportBtn');
        const subtitle = document.getElementById('catalogSubtitle');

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
        refreshIcons();
    }

    async function initSession() {
        const { data: { session } } = await supabaseClient.auth.getSession();
        currentUser = session ? session.user : null;
        updateAuthUI();

        supabaseClient.auth.onAuthStateChange((event, session) => {
            currentUser = session ? session.user : null;
            if (!session) {
                items = [];
                loaded = false;
            } else if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
                // setTimeout supaya tidak deadlock di dalam callback auth
                setTimeout(fetchItems, 0);
            }
            updateAuthUI();
        });
    }


    document.getElementById('loginForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        const email = document.getElementById('loginEmail').value.trim().toLowerCase();
        const password = document.getElementById('loginPassword').value;

        if (!email.endsWith('@uib.edu') && !email.endsWith('@uib.ac.id') && email !== ADMIN_EMAIL) {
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

    document.getElementById('logoutBtn').addEventListener('click', async () => {
        await supabaseClient.auth.signOut();
        showToast('Kamu telah keluar.');
        switchPage('login');
    });

    // ================= FETCH DATA DARI SUPABASE =================
    async function fetchItems() {
        const { data, error } = await supabaseClient
            .from(TABLE_NAME)
            .select('*')
            .order('id', { ascending: false });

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
            pickerName: row.nama_pengambil || '',
            pickerNpm: row.npm_pengambil || '',
            completedAt: row.waktu_selesai || '',
            icon: getItemLucideIcon(row.nama_barang, row.kategori)
        }));
        loaded = true;

        populateCategoryFilterDropdown();
        updateStats();
        renderCatalog();
        refreshIcons();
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

        const archiveInfo = isDone
            ? `<div class="archive-box">
                <div><strong>Pengambil:</strong> ${escapeHTML(manage ? (item.pickerName || '-') : maskName(item.pickerName))}</div>
                <div><strong>NPM:</strong> ${escapeHTML(manage ? (item.pickerNpm || '-') : maskNpm(item.pickerNpm))}</div>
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
    document.getElementById('catalogGrid').addEventListener('click', e => {
        const card = e.target.closest('.item-card');
        if (card && !e.target.closest('a, button')) openDetail(card.dataset.detail);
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
            const { data, error } = await supabaseClient
                .from(TABLE_NAME)
                .update({
                    status: 'aktif',
                    nama_pengambil: null,
                    npm_pengambil: null,
                    waktu_selesai: null
                })
                .eq('id', id)
                .select();

            if (failed(error, data)) {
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

        const btn = document.getElementById('saveCompleteBtn');
        btn.disabled = true;
        btn.innerHTML = `<i data-lucide="loader-2"></i><span>Menyimpan...</span>`;
        refreshIcons();

        const { data, error } = await supabaseClient
            .from(TABLE_NAME)
            .update({
                status: 'selesai',
                nama_pengambil: pickerName,
                npm_pengambil: pickerNpm,
                waktu_selesai: new Date().toISOString()
            })
            .eq('id', id)
                .select();

        btn.disabled = false;
        btn.innerHTML = `<i data-lucide="archive"></i><span>Simpan &amp; Pindahkan ke Arsip</span>`;

        if (failed(error, data)) {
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

        const { data, error } = await supabaseClient
            .from(TABLE_NAME)
            .update(updatedPayload)
            .eq('id', id)
                .select();

        btn.disabled = false;
        btn.innerHTML = `<i data-lucide="save"></i><span>Simpan Perubahan</span>`;

        if (failed(error, data)) {
            refreshIcons();
            return;
        }

        editModal.classList.remove('show');
        showToast('Laporan berhasil diperbarui oleh Admin.');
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
        const reader = new FileReader();
        reader.onload = (ev) => {
            photoPreviewImg.src = ev.target.result;
            photoPreviewWrap.style.display = 'flex';
            refreshIcons();
        };
        reader.readAsDataURL(file);
    });

    clearPhotoBtn.addEventListener('click', () => {
        selectedPhotoFile = null;
        photoInput.value = '';
        photoPreviewImg.src = '';
        photoPreviewWrap.style.display = 'none';
    });

    // Kompres foto (maks 1280px, JPEG 80%) sebelum upload
    async function compressImage(file, max = 1280, quality = 0.8) {
        try {
            const bmp = await createImageBitmap(file);
            const r = Math.min(1, max / Math.max(bmp.width, bmp.height));
            const c = document.createElement('canvas');
            c.width = Math.round(bmp.width * r);
            c.height = Math.round(bmp.height * r);
            c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
            const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', quality));
            return blob
                ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
                : file;
        } catch (e) {
            return file;
        }
    }

    async function uploadOptionalPhoto(file) {
        if (!file) return '';
        if (!file.type.startsWith('image/')) {
            throw new Error('File harus berupa gambar.');
        }
        file = await compressImage(file);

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
        toggleCustomCategoryInput(reportCategorySelect, customCategoryGroup, customCategoryInput);

        showToast('Laporan berhasil diupload!');
        await fetchItems();
        showUploadSuccessPopup(itemName, finalCategory);
        refreshIcons();
    });

    // Jalankan saat halaman dimuat (data diambil otomatis saat sesi login terdeteksi)
    initSession();
    refreshIcons();
});
