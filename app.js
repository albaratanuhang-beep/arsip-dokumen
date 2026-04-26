/**
 * ============================================================
 * ARSIP DOKUMEN - app.js
 * Aplikasi Manajemen Arsip Dokumen berbasis IndexedDB
 * ============================================================
 */

'use strict';

/* ============================================================
   0. AUTHENTICATION MODULE
   ============================================================ */
const Auth = (() => {
  const SESSION_KEY = 'arsip_session_v1';
  const USERS_KEY   = 'arsip_users_v1';

  /** Data user default (seed pertama kali) */
  const DEFAULT_USERS = [
    { username: 'admin',   password: 'admin123',  name: 'Administrator', role: 'Admin' },
    { username: 'syahrul', password: 'syahrul123', name: 'Syahrul',       role: 'Operator' },
  ];

  /** Muat daftar user dari localStorage (fallback ke default) */
  function loadUsers() {
    try {
      const raw = localStorage.getItem(USERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    // Seed default jika belum ada
    saveUsers(DEFAULT_USERS);
    return [...DEFAULT_USERS];
  }

  /** Simpan daftar user ke localStorage */
  function saveUsers(users) {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  }

  /** Cek apakah sudah login */
  function isLoggedIn() {
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return false;
      const s = JSON.parse(raw);
      return !!(s && s.username && s.loginAt);
    } catch { return false; }
  }

  /** Ambil data user sesi aktif */
  function getSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY)); }
    catch { return null; }
  }

  /**
   * Login — validasi kredensial lalu simpan sesi
   * @returns {object|false} data user jika berhasil, false jika gagal
   */
  function login(username, password) {
    const users = loadUsers();
    const user  = users.find(
      u => u.username === username.trim() && u.password === password
    );
    if (!user) return false;
    const session = {
      username: user.username,
      name:     user.name,
      role:     user.role,
      loginAt:  new Date().toISOString(),
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  /** Logout — hapus sesi */
  function logout() {
    localStorage.removeItem(SESSION_KEY);
  }

  /**
   * Ganti kredensial user yang sedang login
   * @param {string} currentPassword  - password saat ini untuk verifikasi
   * @param {string} newName          - nama tampilan baru
   * @param {string} newUsername      - username baru
   * @param {string} newPassword      - password baru
   * @returns {true|string} true jika berhasil, string pesan error jika gagal
   */
  function changeCredentials(currentPassword, newName, newUsername, newPassword) {
    const session = getSession();
    if (!session) return 'Sesi tidak valid, silakan login ulang.';

    const users = loadUsers();
    const idx   = users.findIndex(
      u => u.username === session.username && u.password === currentPassword
    );
    if (idx === -1) return 'Password saat ini tidak sesuai.';

    const trimmedName = newName.trim();
    const trimmedUser = newUsername.trim();
    if (!trimmedName) return 'Nama tampil tidak boleh kosong.';
    if (!trimmedUser) return 'Username tidak boleh kosong.';
    if (!newPassword)  return 'Password baru tidak boleh kosong.';

    // Cek apakah username baru sudah dipakai user lain
    const duplicate = users.find(
      (u, i) => i !== idx && u.username === trimmedUser
    );
    if (duplicate) return `Username "${trimmedUser}" sudah digunakan akun lain.`;

    // Update data user
    users[idx] = { ...users[idx], name: trimmedName, username: trimmedUser, password: newPassword };
    saveUsers(users);

    // Update sesi aktif
    const newSession = {
      ...session,
      name:     trimmedName,
      username: trimmedUser,
      loginAt:  new Date().toISOString(),
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(newSession));

    return true;
  }

  return { isLoggedIn, getSession, login, logout, changeCredentials, loadUsers };
})();



/* ============================================================
   1. INDEXEDDB WRAPPER
   ============================================================ */
const DB = (() => {
  const DB_NAME    = 'ArsipDB';
  const DB_VERSION = 1;
  const STORE      = 'dokumen';
  let _db = null;

  /** Buka / inisialisasi database */
  function open() {
    return new Promise((resolve, reject) => {
      if (_db) return resolve(_db);
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const store = db.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
          store.createIndex('kategori', 'kategori', { unique: false });
          store.createIndex('tanggal',  'tanggal',  { unique: false });
        }
      };

      req.onsuccess = e => { _db = e.target.result; resolve(_db); };
      req.onerror   = e => reject(e.target.error);
    });
  }

  /** Helper transaction */
  function tx(mode = 'readonly') {
    return open().then(db => {
      const transaction = db.transaction(STORE, mode);
      const store = transaction.objectStore(STORE);
      return { transaction, store };
    });
  }

  /** Ambil semua data */
  async function getAll() {
    const { store } = await tx();
    return new Promise((resolve, reject) => {
      const req = store.getAll();
      req.onsuccess = e => resolve(e.target.result);
      req.onerror   = e => reject(e.target.error);
    });
  }

  /** Ambil satu data by id */
  async function getById(id) {
    const { store } = await tx();
    return new Promise((resolve, reject) => {
      const req = store.get(Number(id));
      req.onsuccess = e => resolve(e.target.result);
      req.onerror   = e => reject(e.target.error);
    });
  }

  /** Simpan (tambah baru) */
  async function add(data) {
    const { store } = await tx('readwrite');
    return new Promise((resolve, reject) => {
      const req = store.add(data);
      req.onsuccess = e => resolve(e.target.result); // returns new id
      req.onerror   = e => reject(e.target.error);
    });
  }

  /** Update data */
  async function update(data) {
    const { store } = await tx('readwrite');
    return new Promise((resolve, reject) => {
      const req = store.put(data);
      req.onsuccess = () => resolve(true);
      req.onerror   = e => reject(e.target.error);
    });
  }

  /** Hapus data by id */
  async function remove(id) {
    const { store } = await tx('readwrite');
    return new Promise((resolve, reject) => {
      const req = store.delete(Number(id));
      req.onsuccess = () => resolve(true);
      req.onerror   = e => reject(e.target.error);
    });
  }

  /** Hapus semua */
  async function clear() {
    const { store } = await tx('readwrite');
    return new Promise((resolve, reject) => {
      const req = store.clear();
      req.onsuccess = () => resolve(true);
      req.onerror   = e => reject(e.target.error);
    });
  }

  return { open, getAll, getById, add, update, remove, clear };
})();


/* ============================================================
   2. UTILITY / HELPER FUNCTIONS
   ============================================================ */

/** Format bytes ke string yang mudah dibaca */
function formatSize(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

/** Format tanggal ke format lokal ID */
function formatDate(dateStr) {
  if (!dateStr) return '–';
  try {
    return new Date(dateStr).toLocaleDateString('id-ID', {
      day: '2-digit', month: 'long', year: 'numeric'
    });
  } catch { return dateStr; }
}

/** Format tanggal relatif (misal "3 hari lalu") */
function formatRelativeDate(dateStr) {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const d = Math.floor(diff / 86400000);
  if (d === 0) return 'Hari ini';
  if (d === 1) return 'Kemarin';
  if (d < 7)   return `${d} hari lalu`;
  if (d < 30)  return `${Math.floor(d/7)} minggu lalu`;
  if (d < 365) return `${Math.floor(d/30)} bulan lalu`;
  return `${Math.floor(d/365)} tahun lalu`;
}

/** Escape HTML untuk mencegah XSS */
function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Highlight teks pencarian di dalam teks */
function highlightText(text, query) {
  if (!query || !text) return escHtml(text);
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return escHtml(text).replace(new RegExp(`(${escaped})`, 'gi'),
    '<mark class="highlight">$1</mark>');
}

/** Dapatkan ikon file berdasarkan tipe */
function getFileIcon(fileType) {
  if (!fileType) return { icon: 'fa-file', color: '#94a3b8' };
  if (fileType.startsWith('image/'))
    return { icon: 'fa-file-image', color: '#3b82f6' };
  if (fileType === 'application/pdf')
    return { icon: 'fa-file-pdf', color: '#ef4444' };
  if (fileType.includes('word') || fileType.includes('document'))
    return { icon: 'fa-file-word', color: '#2563eb' };
  if (fileType.includes('sheet') || fileType.includes('excel'))
    return { icon: 'fa-file-excel', color: '#16a34a' };
  if (fileType.includes('presentation') || fileType.includes('powerpoint'))
    return { icon: 'fa-file-powerpoint', color: '#ea580c' };
  if (fileType === 'text/plain')
    return { icon: 'fa-file-lines', color: '#64748b' };
  return { icon: 'fa-file', color: '#94a3b8' };
}

/** Warna badge kategori */
const CATEGORY_COLORS = {
  'Surat':       'badge-primary',
  'Laporan':     'badge-success',
  'SK/Keputusan':'badge-info',
  'Kontrak':     'badge-warning',
  'Keuangan':    'badge-danger',
  'Administrasi':'badge-primary',
  'Proposal':    'badge-info',
  'Notulen':     'badge-success',
  'Lainnya':     'badge-warning',
};

function getCategoryBadge(cat) {
  return CATEGORY_COLORS[cat] || 'badge-primary';
}

/** Format base64 dari file */
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = e => resolve(e.target.result);
    reader.onerror = e => reject(e);
    reader.readAsDataURL(file);
  });
}

/**
 * Konversi data URI (base64) ke Blob — lebih kompatibel untuk download/embed
 * dibanding meletakkan data URI panjang langsung di HTML attribute.
 */
function dataURItoBlob(dataURI) {
  try {
    const parts = dataURI.split(',');
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const bstr = atob(parts[1]);
    const u8arr = new Uint8Array(bstr.length);
    for (let i = 0; i < bstr.length; i++) u8arr[i] = bstr.charCodeAt(i);
    return new Blob([u8arr], { type: mime });
  } catch (e) {
    console.error('dataURItoBlob error:', e);
    return null;
  }
}

/**
 * Unduh file menggunakan Blob URL (mendukung semua browser & file hasil import).
 * Tidak bergantung pada <a href="data:..."> yang diblokir Chrome.
 */
function downloadFile(fileObj) {
  if (!fileObj || !fileObj.data) {
    Toast.warning('File tidak tersedia untuk diunduh.');
    return;
  }
  const blob = dataURItoBlob(fileObj.data);
  if (!blob) {
    Toast.error('Format data file tidak valid.');
    return;
  }
  const url = URL.createObjectURL(blob);
  const a   = document.createElement('a');
  a.href     = url;
  a.download = fileObj.name || 'file';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Beri waktu browser memproses sebelum URL direvoke
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  Toast.info(`Mengunduh "${fileObj.name || 'file'}"…`);
}

/** Debounce */
function debounce(fn, ms = 300) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}


/* ============================================================
   3. TOAST NOTIFICATION SYSTEM
   ============================================================ */
const Toast = (() => {
  const container = document.getElementById('toastContainer');
  const ICONS = {
    success: 'fa-circle-check',
    error:   'fa-circle-xmark',
    info:    'fa-circle-info',
    warning: 'fa-triangle-exclamation',
  };
  const TITLES = {
    success: 'Berhasil',
    error:   'Gagal',
    info:    'Informasi',
    warning: 'Peringatan',
  };

  /**
   * Tampilkan toast
   * @param {string} type - success | error | info | warning
   * @param {string} message
   * @param {string} [title]
   * @param {number} [duration] ms
   */
  function show(type = 'info', message = '', title, duration = 4000) {
    const t = document.createElement('div');
    t.className = `toast ${type}`;
    t.style.setProperty('--duration', duration + 'ms');
    t.setAttribute('role', 'alert');
    t.innerHTML = `
      <div class="toast-icon"><i class="fa-solid ${ICONS[type] || ICONS.info}"></i></div>
      <div class="toast-content">
        <div class="toast-title">${escHtml(title || TITLES[type])}</div>
        <div class="toast-msg">${escHtml(message)}</div>
      </div>
      <button class="toast-close" aria-label="Tutup notifikasi"><i class="fa-solid fa-xmark"></i></button>
      <div class="toast-progress"></div>
    `;

    container.appendChild(t);

    const close = () => {
      t.classList.add('hiding');
      t.addEventListener('animationend', () => t.remove(), { once: true });
    };

    t.querySelector('.toast-close').addEventListener('click', close);

    const timer = setTimeout(close, duration);
    t.addEventListener('mouseenter', () => clearTimeout(timer));
    t.addEventListener('mouseleave', () => setTimeout(close, 1500));

    return t;
  }

  return {
    success: (msg, title, dur) => show('success', msg, title, dur),
    error:   (msg, title, dur) => show('error',   msg, title, dur),
    info:    (msg, title, dur) => show('info',     msg, title, dur),
    warning: (msg, title, dur) => show('warning',  msg, title, dur),
  };
})();


/* ============================================================
   4. LOADING SPINNER
   ============================================================ */
const Loader = (() => {
  const overlay = document.getElementById('loadingOverlay');
  const label   = document.getElementById('loadingLabel');

  function show(text = 'Memuat data…') {
    label.textContent = text;
    overlay.classList.add('show');
  }

  function hide() {
    overlay.classList.remove('show');
  }

  /** Wrapper: jalankan fn async dengan loading */
  async function run(fn, text) {
    show(text);
    try { return await fn(); }
    finally { hide(); }
  }

  return { show, hide, run };
})();


/* ============================================================
   5. STATE MANAGEMENT
   ============================================================ */
const State = {
  allDocs:        [],   // semua dokumen dari DB
  filteredDocs:   [],   // setelah filter & sort
  currentPage:    1,
  itemsPerPage:   10,
  searchQuery:    '',
  filterCategory: 'semua',
  sortBy:         'terbaru',
  viewMode:       'grid', // grid | table
  editingId:      null,   // id dokumen yang sedang diedit
  deleteId:       null,   // id dokumen yang akan dihapus
  pendingFile:    null,   // { name, type, data } untuk upload
  importData:     null,   // data import yang pending konfirmasi
  selectedDocs:   new Set(), // ids yang dipilih untuk bulk action
  bulkMode:       false,     // apakah mode bulk aktif
  filterFavorite: false,     // tampilkan hanya favorit
};


/* ============================================================
   5b. FAVORITES MODULE
   ============================================================ */
const Favorites = (() => {
  const KEY = 'arsip_favorites_v1';

  function load() {
    try { return new Set(JSON.parse(localStorage.getItem(KEY)) || []); }
    catch { return new Set(); }
  }

  function save(set) {
    localStorage.setItem(KEY, JSON.stringify([...set]));
  }

  function isFav(id) {
    return load().has(id);
  }

  function toggle(id) {
    const set = load();
    set.has(id) ? set.delete(id) : set.add(id);
    save(set);
    return set.has(id);
  }

  function getAll() {
    return load();
  }

  return { isFav, toggle, getAll };
})();


/* ============================================================
   6. DOM REFERENCES
   ============================================================ */
const $ = id => document.getElementById(id);

const DOM = {
  // Nav
  navItems:       document.querySelectorAll('.nav-item'),
  sidebar:        $('sidebar'),
  mainWrapper:    $('mainWrapper'),
  btnToggleSidebar: $('btnToggleSidebar'),
  iconToggle:     $('iconToggle'),
  btnMobileMenu:  $('btnMobileMenu'),

  // Header
  headerTitle:    $('headerTitle'),
  headerSearchWrap: $('headerSearchWrap'),
  headerSearch:   $('headerSearch'),
  clearSearch:    $('clearSearch'),
  btnDarkMode:    $('btnDarkMode'),
  iconDark:       $('iconDark'),
  btnAddDoc:      $('btnAddDoc'),
  badgeTotal:     $('badge-total'),

  // Pages
  pages:          document.querySelectorAll('.page-content'),

  // Dashboard
  statTotal:      $('statTotal'),
  statKategori:   $('statKategori'),
  statBulanIni:   $('statBulanIni'),
  statDenganFile: $('statDenganFile'),
  categoryList:   $('categoryList'),
  recentDocList:  $('recentDocList'),
  btnLihatSemua:  $('btnLihatSemua'),

  // Dokumen
  filterBar:      $('filterBar'),
  sortSelect:     $('sortSelect'),
  docsGrid:       $('docsGrid'),
  gridPagination: $('gridPagination'),
  docsTable:      $('docsTable'),
  tableBody:      $('tableBody'),
  tablePagination:$('tablePagination'),
  btnGridView:    $('btnGridView'),
  btnTableView:   $('btnTableView'),

  // Modal Form
  modalForm:      $('modalForm'),
  closeModalForm: $('closeModalForm'),
  cancelModalForm:$('cancelModalForm'),
  modalFormTitleText: $('modalFormTitleText'),
  docForm:        $('docForm'),
  docId:          $('docId'),
  docJudul:       $('docJudul'),
  docKategori:    $('docKategori'),
  docTanggal:     $('docTanggal'),
  docDeskripsi:   $('docDeskripsi'),
  docFile:        $('docFile'),
  uploadArea:     $('uploadArea'),
  filePreviewWrap:$('filePreviewWrap'),
  filePreviewBox: $('filePreviewBox'),
  fileInfoName:   $('fileInfoName'),
  fileInfoSize:   $('fileInfoSize'),
  btnRemoveFile:  $('btnRemoveFile'),
  btnSaveDoc:     $('btnSaveDoc'),
  saveBtnText:    $('saveBtnText'),
  spinSave:       $('spinSave'),

  // Modal Detail
  modalDetail:    $('modalDetail'),
  closeModalDetail:$('closeModalDetail'),
  closeModalDetailBtn: $('closeModalDetailBtn'),
  detailGrid:     $('detailGrid'),
  detailDesc:     $('detailDesc'),
  detailFileWrap: $('detailFileWrap'),
  btnDetailEdit:  $('btnDetailEdit'),

  // Modal Delete
  modalDelete:    $('modalDelete'),
  deleteDocTitle: $('deleteDocTitle'),
  cancelDelete:   $('cancelDelete'),
  confirmDelete:  $('confirmDelete'),
  spinDelete:     $('spinDelete'),

  // Import/Export
  btnExport:      $('btnExport'),
  spinExport:     $('spinExport'),
  btnImport:      $('btnImport'),
  spinImport:     $('spinImport'),
  importInput:    $('importInput'),
  importPreviewCard: $('importPreviewCard'),
  importPreviewBody: $('importPreviewBody'),
  btnCancelImport:$('btnCancelImport'),
  btnConfirmImport:$('btnConfirmImport'),
  spinConfirmImport: $('spinConfirmImport'),
};


/* ============================================================
   7. ROUTING / NAVIGATION
   ============================================================ */
async function navigateTo(pageId) {
  // Update nav items
  DOM.navItems.forEach(item => {
    item.classList.toggle('active', item.dataset.page === pageId);
  });

  // Show/hide pages
  DOM.pages.forEach(page => {
    page.classList.toggle('active', page.id === `page-${pageId}`);
  });

  // Update header
  const headerMap = {
    dashboard: {
      title:    'Dashboard',
      subtitle: 'Selamat datang di SiDoku',
      showSearch: false,
      showAdd: false,
    },
    dokumen: {
      title: 'Manajemen Dokumen',
      subtitle: 'Kelola semua arsip dokumen Anda',
      showSearch: true,
      showAdd: true,
    },
    'import-export': {
      title:    'Import & Export',
      subtitle: 'Backup dan restore data SiDoku',
      showSearch: false,
      showAdd: false,
    },
  };

  const info = headerMap[pageId] || headerMap.dashboard;
  DOM.headerTitle.querySelector('h1').textContent   = info.title;
  DOM.headerTitle.querySelector('p').textContent    = info.subtitle;
  DOM.headerSearchWrap.style.display = info.showSearch ? '' : 'none';
  DOM.btnAddDoc.style.display        = info.showAdd ? '' : 'none';

  // Mobile: close sidebar
  if (window.innerWidth <= 768) {
    DOM.sidebar.classList.remove('mobile-open');
  }

  // Selalu reload data dari DB agar badge & daftar dokumen selalu sinkron
  State.allDocs = await DB.getAll();
  updateStats();

  // Refresh render sesuai halaman
  if (pageId === 'dokumen')   renderDocuments();
  if (pageId === 'dashboard') {
    renderCategoryChart(State.allDocs, [...new Set(State.allDocs.map(d => d.kategori).filter(Boolean))]);
    renderRecentDocs(State.allDocs);
  }
}


/* ============================================================
   8. SIDEBAR TOGGLE
   ============================================================ */
let sidebarCollapsed = false;

function toggleSidebar() {
  sidebarCollapsed = !sidebarCollapsed;
  DOM.sidebar.classList.toggle('collapsed', sidebarCollapsed);
  DOM.mainWrapper.classList.toggle('sidebar-collapsed', sidebarCollapsed);
  DOM.iconToggle.className = sidebarCollapsed
    ? 'fa-solid fa-chevron-right'
    : 'fa-solid fa-chevron-left';
  localStorage.setItem('sidebarCollapsed', sidebarCollapsed);
}

function initSidebar() {
  const saved = localStorage.getItem('sidebarCollapsed') === 'true';
  if (saved) toggleSidebar();

  DOM.btnToggleSidebar.addEventListener('click', toggleSidebar);

  // Mobile hamburger
  DOM.btnMobileMenu.addEventListener('click', () => {
    DOM.sidebar.classList.toggle('mobile-open');
  });

  // Check responsive
  function checkMobile() {
    const isMobile = window.innerWidth <= 768;
    DOM.btnMobileMenu.style.display = isMobile ? '' : 'none';
  }
  checkMobile();
  window.addEventListener('resize', checkMobile);
}


/* ============================================================
   9. DARK MODE
   ============================================================ */
function initDarkMode() {
  const saved = localStorage.getItem('theme') || 'light';
  applyTheme(saved);

  DOM.btnDarkMode.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('theme', theme);
  DOM.iconDark.className = theme === 'dark'
    ? 'fa-solid fa-sun'
    : 'fa-solid fa-moon';
}


/* ============================================================
   10. DATA LOADING & STATISTICS
   ============================================================ */
async function loadData() {
  await Loader.run(async () => {
    State.allDocs = await DB.getAll();
  }, 'Memuat data…');
}

function updateStats() {
  const docs  = State.allDocs;
  const total = docs.length;

  // Gunakan getElementById langsung (tidak bergantung pada cached reference)
  // agar badge SELALU tersinkron meskipun ada edge case DOM refresh
  const setEl = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };

  setEl('statTotal',  total);
  setEl('badge-total', total);

  // Kategori unik
  const cats = [...new Set(docs.map(d => d.kategori).filter(Boolean))];
  setEl('statKategori', cats.length);

  // Bulan ini
  const now = new Date();
  const bulanIni = docs.filter(d => {
    if (!d.tanggal) return false;
    const t = new Date(d.tanggal);
    return t.getMonth() === now.getMonth() && t.getFullYear() === now.getFullYear();
  }).length;
  setEl('statBulanIni', bulanIni);

  // Dengan file
  const denganFile = docs.filter(d => d.file && d.file.data).length;
  setEl('statDenganFile', denganFile);

  // Update stat-change
  const changeEl = $('statRecentChange');
  changeEl.innerHTML = `<i class="fa-solid fa-arrow-up"></i> ${bulanIni} bulan ini`;

  // Update kategori chart
  renderCategoryChart(docs, cats);

  // Update recent docs
  renderRecentDocs(docs);
}

function renderCategoryChart(docs, cats) {
  if (!cats.length) {
    DOM.categoryList.innerHTML = `
      <div class="empty-state" style="padding:24px;">
        <div class="empty-ilustration" style="width:60px;height:60px;font-size:28px;"><i class="fa-solid fa-chart-pie"></i></div>
        <p>Belum ada data kategori</p>
      </div>`;
    return;
  }

  const counts = {};
  docs.forEach(d => { counts[d.kategori] = (counts[d.kategori] || 0) + 1; });
  const max = Math.max(...Object.values(counts));

  const items = cats
    .sort((a, b) => (counts[b] || 0) - (counts[a] || 0))
    .map(cat => `
      <div class="category-item">
        <span class="cat-label">${escHtml(cat)}</span>
        <div class="cat-bar-wrap">
          <div class="cat-bar" style="width:${max ? Math.round((counts[cat]/max)*100) : 0}%"></div>
        </div>
        <span class="cat-count">${counts[cat] || 0}</span>
      </div>
    `).join('');

  DOM.categoryList.innerHTML = items;
}

function renderRecentDocs(docs) {
  const recent = [...docs]
    .sort((a, b) => new Date(b.tanggal) - new Date(a.tanggal))
    .slice(0, 6);

  if (!recent.length) {
    DOM.recentDocList.innerHTML = `
      <div class="empty-state" style="padding:24px;">
        <div class="empty-ilustration" style="width:60px;height:60px;font-size:28px;"><i class="fa-solid fa-folder-open"></i></div>
        <p>Belum ada dokumen</p>
      </div>`;
    return;
  }

  DOM.recentDocList.innerHTML = recent.map(doc => {
    const fi = doc.file ? getFileIcon(doc.file.type) : { icon: 'fa-file', color: '#94a3b8' };
    return `
      <div class="recent-doc-item" data-id="${doc.id}" title="${escHtml(doc.judul)}">
        <div class="recent-doc-thumb">
          ${doc.file && doc.file.type && doc.file.type.startsWith('image/')
            ? `<img src="${doc.file.data}" alt="${escHtml(doc.judul)}" style="width:100%;height:100%;object-fit:cover;border-radius:var(--radius);" />`
            : `<i class="fa-solid ${fi.icon}" style="color:${fi.color}"></i>`
          }
        </div>
        <div class="recent-doc-info">
          <h4>${escHtml(doc.judul)}</h4>
          <p><span class="badge ${getCategoryBadge(doc.kategori)}" style="font-size:10px;">${escHtml(doc.kategori)}</span> &nbsp; ${formatRelativeDate(doc.tanggal)}</p>
        </div>
      </div>
    `;
  }).join('');

  // Click to view detail
  DOM.recentDocList.querySelectorAll('.recent-doc-item').forEach(el => {
    el.addEventListener('click', () => openDetailModal(Number(el.dataset.id)));
  });
}


/* ============================================================
   11. FILTER, SEARCH, SORT
   ============================================================ */
function applyFiltersAndSort(resetPage = true) {
  let docs = [...State.allDocs];

  // Filter favorit
  if (State.filterFavorite) {
    const favIds = Favorites.getAll();
    docs = docs.filter(d => favIds.has(d.id));
  }

  // Filter kategori
  if (State.filterCategory !== 'semua') {
    docs = docs.filter(d => d.kategori === State.filterCategory);
  }

  // Full-text Search: judul + kategori + deskripsi + nama file lampiran
  const q = State.searchQuery.trim().toLowerCase();
  if (q) {
    docs = docs.filter(d =>
      (d.judul           || '').toLowerCase().includes(q) ||
      (d.kategori        || '').toLowerCase().includes(q) ||
      (d.deskripsi       || '').toLowerCase().includes(q) ||
      (d.file?.name      || '').toLowerCase().includes(q)
    );
  }

  // Sort
  switch (State.sortBy) {
    case 'terbaru':   docs.sort((a,b) => new Date(b.tanggal) - new Date(a.tanggal)); break;
    case 'terlama':   docs.sort((a,b) => new Date(a.tanggal) - new Date(b.tanggal)); break;
    case 'judul-az':  docs.sort((a,b) => (a.judul||'').localeCompare(b.judul||'')); break;
    case 'judul-za':  docs.sort((a,b) => (b.judul||'').localeCompare(a.judul||'')); break;
  }

  State.filteredDocs = docs;

  // Hanya reset ke halaman 1 jika diminta (misal saat filter/search/sort berubah)
  // JANGAN reset jika dipanggil dari tombol pagination
  if (resetPage) State.currentPage = 1;
}

function buildFilterChips() {
  const cats = [...new Set(State.allDocs.map(d => d.kategori).filter(Boolean))].sort();
  const favCount = [...Favorites.getAll()].filter(id =>
    State.allDocs.some(d => d.id === id)).length;

  const chips = [
    { label: 'Semua', value: 'semua' },
    ...cats.map(c => ({ label: c, value: c })),
  ];

  // Update datalist untuk form tambah/edit dokumen
  const datalist = document.getElementById('kategoriList');
  if (datalist) {
    const defaultCats = ['Surat', 'Laporan', 'SK/Keputusan', 'Kontrak', 'Keuangan', 'Administrasi', 'Proposal', 'Notulen', 'Lainnya'];
    const allUniqueCats = [...new Set([...defaultCats, ...cats])].sort();
    datalist.innerHTML = allUniqueCats.map(c => `<option value="${escHtml(c)}"></option>`).join('');
  }

  // Chips kategori
  DOM.filterBar.innerHTML = chips.map(c => `
    <button class="filter-chip ${State.filterCategory === c.value && !State.filterFavorite ? 'active' : ''}" data-cat="${escHtml(c.value)}">
      ${escHtml(c.label)}
    </button>
  `).join('');

  // Chip Favorit
  DOM.filterBar.innerHTML += `
    <button class="filter-chip fav-chip ${State.filterFavorite ? 'active fav-active' : ''}" id="chipFavorit" data-cat="__favorit__">
      <i class="fa-solid fa-star"></i> Favorit
      ${favCount > 0 ? `<span class="fav-chip-count">${favCount}</span>` : ''}
    </button>`;

  DOM.filterBar.querySelectorAll('.filter-chip').forEach(btn => {
    // Drag-over handler (category chip sebagai drop target)
    btn.addEventListener('dragover', e => {
      if (btn.dataset.cat !== '__favorit__') {
        e.preventDefault();
        btn.classList.add('drag-over');
      }
    });
    btn.addEventListener('dragleave', () => btn.classList.remove('drag-over'));
    btn.addEventListener('drop', e => {
      e.preventDefault();
      btn.classList.remove('drag-over');
      const docId = Number(e.dataTransfer.getData('text/plain'));
      if (docId && btn.dataset.cat && btn.dataset.cat !== '__favorit__' && btn.dataset.cat !== 'semua') {
        reassignCategory(docId, btn.dataset.cat);
      }
    });

    btn.addEventListener('click', () => {
      if (btn.dataset.cat === '__favorit__') {
        State.filterFavorite = !State.filterFavorite;
        State.filterCategory = 'semua';
      } else {
        State.filterCategory = btn.dataset.cat;
        State.filterFavorite = false;
      }
      renderDocuments();
    });
  });
}


/* ============================================================
   12. RENDER DOCUMENTS
   ============================================================ */
/**
 * @param {boolean} resetPage - true (default) = reset ke halaman 1
 *                              false          = pertahankan halaman saat ini (untuk pagination)
 */
function renderDocuments(resetPage = true) {
  buildFilterChips();
  applyFiltersAndSort(resetPage);

  // Update info jumlah dokumen di header section
  const infoEl = document.getElementById('docListInfo');
  if (infoEl) {
    const total      = State.allDocs.length;
    const filtered   = State.filteredDocs.length;
    const isFiltered = State.filterCategory !== 'semua' || State.searchQuery.trim().length > 0;
    infoEl.textContent = isFiltered
      ? `Menampilkan ${filtered} dari ${total} dokumen`
      : `${total} dokumen`;
  }

  if (State.viewMode === 'grid') {
    renderGrid();
    DOM.docsGrid.classList.remove('hidden');
    DOM.docsTable.classList.add('hidden');
  } else {
    renderTable();
    DOM.docsGrid.classList.add('hidden');
    DOM.docsTable.classList.remove('hidden');
  }
}

/** Render Grid View */
function renderGrid() {
  const q = State.searchQuery.trim().toLowerCase();

  if (!State.filteredDocs.length) {
    DOM.docsGrid.innerHTML = renderEmptyState();
    DOM.gridPagination.innerHTML = '';
    return;
  }

  const start     = (State.currentPage - 1) * State.itemsPerPage;
  const paginated = State.filteredDocs.slice(start, start + State.itemsPerPage);

  DOM.docsGrid.innerHTML = paginated.map(doc => {
    const fi       = doc.file ? getFileIcon(doc.file.type) : null;
    const isFav    = Favorites.isFav(doc.id);
    const isSelected = State.selectedDocs.has(doc.id);
    const thumbHtml = doc.file && doc.file.type && doc.file.type.startsWith('image/')
      ? `<img src="${doc.file.data}" alt="${escHtml(doc.judul)}" loading="lazy" />`
      : `<i class="fa-solid ${fi ? fi.icon : 'fa-file'}" style="${fi ? `color:${fi.color}` : ''}"></i>`;

    return `
      <div class="doc-card ${isSelected ? 'selected' : ''}"
           data-id="${doc.id}"
           draggable="true">
        <!-- Checkbox bulk select -->
        <label class="doc-card-checkbox" title="Pilih dokumen">
          <input type="checkbox" class="bulk-checkbox" data-id="${doc.id}" ${isSelected ? 'checked' : ''} />
          <span class="checkmark"><i class="fa-solid fa-check"></i></span>
        </label>
        <!-- Favorit -->
        <button class="btn-fav ${isFav ? 'active' : ''}" data-action="fav" data-id="${doc.id}"
                title="${isFav ? 'Hapus dari favorit' : 'Tambah ke favorit'}" aria-label="Toggle favorit">
          <i class="fa-${isFav ? 'solid' : 'regular'} fa-star"></i>
        </button>
        <div class="doc-card-thumb">${thumbHtml}</div>
        <div class="doc-card-body">
          <span class="doc-card-category badge ${getCategoryBadge(doc.kategori)}">
            <i class="fa-solid fa-tag"></i>${escHtml(doc.kategori)}
          </span>
          <div class="doc-card-title">${highlightText(doc.judul, q)}</div>
          <div class="doc-card-desc">${highlightText(doc.deskripsi || '–', q)}</div>
        </div>
        <div class="doc-card-footer">
          <span class="doc-card-date">
            <i class="fa-solid fa-calendar"></i> ${formatDate(doc.tanggal)}
          </span>
          <div class="action-btns">
            <button class="btn-action view" data-action="view" data-id="${doc.id}" title="Lihat Detail" aria-label="Lihat detail">
              <i class="fa-solid fa-eye"></i>
            </button>
            <button class="btn-action edit" data-action="edit" data-id="${doc.id}" title="Edit" aria-label="Edit dokumen">
              <i class="fa-solid fa-pen"></i>
            </button>
            <button class="btn-action delete" data-action="delete" data-id="${doc.id}" title="Hapus" aria-label="Hapus dokumen">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  // Action buttons
  DOM.docsGrid.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = Number(btn.dataset.id);
      if (btn.dataset.action === 'fav') {
        toggleFavorite(id);
      } else {
        handleDocAction(btn.dataset.action, id);
      }
    });
  });

  // Checkbox bulk
  DOM.docsGrid.querySelectorAll('.bulk-checkbox').forEach(cb => {
    cb.addEventListener('change', e => {
      e.stopPropagation();
      const id = Number(cb.dataset.id);
      if (cb.checked) State.selectedDocs.add(id); else State.selectedDocs.delete(id);
      updateBulkToolbar();
      cb.closest('.doc-card').classList.toggle('selected', cb.checked);
    });
  });

  // Card click
  DOM.docsGrid.querySelectorAll('.doc-card').forEach(card => {
    card.addEventListener('click', e => {
      if (!e.target.closest('[data-action]') && !e.target.closest('.doc-card-checkbox')) {
        openDetailModal(Number(card.dataset.id));
      }
    });

    // Drag-to-category
    card.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/plain', card.dataset.id);
      card.classList.add('dragging');
    });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
  });

  renderPagination(DOM.gridPagination, 'grid');
}

/** Render Table View */
function renderTable() {
  const q = State.searchQuery.trim().toLowerCase();

  if (!State.filteredDocs.length) {
    DOM.tableBody.innerHTML = `<tr><td colspan="7">${renderEmptyState()}</td></tr>`;
    DOM.tablePagination.innerHTML = '';
    return;
  }

  const start     = (State.currentPage - 1) * State.itemsPerPage;
  const paginated = State.filteredDocs.slice(start, start + State.itemsPerPage);

  DOM.tableBody.innerHTML = paginated.map((doc, idx) => {
    const fi         = doc.file ? getFileIcon(doc.file.type) : null;
    const isFav      = Favorites.isFav(doc.id);
    const isSelected = State.selectedDocs.has(doc.id);
    return `
      <tr data-id="${doc.id}" class="${isSelected ? 'row-selected' : ''}" draggable="true">
        <td>
          <label class="table-checkbox">
            <input type="checkbox" class="bulk-checkbox" data-id="${doc.id}" ${isSelected ? 'checked' : ''} />
            <span class="checkmark"><i class="fa-solid fa-check"></i></span>
          </label>
        </td>
        <td style="color:var(--text-3);font-weight:600;">${start + idx + 1}</td>
        <td>
          <div style="display:flex;align-items:center;gap:8px;">
            <button class="btn-fav-sm ${isFav ? 'active' : ''}" data-action="fav" data-id="${doc.id}" title="${isFav ? 'Hapus favorit' : 'Tambah favorit'}">
              <i class="fa-${isFav ? 'solid' : 'regular'} fa-star"></i>
            </button>
            <div>
              <div style="font-weight:600;color:var(--text);">${highlightText(doc.judul, q)}</div>
              ${doc.deskripsi ? `<div style="font-size:12px;color:var(--text-3);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:260px;">${escHtml(doc.deskripsi)}</div>` : ''}
            </div>
          </div>
        </td>
        <td><span class="badge ${getCategoryBadge(doc.kategori)}">${escHtml(doc.kategori)}</span></td>
        <td style="white-space:nowrap;color:var(--text-2);">${formatDate(doc.tanggal)}</td>
        <td>
          ${fi ? `<span style="color:${fi.color};"><i class="fa-solid ${fi.icon}"></i> ${escHtml(doc.file.name || '')}</span>`
               : `<span style="color:var(--text-3);font-size:12px;">–</span>`}
        </td>
        <td>
          <div class="action-btns">
            <button class="btn-action view" data-action="view" data-id="${doc.id}" title="Lihat Detail" aria-label="Lihat detail"><i class="fa-solid fa-eye"></i></button>
            <button class="btn-action edit" data-action="edit" data-id="${doc.id}" title="Edit" aria-label="Edit dokumen"><i class="fa-solid fa-pen"></i></button>
            <button class="btn-action delete" data-action="delete" data-id="${doc.id}" title="Hapus" aria-label="Hapus dokumen"><i class="fa-solid fa-trash"></i></button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  // Events table
  DOM.tableBody.querySelectorAll('[data-action]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = Number(btn.dataset.id);
      if (btn.dataset.action === 'fav') toggleFavorite(id);
      else handleDocAction(btn.dataset.action, id);
    });
  });

  DOM.tableBody.querySelectorAll('.bulk-checkbox').forEach(cb => {
    cb.addEventListener('change', e => {
      e.stopPropagation();
      const id = Number(cb.dataset.id);
      if (cb.checked) State.selectedDocs.add(id); else State.selectedDocs.delete(id);
      updateBulkToolbar();
      cb.closest('tr').classList.toggle('row-selected', cb.checked);
    });
  });

  // Drag-to-category for table rows
  DOM.tableBody.querySelectorAll('tr[draggable]').forEach(row => {
    row.addEventListener('dragstart', e => {
      e.dataTransfer.setData('text/plain', row.dataset.id);
      row.classList.add('dragging');
    });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
  });

  renderPagination(DOM.tablePagination, 'table');
}

/** Render Pagination */
function renderPagination(container, scrollTarget = 'grid') {
  const total = State.filteredDocs.length;
  const pages = Math.ceil(total / State.itemsPerPage);
  const cur   = State.currentPage;

  if (pages <= 1) { container.innerHTML = ''; return; }

  // Hitung range halaman yang ditampilkan (maks 5 tombol)
  const delta   = 2;
  const rangeStart = Math.max(1, cur - delta);
  const rangeEnd   = Math.min(pages, cur + delta);

  let html = `
    <div class="pagination-inner">
      <span class="page-info">Halaman ${cur} dari ${pages} &nbsp;·&nbsp; ${total} dokumen</span>
      <div class="page-btns">
        <button class="page-btn page-nav" data-page="${cur - 1}" ${cur === 1 ? 'disabled' : ''} title="Halaman sebelumnya">
          <i class="fa-solid fa-chevron-left"></i>
        </button>`;

  if (rangeStart > 1) {
    html += `<button class="page-btn" data-page="1">1</button>`;
    if (rangeStart > 2) html += `<span class="page-ellipsis">…</span>`;
  }

  for (let i = rangeStart; i <= rangeEnd; i++) {
    html += `<button class="page-btn ${i === cur ? 'active' : ''}" data-page="${i}">${i}</button>`;
  }

  if (rangeEnd < pages) {
    if (rangeEnd < pages - 1) html += `<span class="page-ellipsis">…</span>`;
    html += `<button class="page-btn" data-page="${pages}">${pages}</button>`;
  }

  html += `
        <button class="page-btn page-nav" data-page="${cur + 1}" ${cur === pages ? 'disabled' : ''} title="Halaman berikutnya">
          <i class="fa-solid fa-chevron-right"></i>
        </button>
      </div>
    </div>`;

  container.innerHTML = html;
  container.querySelectorAll('.page-btn:not([disabled])').forEach(btn => {
    btn.addEventListener('click', () => {
      State.currentPage = Number(btn.dataset.page);
      // Panggil dengan resetPage=false agar tidak kembali ke halaman 1
      renderDocuments(false);
      const el = scrollTarget === 'table' ? DOM.docsTable : DOM.docsGrid;
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

/** Empty state HTML */
function renderEmptyState() {
  const isSearch = State.searchQuery.trim().length > 0;
  return `
    <div class="empty-state">
      <div class="empty-ilustration">
        <i class="fa-solid fa-${isSearch ? 'magnifying-glass' : 'folder-open'}"></i>
      </div>
      <h3>${isSearch ? 'Tidak Ditemukan' : 'Belum Ada Dokumen'}</h3>
      <p>${isSearch
        ? `Tidak ada dokumen yang cocok dengan "<strong>${escHtml(State.searchQuery)}</strong>"`
        : 'Mulai dengan menambahkan dokumen pertama Anda. Klik tombol Tambah untuk memulai.'
      }</p>
      ${!isSearch ? `<button class="btn btn-primary" onclick="openAddModal()">
        <i class="fa-solid fa-plus"></i> Tambah Dokumen
      </button>` : ''}
    </div>
  `;
}

/** Handler aksi (view/edit/delete) */
function handleDocAction(action, id) {
  switch (action) {
    case 'view':   openDetailModal(id); break;
    case 'edit':   openEditModal(id);  break;
    case 'delete': openDeleteModal(id); break;
  }
}


/* ============================================================
   13. MODAL: TAMBAH / EDIT DOKUMEN
   ============================================================ */
function openAddModal() {
  State.editingId  = null;
  State.pendingFile = null;
  DOM.modalFormTitleText.textContent = 'Tambah Dokumen';
  DOM.saveBtnText.textContent        = 'Simpan';
  DOM.docForm.reset();
  // Set tanggal ke hari ini
  DOM.docTanggal.value = new Date().toISOString().slice(0, 10);
  clearFilePreview();
  openModal(DOM.modalForm);
  setTimeout(() => DOM.docJudul.focus(), 300);
}

async function openEditModal(id) {
  const doc = await DB.getById(id);
  if (!doc) { Toast.error('Dokumen tidak ditemukan.'); return; }

  State.editingId  = id;
  State.pendingFile = doc.file || null;
  DOM.modalFormTitleText.textContent = 'Edit Dokumen';
  DOM.saveBtnText.textContent        = 'Simpan Perubahan';
  DOM.docId.value         = doc.id;
  DOM.docJudul.value      = doc.judul    || '';
  DOM.docKategori.value   = doc.kategori || '';
  DOM.docTanggal.value    = doc.tanggal  || '';
  DOM.docDeskripsi.value  = doc.deskripsi|| '';

  if (doc.file && doc.file.data) {
    showFilePreview(doc.file);
  } else {
    clearFilePreview();
  }

  openModal(DOM.modalForm);
  setTimeout(() => DOM.docJudul.focus(), 300);
}

async function saveDocument() {
  // Validasi
  const judul    = DOM.docJudul.value.trim();
  const kategori = DOM.docKategori.value;
  const tanggal  = DOM.docTanggal.value;

  if (!judul)    { DOM.docJudul.focus();    Toast.warning('Judul dokumen wajib diisi.'); return; }
  if (!kategori) { DOM.docKategori.focus(); Toast.warning('Kategori wajib dipilih.');    return; }
  if (!tanggal)  { DOM.docTanggal.focus();  Toast.warning('Tanggal wajib diisi.');       return; }

  // Disable tombol
  setLoading(DOM.btnSaveDoc, DOM.spinSave, true);

  try {
    const data = {
      judul,
      kategori,
      tanggal,
      deskripsi: DOM.docDeskripsi.value.trim(),
      file: State.pendingFile,
    };

    if (State.editingId) {
      data.id = State.editingId;
      await DB.update(data);
    } else {
      await DB.add(data);
    }

    // Refresh data & badge SEBELUM menutup modal dan menampilkan toast
    // agar angka badge sudah terupdate saat user melihatnya
    await refreshAll();

    closeModal(DOM.modalForm);
    Toast.success(State.editingId ? 'Dokumen berhasil diperbarui.' : 'Dokumen berhasil ditambahkan.');

  } catch (err) {
    console.error(err);
    Toast.error('Terjadi kesalahan saat menyimpan: ' + err.message);
  } finally {
    setLoading(DOM.btnSaveDoc, DOM.spinSave, false);
  }
}


/* ============================================================
   14. MODAL: DETAIL DOKUMEN
   ============================================================ */
// Simpan referensi file dokumen yang sedang dibuka di detail modal
// agar tombol download bisa mengaksesnya tanpa data URI di HTML.
let _detailFileObj = null;
let _detailBlobURL  = null; // Blob URL untuk PDF embed (harus direvoke saat modal ditutup)

async function openDetailModal(id) {
  const doc = await DB.getById(id);
  if (!doc) { Toast.error('Dokumen tidak ditemukan.'); return; }

  State.editingId = id;

  // Isi detail grid
  DOM.detailGrid.innerHTML = `
    <div class="detail-item">
      <div class="detail-label">Judul</div>
      <div class="detail-value">${escHtml(doc.judul)}</div>
    </div>
    <div class="detail-item">
      <div class="detail-label">Kategori</div>
      <div class="detail-value"><span class="badge ${getCategoryBadge(doc.kategori)}">${escHtml(doc.kategori)}</span></div>
    </div>
    <div class="detail-item">
      <div class="detail-label">Tanggal</div>
      <div class="detail-value"><i class="fa-solid fa-calendar" style="color:var(--primary);margin-right:4px;"></i>${formatDate(doc.tanggal)}</div>
    </div>
    <div class="detail-item">
      <div class="detail-label">Ditambahkan</div>
      <div class="detail-value">${formatRelativeDate(doc.tanggal)}</div>
    </div>
  `;

  // Deskripsi
  DOM.detailDesc.textContent = doc.deskripsi || '(Tidak ada deskripsi)';

  // File preview — gunakan Blob URL agar kompatibel di semua browser
  // termasuk untuk file hasil import (Chrome memblokir data URI panjang di href/embed)
  DOM.detailFileWrap.innerHTML = '';

  // Revoke Blob URL sebelumnya jika ada
  if (_detailBlobURL) { URL.revokeObjectURL(_detailBlobURL); _detailBlobURL = null; }

  _detailFileObj = (doc.file && doc.file.data) ? doc.file : null;

  if (_detailFileObj) {
    const fi       = getFileIcon(_detailFileObj.type);
    const fileBlob = dataURItoBlob(_detailFileObj.data);

    if (!fileBlob) {
      // data base64 rusak
      DOM.detailFileWrap.innerHTML = `
        <div class="no-file-preview">
          <i class="fa-solid fa-triangle-exclamation" style="color:var(--danger);"></i>
          <p>File tidak dapat dibaca (data mungkin rusak)</p>
        </div>`;
    } else if (_detailFileObj.type && _detailFileObj.type.startsWith('image/')) {
      // Gambar: <img src="data:..."> masih aman dan efisien
      DOM.detailFileWrap.innerHTML = `
        <div class="preview-file-wrap">
          <img src="${_detailFileObj.data}" alt="${escHtml(doc.judul)}" />
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12px;color:var(--text-3);">
          <i class="fa-solid ${fi.icon}" style="color:${fi.color};"></i>
          <span>${escHtml(_detailFileObj.name || '')}</span>
          ${_detailFileObj.size ? `<span>· ${formatSize(_detailFileObj.size)}</span>` : ''}
          <button class="btn btn-primary btn-sm" id="btnDownloadFile" style="margin-left:auto;">
            <i class="fa-solid fa-download"></i> Download
          </button>
        </div>`;
    } else if (_detailFileObj.type === 'application/pdf') {
      // PDF: buat Blob URL agar embed berfungsi (data URI di embed diblokir Chrome)
      _detailBlobURL = URL.createObjectURL(fileBlob);
      DOM.detailFileWrap.innerHTML = `
        <div class="preview-file-wrap">
          <embed src="${_detailBlobURL}" type="application/pdf" />
        </div>
        <div style="display:flex;align-items:center;gap:8px;margin-top:8px;font-size:12px;color:var(--text-3);">
          <i class="fa-solid ${fi.icon}" style="color:${fi.color};"></i>
          <span>${escHtml(_detailFileObj.name || '')}</span>
          ${_detailFileObj.size ? `<span>· ${formatSize(_detailFileObj.size)}</span>` : ''}
          <button class="btn btn-primary btn-sm" id="btnDownloadFile" style="margin-left:auto;">
            <i class="fa-solid fa-download"></i> Download
          </button>
        </div>`;
    } else {
      // Tipe lain (Word, Excel, PPT, TXT, dll.)
      DOM.detailFileWrap.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;padding:16px;background:var(--surface-2);border:1.5px solid var(--border);border-radius:var(--radius);">
          <i class="fa-solid ${fi.icon}" style="font-size:36px;color:${fi.color};"></i>
          <div style="flex:1;">
            <div style="font-weight:700;font-size:14px;">${escHtml(_detailFileObj.name || 'File')}</div>
            <div style="font-size:12px;color:var(--text-3);margin-top:2px;">
              ${escHtml(_detailFileObj.type || 'Unknown type')}
              ${_detailFileObj.size ? ' · ' + formatSize(_detailFileObj.size) : ''}
            </div>
          </div>
          <button class="btn btn-primary btn-sm" id="btnDownloadFile">
            <i class="fa-solid fa-download"></i> Download
          </button>
        </div>`;
    }

    // Pasang event listener pada tombol download (dengan Blob URL, bukan data URI di href)
    const btnDL = document.getElementById('btnDownloadFile');
    if (btnDL) btnDL.addEventListener('click', () => downloadFile(_detailFileObj));

  } else {
    DOM.detailFileWrap.innerHTML = `
      <div class="no-file-preview">
        <i class="fa-solid fa-paperclip-slash" style="color:var(--text-3);"></i>
        <p>Tidak ada lampiran file</p>
      </div>`;
  }

  // Button edit di modal detail
  DOM.btnDetailEdit.onclick = () => {
    closeModal(DOM.modalDetail);
    setTimeout(() => openEditModal(id), 200);
  };

  openModal(DOM.modalDetail);
}


/* ============================================================
   15. MODAL: HAPUS DOKUMEN
   ============================================================ */
async function openDeleteModal(id) {
  const doc = await DB.getById(id);
  if (!doc) { Toast.error('Dokumen tidak ditemukan.'); return; }

  State.deleteId = id;
  DOM.deleteDocTitle.textContent = doc.judul;
  openModal(DOM.modalDelete);
}

async function deleteDocument() {
  if (!State.deleteId) return;
  setLoading(DOM.confirmDelete, DOM.spinDelete, true);

  try {
    await DB.remove(State.deleteId);
    State.deleteId = null;

    // Refresh data & badge SEBELUM menutup modal dan toast
    // agar angka sudah berubah saat user melihat sidebar
    await refreshAll();

    closeModal(DOM.modalDelete);
    Toast.success('Dokumen berhasil dihapus.');
  } catch (err) {
    Toast.error('Gagal menghapus dokumen: ' + err.message);
  } finally {
    setLoading(DOM.confirmDelete, DOM.spinDelete, false);
  }
}


/* ============================================================
   16. FILE UPLOAD HANDLING
   ============================================================ */
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB

async function handleFileSelect(file) {
  if (!file) return;

  if (file.size > MAX_FILE_SIZE) {
    Toast.warning(`Ukuran file terlalu besar. Maksimal 2 MB (saat ini: ${formatSize(file.size)})`);
    DOM.docFile.value = '';
    return;
  }

  try {
    const base64 = await fileToBase64(file);
    State.pendingFile = {
      name: file.name,
      type: file.type,
      size: file.size,
      data: base64,
    };
    showFilePreview(State.pendingFile);
    Toast.info(`File "${file.name}" siap diunggah.`);
  } catch {
    Toast.error('Gagal memproses file.');
  }
}

function showFilePreview(fileObj) {
  if (!fileObj || !fileObj.data) return;

  DOM.filePreviewWrap.classList.add('show');
  DOM.fileInfoName.textContent = fileObj.name || 'File';
  DOM.fileInfoSize.textContent = fileObj.size ? formatSize(fileObj.size) : '';

  // Preview content
  if (fileObj.type && fileObj.type.startsWith('image/')) {
    DOM.filePreviewBox.innerHTML = `<img src="${fileObj.data}" alt="Preview" style="max-height:180px;object-fit:contain;" />`;
  } else if (fileObj.type === 'application/pdf') {
    const fi = getFileIcon(fileObj.type);
    DOM.filePreviewBox.innerHTML = `
      <div class="pdf-preview">
        <i class="fa-solid ${fi.icon}" style="font-size:32px;color:${fi.color};"></i>
        <div>
          <div style="font-weight:600;">${escHtml(fileObj.name)}</div>
          <div style="font-size:12px;color:var(--text-3);">PDF Document</div>
        </div>
      </div>`;
  } else {
    const fi = getFileIcon(fileObj.type);
    DOM.filePreviewBox.innerHTML = `
      <div class="pdf-preview">
        <i class="fa-solid ${fi.icon}" style="font-size:32px;color:${fi.color};"></i>
        <div>
          <div style="font-weight:600;">${escHtml(fileObj.name)}</div>
          <div style="font-size:12px;color:var(--text-3);">${escHtml(fileObj.type || 'File')}</div>
        </div>
      </div>`;
  }
}

function clearFilePreview() {
  State.pendingFile = null;
  DOM.filePreviewWrap.classList.remove('show');
  DOM.filePreviewBox.innerHTML = '';
  DOM.fileInfoName.textContent = '';
  DOM.fileInfoSize.textContent = '';
  DOM.docFile.value = '';
}

function initDragDrop() {
  const area = DOM.uploadArea;

  area.addEventListener('dragover', e => {
    e.preventDefault();
    area.classList.add('dragover');
  });

  area.addEventListener('dragleave', () => {
    area.classList.remove('dragover');
  });

  area.addEventListener('drop', e => {
    e.preventDefault();
    area.classList.remove('dragover');
    const file = e.dataTransfer.files[0];
    if (file) handleFileSelect(file);
  });

  DOM.docFile.addEventListener('change', e => {
    const file = e.target.files[0];
    if (file) handleFileSelect(file);
  });

  DOM.btnRemoveFile.addEventListener('click', () => {
    clearFilePreview();
    Toast.info('File dihapus dari form.');
  });

  // Keyboard + click on upload area (tapi bukan input sendiri)
  area.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      DOM.docFile.click();
    }
  });
}


/* ============================================================
   17. EXPORT / IMPORT
   ============================================================ */
async function exportData() {
  setLoading(DOM.btnExport, DOM.spinExport, true);

  try {
    await new Promise(r => setTimeout(r, 500)); // simulate
    const docs = await DB.getAll();

    if (!docs.length) {
      Toast.warning('Tidak ada data untuk diexport.');
      return;
    }

    const exportObj = {
      version:     '1.0',
      exportedAt:  new Date().toISOString(),
      app:         'SiDoku',
      total:       docs.length,
      data:        docs,
    };

    const json     = JSON.stringify(exportObj, null, 2);
    const blob     = new Blob([json], { type: 'application/json' });
    const url      = URL.createObjectURL(blob);
    const a        = document.createElement('a');
    const filename = `arsip-dokumen-${new Date().toISOString().slice(0,10)}.json`;

    a.href     = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    Toast.success(`${docs.length} dokumen berhasil diexport ke "${filename}".`);
  } catch (err) {
    Toast.error('Gagal mengexport data: ' + err.message);
  } finally {
    setLoading(DOM.btnExport, DOM.spinExport, false);
  }
}

function triggerImport() {
  DOM.importInput.click();
}

async function handleImportFile(file) {
  if (!file || file.type !== 'application/json') {
    Toast.error('File harus berformat JSON.');
    return;
  }

  setLoading(DOM.btnImport, DOM.spinImport, true);

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);

    // Validasi struktur
    if (!parsed.data || !Array.isArray(parsed.data)) {
      throw new Error('Format file JSON tidak valid. Pastikan file dari aplikasi ini.');
    }

    // Validasi item
    const valid = [];
    const invalid = [];
    parsed.data.forEach((item, i) => {
      if (item.judul && item.kategori && item.tanggal) {
        valid.push(item);
      } else {
        invalid.push(i + 1);
      }
    });

    if (!valid.length) {
      Toast.warning('Tidak ada data valid yang dapat diimport.');
      return;
    }

    State.importData = valid;

    // Tampilkan preview
    DOM.importPreviewBody.innerHTML = `
      <div style="display:flex;gap:16px;flex-wrap:wrap;margin-bottom:16px;">
        <div style="flex:1;min-width:160px;background:var(--primary-bg);border-radius:var(--radius);padding:14px;text-align:center;">
          <div style="font-size:28px;font-weight:800;color:var(--primary);">${valid.length}</div>
          <div style="font-size:12px;color:var(--text-2);">Dokumen Valid</div>
        </div>
        ${invalid.length ? `
        <div style="flex:1;min-width:160px;background:#fef2f2;border-radius:var(--radius);padding:14px;text-align:center;">
          <div style="font-size:28px;font-weight:800;color:var(--danger);">${invalid.length}</div>
          <div style="font-size:12px;color:var(--text-2);">Data Tidak Valid</div>
        </div>` : ''}
        <div style="flex:1;min-width:160px;background:#ecfdf5;border-radius:var(--radius);padding:14px;text-align:center;">
          <div style="font-size:28px;font-weight:800;color:var(--success);">${parsed.exportedAt ? new Date(parsed.exportedAt).toLocaleDateString('id-ID') : '–'}</div>
          <div style="font-size:12px;color:var(--text-2);">Tanggal Export</div>
        </div>
      </div>
      <div style="max-height:280px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius);overflow:hidden;">
        <table class="data-table">
          <thead><tr><th>#</th><th>Judul</th><th>Kategori</th><th>Tanggal</th><th>File</th></tr></thead>
          <tbody>
            ${valid.slice(0,20).map((doc, i) => `
              <tr>
                <td style="color:var(--text-3);">${i+1}</td>
                <td style="font-weight:600;">${escHtml(doc.judul)}</td>
                <td><span class="badge ${getCategoryBadge(doc.kategori)}">${escHtml(doc.kategori)}</span></td>
                <td>${formatDate(doc.tanggal)}</td>
                <td>${doc.file ? '<i class="fa-solid fa-paperclip" style="color:var(--primary);"></i>' : '–'}</td>
              </tr>
            `).join('')}
            ${valid.length > 20 ? `<tr><td colspan="5" style="text-align:center;color:var(--text-3);font-style:italic;">...dan ${valid.length - 20} lainnya</td></tr>` : ''}
          </tbody>
        </table>
      </div>
      ${invalid.length ? `<div style="margin-top:10px;padding:10px 14px;background:#fef2f2;border-radius:var(--radius);font-size:12.5px;color:var(--danger);">
        <i class="fa-solid fa-triangle-exclamation"></i>
        Baris tidak valid (dilewati): ${invalid.join(', ')}
      </div>` : ''}
    `;

    DOM.importPreviewCard.classList.remove('hidden');
    DOM.importPreviewCard.scrollIntoView({ behavior: 'smooth' });
    Toast.info(`${valid.length} dokumen siap diimport. Klik "Konfirmasi Import" untuk melanjutkan.`);

  } catch (err) {
    Toast.error('Gagal membaca file: ' + err.message);
  } finally {
    DOM.importInput.value = '';
    setLoading(DOM.btnImport, DOM.spinImport, false);
  }
}

async function confirmImport() {
  if (!State.importData || !State.importData.length) return;

  setLoading(DOM.btnConfirmImport, DOM.spinConfirmImport, true);

  try {
    const count = State.importData.length;

    await Loader.run(async () => {
      for (const doc of State.importData) {
        // Hapus id lama agar auto-increment menghasilkan id baru
        const { id, ...cleanDoc } = doc;
        await DB.add(cleanDoc);
      }
    }, `Mengimport ${count} dokumen…`);

    // Reset state import
    State.importData = null;
    DOM.importPreviewCard.classList.add('hidden');

    // Reset filter & search agar semua data terlihat
    State.filterCategory = 'semua';
    State.searchQuery    = '';
    State.sortBy         = 'terbaru';
    DOM.headerSearch.value   = '';
    DOM.sortSelect.value     = 'terbaru';

    // Muat ulang semua data dari DB
    State.allDocs = await DB.getAll();
    updateStats();

    // Navigasi otomatis ke halaman Dokumen agar data langsung terbaca
    navigateTo('dokumen');

    Toast.success(`${count} dokumen berhasil diimport dan ditampilkan!`, 'Import Selesai', 5000);

  } catch (err) {
    Toast.error('Gagal mengimport data: ' + err.message);
  } finally {
    setLoading(DOM.btnConfirmImport, DOM.spinConfirmImport, false);
  }
}


/* ============================================================
   18. MODAL HELPERS
   ============================================================ */
function openModal(overlay) {
  overlay.classList.add('show');
  document.body.style.overflow = 'hidden';
}

function closeModal(overlay) {
  overlay.classList.remove('show');
  document.body.style.overflow = '';
  // Revoke Blob URL PDF saat modal detail ditutup agar tidak memory leak
  if (overlay === DOM.modalDetail && _detailBlobURL) {
    URL.revokeObjectURL(_detailBlobURL);
    _detailBlobURL = null;
  }
}

// Tutup modal saat klik overlay
[DOM.modalForm, DOM.modalDetail, DOM.modalDelete].forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) closeModal(overlay);
  });
});



/* ============================================================
   18b. FAVORITES, BULK ACTION & DRAG-TO-CATEGORY
   ============================================================ */

/** Toggle favorit satu dokumen */
function toggleFavorite(id) {
  const nowFav = Favorites.toggle(id);
  renderDocuments(false);
  Toast[nowFav ? 'success' : 'info'](
    nowFav ? 'Dokumen ditambahkan ke favorit.' : 'Dokumen dihapus dari favorit.',
    nowFav ? '⭐ Favorit' : 'Favorit'
  );
}

/** Reassign kategori dokumen via drag-to-chip */
async function reassignCategory(docId, newKategori) {
  try {
    const doc = await DB.getById(docId);
    if (!doc) return;
    if (doc.kategori === newKategori) return;
    await DB.update({ ...doc, kategori: newKategori });
    await loadData();
    renderDocuments(false);
    Toast.success(`Kategori dipindahkan ke "${newKategori}".`, 'Pindah Kategori');
  } catch (err) {
    Toast.error('Gagal memindahkan kategori: ' + err.message);
  }
}

/** Update toolbar bulk action */
function updateBulkToolbar() {
  const count   = State.selectedDocs.size;
  const toolbar = document.getElementById('bulkToolbar');
  const countEl = document.getElementById('bulkCount');
  if (!toolbar) return;
  toolbar.classList.toggle('show', count > 0);
  if (countEl) countEl.textContent = count;
}

/** Pilih semua dokumen di halaman saat ini */
function selectAll() {
  const start     = (State.currentPage - 1) * State.itemsPerPage;
  const paginated = State.filteredDocs.slice(start, start + State.itemsPerPage);
  const allSelected = paginated.every(d => State.selectedDocs.has(d.id));
  if (allSelected) {
    paginated.forEach(d => State.selectedDocs.delete(d.id));
  } else {
    paginated.forEach(d => State.selectedDocs.add(d.id));
  }
  updateBulkToolbar();
  renderDocuments(false);
}

/** Hapus semua dokumen yang dipilih */
async function bulkDelete() {
  const ids = [...State.selectedDocs];
  if (!ids.length) return;
  const confirmed = window.confirm(
    `Hapus ${ids.length} dokumen yang dipilih? Tindakan ini tidak dapat dibatalkan.`
  );
  if (!confirmed) return;
  try {
    for (const id of ids) await DB.remove(id);
    State.selectedDocs.clear();
    updateBulkToolbar();
    await loadData();
    renderDocuments();
    Toast.success(`${ids.length} dokumen berhasil dihapus.`, 'Bulk Hapus');
  } catch (err) {
    Toast.error('Gagal menghapus: ' + err.message);
  }
}

/** Export dokumen yang dipilih ke JSON */
async function bulkExport() {
  const ids = [...State.selectedDocs];
  if (!ids.length) return;

  const btn = document.getElementById('btnBulkExport');
  const originalText = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Exporting...';

  try {
    const all  = await DB.getAll();
    const docs = all.filter(d => State.selectedDocs.has(d.id));

    const exportObj = {
      version:    '1.0',
      exportedAt: new Date().toISOString(),
      app:        'SiDoku',
      total:      docs.length,
      data:       docs,
    };
    
    const json     = JSON.stringify(exportObj, null, 2);
    const blob     = new Blob([json], { type: 'application/json' });
    const url      = URL.createObjectURL(blob);
    const a        = document.createElement('a');
    a.href         = url;
    a.download     = `arsip-pilihan-${new Date().toISOString().slice(0,10)}.json`;
    
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    Toast.success(`${docs.length} dokumen berhasil diexport.`, 'Bulk Export');
  } catch (err) {
    Toast.error('Gagal mengekspor dokumen: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.innerHTML = originalText;
  }
}

/** Download lampiran dari dokumen yang dipilih */
async function bulkDownloadFiles() {
  const ids = [...State.selectedDocs];
  if (!ids.length) return;

  const btn = document.getElementById('btnBulkDownload');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Downloading...';
  }

  try {
    const all  = await DB.getAll();
    const docs = all.filter(d => State.selectedDocs.has(d.id) && d.file && d.file.data);

    if (docs.length === 0) {
      Toast.info('Tidak ada dokumen dengan lampiran file yang dipilih.', 'Info');
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i class="fa-solid fa-download"></i> Download File';
      }
      return;
    }

    // Download secara berurutan dengan jeda kecil agar tidak diblokir browser sepenuhnya
    // (meskipun browser mungkin tetap meminta izin "download multiple files")
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      const a = document.createElement('a');
      a.href = d.file.data; // Base64 URI
      a.download = d.file.name || `lampiran-${d.id}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      
      // Jeda 300ms antar file
      await new Promise(r => setTimeout(r, 300));
    }

    Toast.success(`${docs.length} file berhasil diunduh.`, 'Bulk Download');
  } catch (err) {
    Toast.error('Gagal mengunduh file: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-download"></i> Download File';
    }
  }
}

/** Batalkan seleksi / keluar mode bulk */
function clearSelection() {
  State.selectedDocs.clear();
  updateBulkToolbar();
  renderDocuments(false);
}


/* ============================================================
   19. BUTTON LOADING STATE
   ============================================================ */
function setLoading(btn, spinner, isLoading) {
  btn.disabled = isLoading;
  spinner.classList.toggle('show', isLoading);
}


/* ============================================================
   20. SEARCH HISTORY MODULE
   ============================================================ */
const SearchHistory = (() => {
  const KEY = 'arsip_search_history_v1';
  const MAX = 8;

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || []; }
    catch { return []; }
  }

  /** Tambah query ke history (hapus duplikat, batasi MAX) */
  function add(query) {
    const q = query.trim();
    if (!q || q.length < 2) return;
    let list = load().filter(item => item.toLowerCase() !== q.toLowerCase());
    list.unshift(q);
    if (list.length > MAX) list = list.slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  }

  /** Hapus satu item dari history */
  function remove(query) {
    const list = load().filter(item => item !== query);
    localStorage.setItem(KEY, JSON.stringify(list));
  }

  /** Hapus semua history */
  function clear() {
    localStorage.removeItem(KEY);
  }

  return { load, add, remove, clear };
})();


/* ============================================================
   21. LIVE SEARCH + RECENT HISTORY
   ============================================================ */
function initSearch() {
  const input    = DOM.headerSearch;
  const dropdown = document.getElementById('searchDropdown');
  const listEl   = document.getElementById('searchHistoryList');
  const emptyEl  = document.getElementById('searchHistoryEmpty');
  const clearBtn = document.getElementById('btnClearHistory');
  const iconEl   = document.getElementById('searchIconMain');

  let dropdownOpen = false;

  /** Render daftar history ke dropdown */
  function renderHistory(filter = '') {
    const all  = SearchHistory.load();
    const list = filter
      ? all.filter(q => q.toLowerCase().includes(filter.toLowerCase()))
      : all;

    listEl.innerHTML = '';
    if (!list.length) {
      emptyEl.classList.remove('hidden');
      return;
    }
    emptyEl.classList.add('hidden');

    list.forEach(query => {
      const item = document.createElement('div');
      item.className = 'search-history-item';
      item.setAttribute('role', 'option');
      item.innerHTML = `
        <i class="fa-solid fa-clock-rotate-left history-icon"></i>
        <span class="history-text">${escHtml(query)}</span>
        <button class="history-delete" title="Hapus" aria-label="Hapus riwayat"
                data-query="${escHtml(query)}">
          <i class="fa-solid fa-xmark"></i>
        </button>
      `;

      // Klik item → search
      item.addEventListener('mousedown', e => {
        if (e.target.closest('.history-delete')) return;
        e.preventDefault();
        input.value = query;
        State.searchQuery = query;
        hideDropdown();
        renderDocuments();
        navigateTo('dokumen');
      });

      // Klik tombol hapus per item
      item.querySelector('.history-delete').addEventListener('mousedown', e => {
        e.preventDefault();
        e.stopPropagation();
        SearchHistory.remove(query);
        renderHistory(input.value);
      });

      listEl.appendChild(item);
    });
  }

  /** Tampilkan dropdown */
  function showDropdown() {
    renderHistory(input.value);
    if (!SearchHistory.load().length) return; // jangan tampil kalau kosong
    dropdown.classList.add('show');
    dropdownOpen = true;
  }

  /** Sembunyikan dropdown */
  function hideDropdown() {
    dropdown.classList.remove('show');
    dropdownOpen = false;
  }

  /** Update ikon search (spinner saat searching) */
  function setSearching(active) {
    if (!iconEl) return;
    iconEl.className = active
      ? 'fa-solid fa-circle-notch fa-spin search-icon'
      : 'fa-solid fa-search search-icon';
  }

  // --- Debounce untuk render ---
  const onInput = debounce(() => {
    const q = input.value.trim();
    State.searchQuery = input.value;
    setSearching(q.length > 0);
    renderDocuments();
    setSearching(false);
    // Refresh filter history berdasarkan yg diketik
    if (dropdownOpen) renderHistory(q);
  }, 280);

  // --- Debounce untuk simpan history (lebih lambat) ---
  const saveToHistory = debounce(() => {
    const q = input.value.trim();
    if (q.length >= 2) SearchHistory.add(q);
  }, 1500);

  // Event: input berubah
  input.addEventListener('input', () => {
    onInput();
    saveToHistory();
    if (input.value.trim().length > 0) {
      renderHistory(input.value.trim());
    }
  });

  // Event: fokus → tampilkan history
  input.addEventListener('focus', () => {
    showDropdown();
  });

  // Event: blur → sembunyikan (delay supaya click item sempat diproses)
  input.addEventListener('blur', () => {
    setTimeout(hideDropdown, 200);
    // Simpan ke history saat blur jika ada query
    const q = input.value.trim();
    if (q.length >= 2) SearchHistory.add(q);
  });

  // Event: Enter → simpan history langsung
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = input.value.trim();
      if (q.length >= 2) SearchHistory.add(q);
      hideDropdown();
      // Navigasi ke halaman dokumen jika bukan di sana
      if (!$('page-dokumen').classList.contains('active')) {
        navigateTo('dokumen');
      }
    }
    if (e.key === 'Escape') {
      hideDropdown();
      input.blur();
    }
  });

  // Tombol clear input
  DOM.clearSearch.addEventListener('click', () => {
    input.value = '';
    State.searchQuery = '';
    setSearching(false);
    renderDocuments();
    hideDropdown();
    input.focus();
  });

  // Tombol hapus semua history
  if (clearBtn) {
    clearBtn.addEventListener('mousedown', e => {
      e.preventDefault();
      SearchHistory.clear();
      renderHistory();
    });
  }

  // Klik di luar dropdown → tutup
  document.addEventListener('click', e => {
    if (!e.target.closest('#headerSearchWrap')) {
      hideDropdown();
    }
  });
}



/* ============================================================
   21. REFRESH ALL DATA
   ============================================================ */
async function refreshAll() {
  State.allDocs = await DB.getAll();
  updateStats();
  // Jika halaman dokumen aktif, render ulang
  if ($('page-dokumen').classList.contains('active')) {
    renderDocuments();
  }
}


/* ============================================================
   22. KEYBOARD SHORTCUTS
   ============================================================ */
function initKeyboardShortcuts() {
  document.addEventListener('keydown', e => {
    // Ctrl+K → fokus search
    if (e.ctrlKey && e.key === 'k') {
      e.preventDefault();
      if (DOM.headerSearch.offsetParent !== null) {
        DOM.headerSearch.focus();
        DOM.headerSearch.select();
      }
    }

    // Ctrl+B → toggle sidebar
    if (e.ctrlKey && e.key === 'b') {
      e.preventDefault();
      toggleSidebar();
    }

    // Alt+D → toggle dark mode
    if (e.altKey && e.key === 'd') {
      e.preventDefault();
      DOM.btnDarkMode.click();
    }

    // Ctrl+N → tambah dokumen (jika di halaman dokumen)
    if (e.ctrlKey && e.key === 'n') {
      e.preventDefault();
      if ($('page-dokumen').classList.contains('active')) openAddModal();
    }

    // Escape → tutup modal terbuka
    if (e.key === 'Escape') {
      [DOM.modalForm, DOM.modalDetail, DOM.modalDelete].forEach(m => {
        if (m.classList.contains('show')) closeModal(m);
      });
    }
  });
}


/* ============================================================
   23. EVENT LISTENERS INITIALIZATION
   ============================================================ */
function initEventListeners() {

  // --- Navigation ---
  DOM.navItems.forEach(item => {
    item.addEventListener('click', () => navigateTo(item.dataset.page));
    item.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigateTo(item.dataset.page);
      }
    });
  });

  DOM.btnLihatSemua && DOM.btnLihatSemua.addEventListener('click', () => {
    navigateTo('dokumen');
  });

  // --- Add document button ---
  DOM.btnAddDoc.addEventListener('click', openAddModal);

  // --- Save document ---
  DOM.btnSaveDoc.addEventListener('click', saveDocument);

  // --- Form submit on Enter (tapi bukan textarea) ---
  DOM.docForm.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') {
      e.preventDefault();
      saveDocument();
    }
  });

  // --- Close modal form ---
  DOM.closeModalForm.addEventListener('click',  () => closeModal(DOM.modalForm));
  DOM.cancelModalForm.addEventListener('click', () => closeModal(DOM.modalForm));

  // --- Close modal detail ---
  DOM.closeModalDetail.addEventListener('click',    () => closeModal(DOM.modalDetail));
  DOM.closeModalDetailBtn.addEventListener('click', () => closeModal(DOM.modalDetail));

  // --- Delete ---
  DOM.cancelDelete.addEventListener('click',  () => closeModal(DOM.modalDelete));
  DOM.confirmDelete.addEventListener('click', deleteDocument);

  // --- Sort ---
  DOM.sortSelect.addEventListener('change', () => {
    State.sortBy = DOM.sortSelect.value;
    renderDocuments();
  });

  // --- View toggle ---
  DOM.btnGridView.addEventListener('click', () => {
    State.viewMode = 'grid';
    DOM.btnGridView.classList.add('active');
    DOM.btnTableView.classList.remove('active');
    renderDocuments();
  });

  DOM.btnTableView.addEventListener('click', () => {
    State.viewMode = 'table';
    DOM.btnTableView.classList.add('active');
    DOM.btnGridView.classList.remove('active');
    renderDocuments();
  });

  // --- Export ---
  DOM.btnExport.addEventListener('click', exportData);

  // --- Import ---
  DOM.btnImport.addEventListener('click', triggerImport);
  DOM.importInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (file) handleImportFile(file);
  });

  DOM.btnCancelImport.addEventListener('click', () => {
    State.importData = null;
    DOM.importPreviewCard.classList.add('hidden');
  });

  DOM.btnConfirmImport.addEventListener('click', confirmImport);

  // --- Drag & drop file upload ---
  initDragDrop();

  // --- Bulk Actions ---
  const btnSelectAll      = document.getElementById('btnSelectAll');
  const btnBulkDownload   = document.getElementById('btnBulkDownload');
  const btnBulkExport     = document.getElementById('btnBulkExport');
  const btnBulkDelete     = document.getElementById('btnBulkDelete');
  const btnClearSelection = document.getElementById('btnClearSelection');
  const checkAllTable     = document.getElementById('checkAllTable');

  if (btnSelectAll)      btnSelectAll.addEventListener('click', selectAll);
  if (btnBulkDownload)   btnBulkDownload.addEventListener('click', bulkDownloadFiles);
  if (btnBulkExport)     btnBulkExport.addEventListener('click', bulkExport);
  if (btnBulkDelete)     btnBulkDelete.addEventListener('click', bulkDelete);
  if (btnClearSelection) btnClearSelection.addEventListener('click', clearSelection);

  // Table header checkbox "Check All"
  if (checkAllTable) {
    checkAllTable.addEventListener('change', e => {
      const isChecked = e.target.checked;
      const start     = (State.currentPage - 1) * State.itemsPerPage;
      const paginated = State.filteredDocs.slice(start, start + State.itemsPerPage);

      if (isChecked) {
        paginated.forEach(d => State.selectedDocs.add(d.id));
      } else {
        paginated.forEach(d => State.selectedDocs.delete(d.id));
      }
      updateBulkToolbar();
      renderDocuments(false);
    });
  }

  // --- Storage refresh button ---
  const btnRefreshStorage = document.getElementById('btnRefreshStorage');
  if (btnRefreshStorage) {
    btnRefreshStorage.addEventListener('click', updateStorageInfo);
  }
}



/* ============================================================
   23. STORAGE MONITOR
   ============================================================ */


/**
 * Ambil dan tampilkan info kapasitas penyimpanan IndexedDB browser.
 * Menggunakan Storage API (navigator.storage.estimate).
 */
async function updateStorageInfo() {
  const el = document.getElementById('storageInfo');
  if (!el) return;

  // Cek apakah Storage API tersedia
  if (!navigator.storage || !navigator.storage.estimate) {
    el.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;padding:12px;color:var(--text-3);font-size:13px;">
        <i class="fa-solid fa-triangle-exclamation" style="color:var(--warning);"></i>
        Storage API tidak tersedia di browser ini.
      </div>`;
    return;
  }

  // Animasi rotate pada ikon refresh
  const btnRefresh = document.getElementById('btnRefreshStorage');
  if (btnRefresh) {
    btnRefresh.disabled = true;
    btnRefresh.querySelector('i').style.animation = 'spin .8s linear infinite';
  }

  try {
    const { quota, usage } = await navigator.storage.estimate();

    const pct       = quota > 0 ? (usage / quota) * 100 : 0;
    const pctStr    = pct.toFixed(1);
    const usageMB   = (usage  / 1048576).toFixed(2);
    const quotaMB   = (quota  / 1048576).toFixed(2);
    const quotaGB   = (quota  / 1073741824).toFixed(2);
    const freeMB    = ((quota - usage) / 1048576).toFixed(2);

    // Tentukan warna bar berdasarkan persentase pemakaian
    const barClass  = pct >= 80 ? 'danger' : pct >= 60 ? 'warn' : '';
    const pctColor  = pct >= 80 ? 'var(--danger)' : pct >= 60 ? 'var(--warning)' : 'var(--success)';

    el.innerHTML = `
      <!-- 3 stat boxes -->
      <div class="storage-stats">
        <div class="storage-stat-item">
          <div class="storage-stat-value" style="color:var(--primary);">${usageMB} <span style="font-size:13px;font-weight:600;">MB</span></div>
          <div class="storage-stat-label">Terpakai</div>
        </div>
        <div class="storage-stat-item">
          <div class="storage-stat-value" style="color:var(--success);">${freeMB} <span style="font-size:13px;font-weight:600;">MB</span></div>
          <div class="storage-stat-label">Tersedia</div>
        </div>
        <div class="storage-stat-item">
          <div class="storage-stat-value" style="color:${pctColor};">${pctStr}<span style="font-size:13px;font-weight:600;">%</span></div>
          <div class="storage-stat-label">Penggunaan</div>
        </div>
      </div>

      <!-- Progress bar -->
      <div class="storage-bar-wrap" title="${pctStr}% terpakai">
        <div class="storage-bar ${barClass}" style="width:${Math.min(pct, 100).toFixed(1)}%"></div>
      </div>

      <!-- Meta info -->
      <div class="storage-meta">
        <span><i class="fa-solid fa-hard-drive" style="color:var(--primary);margin-right:4px;"></i>
          Total kuota: <strong>${quotaGB} GB</strong>
        </span>
        <span style="color:${pctColor};font-weight:600;">
          ${pct >= 80 ? '<i class="fa-solid fa-triangle-exclamation"></i> Hampir penuh!' :
            pct >= 60 ? '<i class="fa-solid fa-circle-info"></i> Mulai banyak terpakai' :
                        '<i class="fa-solid fa-circle-check"></i> Masih lega'}
        </span>
      </div>
    `;

  } catch (err) {
    el.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;padding:12px;color:var(--danger);font-size:13px;">
        <i class="fa-solid fa-circle-xmark"></i>
        Gagal membaca info penyimpanan: ${escHtml(err.message)}
      </div>`;
  } finally {
    if (btnRefresh) {
      btnRefresh.disabled = false;
      btnRefresh.querySelector('i').style.animation = '';
    }
  }
}


/* ============================================================
   24. LOGIN / LOGOUT HANDLERS
   ============================================================ */

/**
 * Tampilkan/sembunyikan login overlay dengan animasi
 */
function showLoginScreen() {
  const overlay = document.getElementById('loginOverlay');
  const card    = document.getElementById('loginCard');
  if (!overlay) return;
  // Reset form
  const form = document.getElementById('loginForm');
  if (form) form.reset();
  hideLoginError();
  card.classList.remove('leaving');
  overlay.classList.remove('hidden');
  // Fokus ke field username
  setTimeout(() => {
    const u = document.getElementById('loginUsername');
    if (u) u.focus();
  }, 100);
}

function hideLoginScreen() {
  const overlay = document.getElementById('loginOverlay');
  const card    = document.getElementById('loginCard');
  if (!overlay) return;
  card.classList.add('leaving');
  setTimeout(() => overlay.classList.add('hidden'), 350);
}

function showLoginError(msg) {
  const el  = document.getElementById('loginError');
  const msg2 = document.getElementById('loginErrorMsg');
  if (!el) return;
  // Reset animasi shakeX dengan re-attach class
  el.classList.remove('hidden');
  el.style.animation = 'none';
  el.offsetHeight; // reflow
  el.style.animation = '';
  if (msg2) msg2.textContent = msg || 'Username atau password salah.';
}

function hideLoginError() {
  const el = document.getElementById('loginError');
  if (el) el.classList.add('hidden');
}

/**
 * Handle submit form login
 */
async function handleLogin(e) {
  e.preventDefault();
  const btn      = document.getElementById('btnLoginSubmit');
  const username = document.getElementById('loginUsername').value;
  const password = document.getElementById('loginPassword').value;

  // Validasi kosong
  if (!username.trim()) {
    showLoginError('Username tidak boleh kosong.');
    document.getElementById('loginUsername').focus();
    return;
  }
  if (!password) {
    showLoginError('Password tidak boleh kosong.');
    document.getElementById('loginPassword').focus();
    return;
  }

  // Loading state
  btn.disabled = true;
  btn.classList.add('loading');
  hideLoginError();

  // Simulasi delay autentikasi (UX)
  await new Promise(r => setTimeout(r, 600));

  const session = Auth.login(username, password);

  btn.disabled = false;
  btn.classList.remove('loading');

  if (!session) {
    showLoginError('Username atau password yang Anda masukkan salah.');
    document.getElementById('loginPassword').value = '';
    document.getElementById('loginPassword').focus();
    return;
  }

  // Login berhasil
  updateHeaderUser(session);
  hideLoginScreen();

  // Init app jika belum
  if (!window._appInitialized) {
    await initApp();
    window._appInitialized = true;
  }

  Toast.success(`Selamat datang, ${session.name}!`, 'Login Berhasil');
}

/**
 * Handle logout
 */
function handleLogout() {
  Auth.logout();
  showLoginScreen();
  Toast.info('Anda telah keluar dari aplikasi.', 'Logout');
}

/**
 * Update tampilan user di header
 */
function updateHeaderUser(session) {
  if (!session) return;
  const nameEl   = document.getElementById('headerUserName');
  const roleEl   = document.getElementById('headerUserRole');
  const avatarEl = document.getElementById('headerUserAvatar');
  if (nameEl)   nameEl.textContent   = session.name;
  if (roleEl)   roleEl.textContent   = session.role;
  if (avatarEl) avatarEl.textContent = session.name.charAt(0).toUpperCase();
}


/* ============================================================
   24b. CREDENTIALS CHANGE MODAL
   ============================================================ */

/** Buka modal ganti kredensial */
function openCredentialsModal() {
  const session = Auth.getSession();
  if (!session) return;

  // Isi info akun aktif
  const nameEl     = document.getElementById('credNameInfo');
  const userEl     = document.getElementById('credUsernameInfo');
  const avatarEl   = document.getElementById('credAvatarInfo');
  if (nameEl)   nameEl.textContent   = session.name;
  if (userEl)   userEl.textContent   = '@' + session.username;
  if (avatarEl) avatarEl.textContent = session.name.charAt(0).toUpperCase();

  // Pre-fill nama dan username saat ini
  const nameInput     = document.getElementById('credNewName');
  const usernameInput = document.getElementById('credNewUsername');
  if (nameInput)     nameInput.value     = session.name;
  if (usernameInput) usernameInput.value = session.username;

  // Reset field & error
  const pwCurrent = document.getElementById('credCurrentPassword');
  const pwNew     = document.getElementById('credNewPassword');
  const pwConfirm = document.getElementById('credConfirmPassword');
  if (pwCurrent) pwCurrent.value = '';
  if (pwNew)     pwNew.value     = '';
  if (pwConfirm) pwConfirm.value = '';

  const errEl = document.getElementById('credError');
  if (errEl) errEl.classList.add('hidden');

  // Tampilkan modal
  const modal = document.getElementById('modalCredentials');
  if (modal) {
    modal.classList.add('show');
    // Fokus ke field password saat ini
    setTimeout(() => { if (pwCurrent) pwCurrent.focus(); }, 100);
  }
}

/** Simpan perubahan kredensial */
async function saveCredentials() {
  const btn         = document.getElementById('btnSaveCredentials');
  const spin        = document.getElementById('spinCredentials');
  const newName     = (document.getElementById('credNewName')?.value     || '').trim();
  const newUsername = (document.getElementById('credNewUsername')?.value || '').trim();
  const currentPw   = document.getElementById('credCurrentPassword')?.value || '';
  const newPw       = document.getElementById('credNewPassword')?.value     || '';
  const confirmPw   = document.getElementById('credConfirmPassword')?.value || '';
  const errEl       = document.getElementById('credError');
  const errMsg      = document.getElementById('credErrorMsg');

  const showErr = (msg) => {
    errEl.classList.remove('hidden');
    errEl.style.animation = 'none';
    errEl.offsetHeight;
    errEl.style.animation = '';
    errMsg.textContent = msg;
  };

  errEl.classList.add('hidden');

  // Validasi
  if (!newName)     { showErr('Nama tampil tidak boleh kosong.');              return; }
  if (!newUsername) { showErr('Username tidak boleh kosong.');                 return; }
  if (!currentPw)   { showErr('Password saat ini wajib diisi untuk verifikasi.'); return; }

  // Jika password baru diisi, harus sama dengan konfirmasi
  if (newPw && newPw !== confirmPw) {
    showErr('Password baru dan konfirmasi tidak cocok.');
    return;
  }

  // Loading
  if (btn)  btn.disabled = true;
  if (spin) spin.style.display = 'inline-block';

  await new Promise(r => setTimeout(r, 400));

  // Jika password baru kosong, pertahankan password lama
  const finalPassword = newPw || currentPw;
  const result = Auth.changeCredentials(currentPw, newName, newUsername, finalPassword);

  if (btn)  btn.disabled = false;
  if (spin) spin.style.display = '';

  if (result !== true) {
    showErr(result);
    return;
  }

  // Berhasil — update header & tutup modal
  const newSession = Auth.getSession();
  updateHeaderUser(newSession);
  closeModal(document.getElementById('modalCredentials'));
  Toast.success('Data akun berhasil diperbarui.', 'Berhasil');
}

/** Inisialisasi event listener modal kredensial (dipanggil dari initApp) */
function initCredentialsModal() {
  const btnSettings = document.getElementById('btnSettings');
  if (btnSettings) btnSettings.addEventListener('click', openCredentialsModal);

  const closeBtn = document.getElementById('closeModalCredentials');
  if (closeBtn) closeBtn.addEventListener('click', () => closeModal(document.getElementById('modalCredentials')));

  const cancelBtn = document.getElementById('cancelCredentials');
  if (cancelBtn) cancelBtn.addEventListener('click', () => closeModal(document.getElementById('modalCredentials')));

  const saveBtn = document.getElementById('btnSaveCredentials');
  if (saveBtn) saveBtn.addEventListener('click', saveCredentials);
}

/* ============================================================
   25. APP INITIALIZATION
   ============================================================ */

/**
 * Inisialisasi utama aplikasi (setelah login)
 */
async function initApp() {
  try {
    await DB.open();
    initSidebar();
    initDarkMode();
    initSearch();
    initKeyboardShortcuts();
    initEventListeners();
    initCredentialsModal();
    await loadData();
    updateStats();
    navigateTo('dashboard');
    updateStorageInfo();
    console.log('%cSiDoku ✓ Started', 'color:#2563eb;font-size:14px;font-weight:bold;');

  } catch (err) {
    console.error('App init error:', err);
    Toast.error('Gagal memulai aplikasi: ' + err.message, 'Error Inisialisasi', 8000);
  }
}

/**
 * Entry point — cek sesi login dulu
 */
async function init() {
  // Inisialisasi dark mode segera (agar login screen juga dark-mode aware)
  const savedTheme = localStorage.getItem('theme') || 'light';
  document.documentElement.setAttribute('data-theme', savedTheme);
  const iconDarkEl = document.getElementById('iconDark');
  if (iconDarkEl) iconDarkEl.className = savedTheme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';

  // Pasang event listeners login (sebelum cek sesi)
  const loginForm = document.getElementById('loginForm');
  if (loginForm) loginForm.addEventListener('submit', handleLogin);

  const btnTogglePw = document.getElementById('btnTogglePw');
  if (btnTogglePw) {
    btnTogglePw.addEventListener('click', () => {
      const inp  = document.getElementById('loginPassword');
      const icon = document.getElementById('iconTogglePw');
      const show = inp.type === 'password';
      inp.type   = show ? 'text' : 'password';
      icon.className = show ? 'fa-solid fa-eye-slash' : 'fa-solid fa-eye';
    });
  }

  const btnLogoutEl = document.getElementById('btnLogout');
  if (btnLogoutEl) btnLogoutEl.addEventListener('click', handleLogout);

  if (Auth.isLoggedIn()) {
    // Sesi masih aktif → langsung ke app
    const session = Auth.getSession();
    updateHeaderUser(session);
    document.getElementById('loginOverlay').classList.add('hidden');
    await initApp();
    window._appInitialized = true;
  } else {
    // Belum login → tampilkan halaman login
    showLoginScreen();
  }
}

/* Expose fungsi ke global untuk onclick di template HTML */
window.openAddModal = openAddModal;

/* Jalankan aplikasi saat DOM siap */
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
