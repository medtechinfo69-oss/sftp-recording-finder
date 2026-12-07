(() => {
  'use strict';

  // --- i18n ---
  const I18N = {
    fr: {
      appSubtitle: "Recherche et téléchargement d'enregistrements",
      loginTitle: 'Connexion',
      loginDesc: 'Accédez à vos enregistrements SFTP en toute sécurité.',
      username: "Nom d'utilisateur",
      password: 'Mot de passe',
      login: 'Se connecter',
      loggingIn: 'Connexion…',
      logout: 'Déconnexion',
      searchTitle: 'Rechercher des enregistrements',
      searchDesc: "Recherche par numéro de téléphone (correspondance partielle). Les fichiers ne sont jamais téléchargés pour la recherche.",
      phone: 'Numéro de téléphone',
      phonePlaceholder: 'Ex : 618347195, 06 18 34 71 95, +33618347195',
      dateFrom: 'Date de début',
      dateTo: 'Date de fin',
      limit: 'Résultats par page',
      search: 'Rechercher',
      searching: 'Recherche…',
      reset: 'Réinitialiser',
      results: 'Résultats',
      select: 'Sélection',
      date: 'Date',
      time: 'Heure',
      phoneCol: 'Numéro',
      callId: 'ID appel',
      field1: 'Code agent',
      size: 'Taille',
      filename: 'Nom de fichier',
      preview: 'Aperçu',
      action: 'Action',
      selectAll: 'Tout sélectionner',
      deselectAll: 'Tout désélectionner',
      downloadSelected: 'Télécharger la sélection',
      preparingZip: 'Préparation du ZIP…',
      selected: '{n} sélectionné(s)',
      emptyInitial: 'Aucun résultat. Lancez une recherche par numéro de téléphone.',
      emptyNone: 'Aucun enregistrement ne correspond à votre recherche.',
      prev: 'Précédent',
      next: 'Suivant',
      showing: 'Affichage de {from}–{to} sur {total} résultat(s)',
      noResults: '0 résultat',
      footer: 'Les identifiants SFTP restent côté serveur. Les téléchargements sont journalisés.',
      dateMode: 'Filtre date',
      dateRange: 'Plage (du / au)',
      singleDate: 'Date unique',
      dateSingle: 'Date',
      importTitle: 'Importer un fichier XLSX',
      importDesc: 'Deux colonnes : Phone Number et Agent Code. L\'application cherche les enregistrements correspondant aux deux.',
      xlsxFile: 'Fichier .xlsx',
      importBtn: 'Importer le fichier',
      importing: 'Import en cours…',
      importNoFile: 'Veuillez sélectionner un fichier .xlsx.',
      importError: "Échec de l'import XLSX.",
      importResult: '{total} enregistrement(s) trouvé(s) pour {matched}/{imported} ligne(s) importée(s).',
      importLoaded: 'Fichier chargé : {totalRows} lignes totales, {importedRows} lignes valides, {duplicateRows} doublons, {invalidRows} lignes invalides. Cliquez sur Rechercher.',
      importSearchResult: 'Résultat : {foundRows} numéros trouvés, {notFoundRows} non trouvés, {duplicateRows} doublons sur {uniqueRows} numéros uniques.',
      importReady: 'Fichier importé. Cliquez sur Rechercher pour lancer la recherche.',
      download: 'Télécharger',
      loginError: 'Identifiants invalides.',
      loginRequired: "Nom d'utilisateur et mot de passe requis.",
      serverError: 'Une erreur est survenue. Veuillez réessayer.',
      loadError: 'Impossible de charger les enregistrements.',
      downloadError: 'Échec du téléchargement.',
      zipError: 'Échec de la création du ZIP.',
      sessionExpired: 'Session expirée. Veuillez vous reconnecter.',
      previewError: 'Aperçu indisponible',
      loading: 'Chargement des enregistrements…',
      loadMore: 'Afficher plus',
      selectingAll: 'Sélection en cours…',
    },
    en: {
      appSubtitle: 'Search and download call recordings',
      loginTitle: 'Sign in',
      loginDesc: 'Securely access your SFTP recordings.',
      username: 'Username',
      password: 'Password',
      login: 'Sign in',
      loggingIn: 'Signing in…',
      logout: 'Sign out',
      searchTitle: 'Search recordings',
      searchDesc: 'Search by phone number (partial match). Files are never downloaded just to search.',
      phone: 'Phone number',
      phonePlaceholder: 'E.g. 618347195, 06 18 34 71 95, +33618347195',
      dateFrom: 'From date',
      dateTo: 'To date',
      limit: 'Results per page',
      search: 'Search',
      searching: 'Searching…',
      reset: 'Reset',
      results: 'Results',
      select: 'Select',
      date: 'Date',
      time: 'Time',
      phoneCol: 'Phone number',
      callId: 'Call ID',
      field1: 'Agent code',
      size: 'Size',
      filename: 'Filename',
      preview: 'Preview',
      action: 'Action',
      selectAll: 'Select all',
      deselectAll: 'Deselect all',
      downloadSelected: 'Download selected',
      preparingZip: 'Preparing ZIP…',
      selected: '{n} selected',
      emptyInitial: 'No results yet. Search by phone number to get started.',
      emptyNone: 'No recordings match your search.',
      prev: 'Previous',
      next: 'Next',
      showing: 'Showing {from}–{to} of {total} result(s)',
      noResults: '0 results',
      footer: 'SFTP credentials stay on the server. Downloads are logged.',
      dateMode: 'Date filter',
      dateRange: 'Range (from / to)',
      singleDate: 'Single date',
      dateSingle: 'Date',
      importTitle: 'Import XLSX file',
      importDesc: 'Two columns: Phone Number and Agent Code. The app finds recordings matching both.',
      xlsxFile: '.xlsx file',
      importBtn: 'Import file',
      importing: 'Importing…',
      importNoFile: 'Please select an .xlsx file.',
      importError: 'XLSX import failed.',
      importResult: '{total} recording(s) found for {matched}/{imported} imported row(s).',
      importLoaded: 'File loaded: {totalRows} total rows, {importedRows} valid rows, {duplicateRows} duplicates, {invalidRows} invalid rows. Click Search.',
      importSearchResult: 'Result: {foundRows} phones found, {notFoundRows} not found, {duplicateRows} duplicates across {uniqueRows} unique phones.',
      importReady: 'File imported. Click Search to start.',
      download: 'Download',
      loginError: 'Invalid credentials.',
      loginRequired: 'Username and password are required.',
      serverError: 'Something went wrong. Please try again.',
      loadError: 'Failed to load recordings.',
      downloadError: 'Download failed.',
      zipError: 'Failed to create ZIP.',
      sessionExpired: 'Session expired. Please sign in again.',
      previewError: 'Preview unavailable',
      loading: 'Loading recordings…',
      loadMore: 'Load more',
      selectingAll: 'Selecting…',
    },
  };

  // --- State ---
  const state = {
    lang: localStorage.getItem('srf-lang') || 'fr',
    user: null,
    mode: 'search', // 'search' | 'import'
    items: [],
    allItems: [], // full unfiltered items for import/client-side filtering
    total: 0,
    offset: 0,
    sort: 'timestamp',
    order: 'desc',
    selected: new Set(),
    loading: false,
    hasSearched: false,
    searchParams: { phone: '', dateFrom: '', dateTo: '' },
    dateMode: 'range', // 'range' | 'single'
    singleDate: '',
    importMeta: null,
    hasMore: false,
    loadingMore: false,
  };
  const PAGE_SIZE = 200;

  // --- DOM ---
  const $ = (id) => document.getElementById(id);
  const els = {
    langFr: $('langFr'), langEn: $('langEn'),
    userBadge: $('userBadge'), userBadgeName: $('userBadgeName'), logoutBtn: $('logoutBtn'),
    loginView: $('loginView'), appView: $('appView'),
    loginForm: $('loginForm'), loginError: $('loginError'),
    username: $('username'), password: $('password'), loginBtn: $('loginBtn'),
    searchForm: $('searchForm'), phoneInput: $('phoneInput'),
    dateMode: $('dateMode'), singleDate: $('singleDate'),
    dateFrom: $('dateFrom'), dateTo: $('dateTo'),
    dateFromField: $('dateFromField'), dateToField: $('dateToField'), singleDateField: $('singleDateField'),
    searchBtn: $('searchBtn'), resetBtn: $('resetBtn'),
    xlsxFile: $('xlsxFile'), importBtn: $('importBtn'), importMeta: $('importMeta'),
    resultsBody: $('resultsBody'), resultsMeta: $('resultsMeta'),
    selectionCounter: $('selectionCounter'), selectAllCheckbox: $('selectAllCheckbox'), selectAllBtn: $('selectAllBtn'),
    deselectAllBtn: $('deselectAllBtn'), downloadSelectedBtn: $('downloadSelectedBtn'), exportMissingBtn: $('exportMissingBtn'),
    statusBar: $('statusBar'), statusText: $('statusText'), statusProgress: $('statusProgress'), errorBar: $('errorBar'),
    emptyState: $('emptyState'), emptyStateText: $('emptyStateText'),
    loadMoreBtn: $('loadMoreBtn'),
  };

  function t(key, vars = {}) {
    let str = (I18N[state.lang] && I18N[state.lang][key]) || I18N.fr[key] || key;
    for (const [k, v] of Object.entries(vars)) str = str.replace(`{${k}}`, String(v));
    return str;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    if (bytes == null || isNaN(bytes)) return '—';
    const n = Number(bytes);
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
    return (n / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  }

  function applyI18n() {
    document.documentElement.lang = state.lang;
    els.langFr.classList.toggle('active', state.lang === 'fr');
    els.langEn.classList.toggle('active', state.lang === 'en');
    $('appSubtitle').textContent = t('appSubtitle');
    $('loginTitle').textContent = t('loginTitle');
    $('loginDesc').textContent = t('loginDesc');
    $('labelUsername').textContent = t('username');
    $('labelPassword').textContent = t('password');
    els.loginBtn.textContent = t('login');
    els.logoutBtn.textContent = t('logout');
    $('searchTitle').textContent = t('searchTitle');
    $('searchDesc').textContent = t('searchDesc');
    $('labelPhone').textContent = t('phone');
    els.phoneInput.placeholder = t('phonePlaceholder');
    $('labelDateMode').textContent = t('dateMode');
    els.dateMode.options[0].textContent = t('dateRange');
    els.dateMode.options[1].textContent = t('singleDate');
    $('labelDateFrom').textContent = t('dateFrom');
    $('labelDateTo').textContent = t('dateTo');
    $('labelSingleDate').textContent = t('dateSingle');
    $('importTitle').textContent = t('importTitle');
    $('importDesc').textContent = t('importDesc');
    $('labelXlsxFile').textContent = t('xlsxFile');
    els.importBtn.textContent = state.loading ? t('importing') : t('importBtn');
    els.searchBtn.textContent = state.loading ? t('searching') : t('search');
    els.resetBtn.textContent = t('reset');
    $('resultsTitle').textContent = t('results');
    if (els.selectAllCheckbox) els.selectAllCheckbox.setAttribute('aria-label', t('selectAll'));
    $('thDate').childNodes[0].textContent = t('date') + ' ';
    $('thTime').textContent = t('time');
    $('thPhone').childNodes[0].textContent = t('phoneCol') + ' ';
    $('thCallId').childNodes[0].textContent = t('callId') + ' ';
    $('thField1').childNodes[0].textContent = t('field1') + ' ';
    $('thSize').childNodes[0].textContent = t('size') + ' ';
    $('thFilename').childNodes[0].textContent = t('filename') + ' ';
    $('thPreview').textContent = t('preview');
    $('thAction').textContent = t('action');
    els.selectAllBtn.textContent = t('selectAll');
    els.deselectAllBtn.textContent = t('deselectAll');
    updateSelectionUI();
    $('footerText').textContent = t('footer');
    renderResults();
  }

  function setLang(lang) {
    state.lang = lang === 'en' ? 'en' : 'fr';
    localStorage.setItem('srf-lang', state.lang);
    applyI18n();
  }

  function showError(msg) {
    els.errorBar.textContent = msg;
    els.errorBar.classList.remove('hidden');
  }
  function clearError() {
    els.errorBar.textContent = '';
    els.errorBar.classList.add('hidden');
  }
  function showStatus(msg, percent = null) {
    if (els.statusText) els.statusText.textContent = msg;
    if (els.statusProgress) els.statusProgress.style.width = `${percent == null ? 100 : Math.max(0, Math.min(100, percent))}%`;
    els.statusBar.classList.remove('hidden');
  }
  function clearStatus() {
    if (els.statusText) els.statusText.textContent = '';
    if (els.statusProgress) els.statusProgress.style.width = '0%';
    els.statusBar.classList.add('hidden');
  }

  // --- API ---
  async function api(path, options = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json', ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
      ...options,
    });
    // A 401 from the login endpoint means wrong credentials, not an expired session.
    if (res.status === 401 && path !== '/api/login') {
      state.user = null;
      showAuth(false);
      throw new Error(t('sessionExpired'));
    }
    return res;
  }

  async function apiJson(path, options = {}) {
    const res = await api(path, options);
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : null;
    if (!res.ok) {
      const err = new Error((data && data.error) || t('serverError'));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  // --- Auth ---
  function showAuth(authenticated) {
    els.loginView.classList.toggle('hidden', authenticated);
    els.appView.classList.toggle('hidden', !authenticated);
    els.userBadge.classList.toggle('hidden', !authenticated);
    if (authenticated && state.user) {
      els.userBadgeName.textContent = state.user.username;
    }
  }

  async function checkAuth() {
    try {
      const data = await fetch('/api/me', { credentials: 'same-origin' }).then(r => r.json());
      if (data && data.authenticated) {
        state.user = data.user;
        showAuth(true);
        return true;
      }
    } catch (_) {}
    state.user = null;
    showAuth(false);
    return false;
  }

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginError.classList.add('hidden');
    const username = els.username.value.trim();
    const password = els.password.value;
    if (!username || !password) {
      els.loginError.textContent = t('loginRequired');
      els.loginError.classList.remove('hidden');
      return;
    }
    els.loginBtn.disabled = true;
    els.loginBtn.textContent = t('loggingIn');
    try {
      const data = await apiJson('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      state.user = data.user;
      els.password.value = '';
      showAuth(true);
    } catch (err) {
      els.loginError.textContent = err.status === 401 ? t('loginError') : (err.message || t('serverError'));
      els.loginError.classList.remove('hidden');
    } finally {
      els.loginBtn.disabled = false;
      els.loginBtn.textContent = t('login');
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST' }); } catch (_) {}
    state.user = null;
    state.items = [];
    state.total = 0;
    state.selected.clear();
    state.hasSearched = false;
    clearError();
    clearStatus();
    showAuth(false);
    renderResults();
  });

  // --- Date filter & client-side view ---
  function syncDateModeUI() {
    const single = state.dateMode === 'single';
    els.singleDateField.classList.toggle('hidden', !single);
    els.dateFromField.classList.toggle('hidden', single);
    els.dateToField.classList.toggle('hidden', single);
  }

  function getActiveDateFilter() {
    if (state.dateMode === 'single') {
      const d = els.singleDate.value;
      return { from: d || '', to: d || '' };
    }
    return { from: els.dateFrom.value || '', to: els.dateTo.value || '' };
  }

  function applyClientView() {
    const { from, to } = getActiveDateFilter();
    const fromRaw = from ? from.replace(/-/g, '') : '';
    const toRaw = to ? to.replace(/-/g, '') : '';
    let filtered = state.allItems;
    if (fromRaw) filtered = filtered.filter((r) => r.dateRaw >= fromRaw);
    if (toRaw) filtered = filtered.filter((r) => r.dateRaw <= toRaw);
    const sorted = sortItems(filtered, state.sort, state.order);
    state.total = sorted.length;
    state.offset = 0;
    state.items = sorted;
    renderResults();
  }

  function sortItems(items, sortBy, order) {
    const dir = order === 'asc' ? 1 : -1;
    const copy = [...items];
    copy.sort((a, b) => {
      let av, bv;
      switch (sortBy) {
        case 'date':
        case 'timestamp': av = a.timestamp; bv = b.timestamp; break;
        case 'phone': av = a.phone || ''; bv = b.phone || ''; break;
        case 'callId': av = a.callId || ''; bv = b.callId || ''; break;
        case 'field1': av = a.field1 || ''; bv = b.field1 || ''; break;
        case 'size': av = a.size ?? -1; bv = b.size ?? -1; break;
        case 'filename': av = a.filename || ''; bv = b.filename || ''; break;
        default: av = a.timestamp; bv = b.timestamp;
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0;
    });
    return copy;
  }

  // --- Search ---
  async function loadRecordings() {
    clearError();
    state.loading = true;
    if (state.mode !== 'import') {
      state.mode = 'search';
      state.importMeta = null;
    }
    els.importMeta.classList.add('hidden');
    els.searchBtn.disabled = true;
    els.searchBtn.textContent = t('searching');
    showStatus(t('loading'));
    renderResults();
    try {
      let data;
      if (state.mode === 'import') {
        data = await apiJson('/api/recordings/import-xlsx/search', { method: 'POST', body: '{}' });
        state.importMeta = {
          total: data.total || 0,
          importedRows: data.importedRows || 0,
          totalRows: data.totalRows || 0,
          duplicateRows: data.duplicateRows || 0,
          uniqueRows: data.uniqueRows || 0,
          foundRows: data.foundRows || 0,
          notFoundRows: data.notFoundRows || 0,
          invalidRows: data.invalidRows || 0,
        };
        els.importMeta.textContent = t('importSearchResult', state.importMeta);
        els.importMeta.classList.remove('hidden');
        els.exportMissingBtn.classList.remove('hidden');
      } else {
        data = await apiJson('/api/recordings?' + searchQuery({ offset: 0, limit: PAGE_SIZE }).toString());
      }
      state.hasSearched = true;
      state.offset = 0;
      if (state.mode === 'import') {
        state.allItems = Array.isArray(data.items) ? data.items : [];
        applyClientView();
      } else {
        state.allItems = [];
        state.items = Array.isArray(data.items) ? data.items : [];
        state.total = data.total || 0;
        state.hasMore = !!data.hasMore;
      }
    } catch (err) {
      console.error(err);
      state.allItems = [];
      state.items = [];
      state.total = 0;
      state.hasSearched = true;
      showError(err.message || t('loadError'));
    } finally {
      state.loading = false;
      els.searchBtn.disabled = false;
      els.searchBtn.textContent = t('search');
      clearStatus();
      if (state.mode === 'import' && state.allItems.length > 0) applyClientView();
      else renderResults();
    }
  }

  function searchQuery({ offset, limit } = {}) {
    const params = new URLSearchParams();
    const { from, to } = getActiveDateFilter();
    if (state.searchParams.phone) params.set('phone', state.searchParams.phone);
    if (from) params.set('dateFrom', from);
    if (to) params.set('dateTo', to);
    params.set('sort', state.sort);
    params.set('order', state.order);
    if (offset != null) params.set('offset', String(offset));
    if (limit != null) params.set('limit', String(limit));
    return params;
  }

  // Search mode is paginated on the server; import mode filters its bounded result set locally.
  function refreshView() {
    if (state.mode === 'search' && state.hasSearched) loadRecordings();
    else if (state.hasSearched || state.allItems.length > 0) applyClientView();
    else renderResults();
  }

  async function loadMore() {
    if (state.mode !== 'search' || !state.hasMore || state.loadingMore) return;
    state.loadingMore = true;
    els.loadMoreBtn.disabled = true;
    els.loadMoreBtn.textContent = t('loading');
    try {
      const data = await apiJson('/api/recordings?' + searchQuery({ offset: state.items.length, limit: PAGE_SIZE }).toString());
      state.items = state.items.concat(Array.isArray(data.items) ? data.items : []);
      state.total = data.total || state.total;
      state.hasMore = !!data.hasMore;
    } catch (err) {
      console.error(err);
      showError(err.message || t('loadError'));
    } finally {
      state.loadingMore = false;
      els.loadMoreBtn.disabled = false;
      renderResults();
    }
  }
  els.loadMoreBtn.addEventListener('click', loadMore);

  els.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    state.searchParams.phone = els.phoneInput.value.trim();
    state.searchParams.dateFrom = els.dateFrom.value;
    state.searchParams.dateTo = els.dateTo.value;
    state.offset = 0;
    loadRecordings();
  });

  els.resetBtn.addEventListener('click', () => {
    els.phoneInput.value = '';
    els.dateFrom.value = '';
    els.dateTo.value = '';
    els.singleDate.value = '';
    els.dateMode.value = 'range';
    state.dateMode = 'range';
    state.searchParams = { phone: '', dateFrom: '', dateTo: '' };
    state.offset = 0;
    state.sort = 'timestamp';
    state.order = 'desc';
    state.selected.clear();
    state.hasSearched = false;
    state.mode = 'search';
    state.allItems = [];
    state.items = [];
    state.total = 0;
    state.importMeta = null;
    els.importMeta.classList.add('hidden');
    els.exportMissingBtn.classList.add('hidden');
    els.importMeta.textContent = '';
    if (els.exportMissingBtn) els.exportMissingBtn.classList.add('hidden');
    if (els.xlsxFile) els.xlsxFile.value = '';
    clearError();
    clearStatus();
    syncDateModeUI();
    renderResults();
  });

  els.dateMode.addEventListener('change', () => {
    state.dateMode = els.dateMode.value === 'single' ? 'single' : 'range';
    syncDateModeUI();
    state.offset = 0;
    refreshView();
  });

  function onDateFilterChange() {
    state.offset = 0;
    if (state.hasSearched || state.allItems.length > 0) refreshView();
  }
  els.dateFrom.addEventListener('change', onDateFilterChange);
  els.dateTo.addEventListener('change', onDateFilterChange);
  els.singleDate.addEventListener('change', onDateFilterChange);

  // --- XLSX import ---
  els.importBtn.addEventListener('click', async () => {
    clearError();
    const file = els.xlsxFile.files && els.xlsxFile.files[0];
    if (!file) {
      showError(t('importNoFile'));
      return;
    }
    state.loading = true;
    state.mode = 'import';
    els.importBtn.disabled = true;
    els.importBtn.textContent = t('importing');
    showStatus(t('importing'));
    renderResults();
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api('/api/recordings/import-xlsx', { method: 'POST', body: fd });
      const ct = res.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await res.json() : null;
      if (!res.ok) {
        throw new Error((data && data.error) || t('importError'));
      }
      state.allItems = [];
      state.items = [];
      state.total = 0;
      state.hasSearched = false;
      state.offset = 0;
      state.mode = 'import';
      state.importMeta = {
        totalRows: data.totalRows || 0,
        importedRows: data.importedRows || 0,
        duplicateRows: data.duplicateRows || 0,
        uniqueRows: data.uniqueRows || 0,
        invalidRows: data.invalidRows || 0,
      };
      els.importMeta.textContent = t('importLoaded', state.importMeta);
      els.importMeta.classList.remove('hidden');
      els.emptyStateText.textContent = t('importReady');
      els.emptyState.classList.remove('hidden');
      renderResults();
    } catch (err) {
      console.error(err);
      state.allItems = [];
      state.items = [];
      state.total = 0;
      state.hasSearched = true;
      showError(err.message || t('importError'));
    } finally {
      state.loading = false;
      els.importBtn.disabled = false;
      els.importBtn.textContent = t('importBtn');
      clearStatus();
      if (state.hasSearched || state.allItems.length > 0) applyClientView();
      else renderResults();
    }
  });

  // --- Sorting ---
  document.querySelectorAll('.results-table th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const sortKey = th.getAttribute('data-sort');
      if (!sortKey) return;
      if (state.sort === sortKey) {
        state.order = state.order === 'asc' ? 'desc' : 'asc';
      } else {
        state.sort = sortKey;
        state.order = sortKey === 'timestamp' ? 'desc' : 'asc';
      }
      state.offset = 0;
      refreshView();
    });
  });

  function updateSortIndicators() {
    document.querySelectorAll('.results-table th.sortable').forEach((th) => {
      const key = th.getAttribute('data-sort');
      const indicator = th.querySelector('.sort-indicator');
      const active = key === state.sort;
      th.classList.toggle('active', active);
      if (indicator) indicator.textContent = active ? (state.order === 'asc' ? '▲' : '▼') : '↕';
    });
  }

  // --- Selection ---
  function updateSelectionUI() {
    const count = state.selected.size;
    els.selectionCounter.textContent = t('selected', { n: count });
    els.downloadSelectedBtn.disabled = count === 0 || state.loading;
    if (!state.loading) {
      els.downloadSelectedBtn.textContent = t('downloadSelected');
    }
  }

  function syncSelectAllCheckbox() {
    if (!els.selectAllCheckbox) return;
    const visible = state.items;
    if (visible.length === 0) {
      els.selectAllCheckbox.checked = false;
      els.selectAllCheckbox.indeterminate = false;
      return;
    }
    const selectedCount = visible.filter((it) => state.selected.has(it.filename)).length;
    els.selectAllCheckbox.checked = selectedCount === visible.length;
    els.selectAllCheckbox.indeterminate = selectedCount > 0 && selectedCount < visible.length;
  }

  els.selectAllCheckbox.addEventListener('change', () => {
    if (els.selectAllCheckbox.checked) {
      for (const item of state.items) state.selected.add(item.filename);
    } else {
      for (const item of state.items) state.selected.delete(item.filename);
    }
    renderResults();
  });

  els.selectAllBtn.addEventListener('click', async () => {
    // In search mode only one page is loaded, so fetch every matching filename from the server.
    if (state.mode === 'search' && state.hasMore) {
      clearError();
      els.selectAllBtn.disabled = true;
      els.selectAllBtn.textContent = t('selectingAll');
      try {
        const data = await apiJson('/api/recordings/filenames?' + searchQuery().toString());
        for (const name of data.filenames || []) state.selected.add(name);
      } catch (err) {
        console.error(err);
        showError(err.message || t('loadError'));
      } finally {
        els.selectAllBtn.disabled = false;
        els.selectAllBtn.textContent = t('selectAll');
      }
    } else {
      for (const item of state.items) state.selected.add(item.filename);
    }
    renderResults();
  });

  els.deselectAllBtn.addEventListener('click', () => {
    state.selected.clear();
    renderResults();
  });

  els.exportMissingBtn.addEventListener('click', () => {
    if (state.mode !== 'import') return;
    clearError();
    const a = document.createElement('a');
    a.href = '/api/recordings/import-xlsx/not-found.xlsx';
    a.download = 'numbers-not-found.xlsx';
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  els.downloadSelectedBtn.addEventListener('click', async () => {
    const files = Array.from(state.selected);
    if (files.length === 0) return;
    clearError();

    // Single file: direct download. Multiple files: ZIP.
    if (files.length === 1) {
      const a = document.createElement('a');
      a.href = '/api/download/' + encodeURIComponent(files[0]);
      a.download = files[0];
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    showStatus(t('preparingZip'));
    els.downloadSelectedBtn.disabled = true;
    els.downloadSelectedBtn.textContent = t('preparingZip');
    try {
      const response = await fetch('/api/download-zip-file', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/zip',
        },
        credentials: 'same-origin',
        body: JSON.stringify({ filenames: files }),
      });

      if (!response.ok) {
        let message = t('zipError');
        try {
          const error = await response.json();
          if (error.error) message = error.error;
        } catch (_) {}
        throw new Error(message);
      }

      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') || '';
      const utfMatch = disposition.match(/filename\*=UTF-8''([^;]+)/i);
      const plainMatch = disposition.match(/(?:^|;)\s*filename="([^"]+)"/i);
      const filename = utfMatch ? decodeURIComponent(utfMatch[1]) : (plainMatch ? plainMatch[1] : 'recordings.zip');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err) {
      console.error(err);
      showError(err.message || t('zipError'));
    } finally {
      clearStatus();
      els.downloadSelectedBtn.textContent = t('downloadSelected');
      updateSelectionUI();
      syncSelectAllCheckbox();
    }
  });

  // --- Render ---
  function renderResults() {
    updateSortIndicators();
    updateSelectionUI();
    syncSelectAllCheckbox();

    const total = state.total;
    const count = state.items.length;
    const showLoadMore = state.mode === 'search' && state.hasMore && !state.loading;
    els.loadMoreBtn.classList.toggle('hidden', !showLoadMore);
    if (showLoadMore && !state.loadingMore) els.loadMoreBtn.textContent = t('loadMore');

    if (!state.hasSearched && !state.loading) {
      els.resultsMeta.textContent = '';
      els.emptyStateText.textContent = t('emptyInitial');
      els.emptyState.classList.remove('hidden');
      els.resultsBody.innerHTML = '';
      return;
    }

    if (state.loading) {
      els.resultsMeta.textContent = '';
      els.emptyState.classList.add('hidden');
      els.resultsBody.innerHTML = `<tr><td colspan="10" style="padding:32px;text-align:center;color:#5d6b82;">${esc(t('loading'))}</td></tr>`;
      return;
    }

    if (total === 0) {
      els.resultsMeta.textContent = t('noResults');
      els.emptyStateText.textContent = t('emptyNone');
      els.emptyState.classList.remove('hidden');
      els.resultsBody.innerHTML = '';
      return;
    }

    els.emptyState.classList.add('hidden');
    if (state.mode === 'import') {
      els.resultsMeta.textContent = '';
    } else {
      els.resultsMeta.textContent = t('showing', { from: 1, to: count, total });
    }

    const rows = state.items.map((item) => {
      const checked = state.selected.has(item.filename);
      const safeName = esc(item.filename);
      const encodedName = encodeURIComponent(item.filename);
      return `<tr class="${checked ? 'selected' : ''}" data-filename="${safeName}">
        <td class="col-check"><input type="checkbox" class="row-check" data-filename="${safeName}" ${checked ? 'checked' : ''} aria-label="${esc(t('select'))} ${safeName}"></td>
        <td class="mono">${esc(item.dateFormatted || '')}</td>
        <td class="mono">${esc(item.timeFormatted || '')}</td>
        <td class="mono">${esc(item.phone || '')}</td>
        <td class="mono">${esc(item.callId || '')}</td>
        <td>${esc(item.field1 || '')}</td>
        <td class="mono">${esc(formatBytes(item.size))}</td>
        <td class="filename-cell" title="${safeName}">${safeName}</td>
        <td><audio controls preload="none" class="audio-preview" src="/api/recordings/${encodedName}/stream"></audio></td>
        <td><a class="action-link" href="/api/download/${encodedName}" download="${safeName}">${esc(t('download'))}</a></td>
      </tr>`;
    }).join('');
    els.resultsBody.innerHTML = rows;

    // Wire checkbox events
    els.resultsBody.querySelectorAll('.row-check').forEach((cb) => {
      cb.addEventListener('change', () => {
        const fn = cb.getAttribute('data-filename');
        // filename was HTML-escaped in attribute; decode entities via DOM property round-trip already gave us escaped attr value.
        // But getAttribute returns the attribute string as in HTML; better store raw in data via a map. Simpler: use index.
        const idx = Array.from(els.resultsBody.querySelectorAll('.row-check')).indexOf(cb);
        const item = state.items[idx];
        if (!item) return;
        if (cb.checked) state.selected.add(item.filename);
        else state.selected.delete(item.filename);
        cb.closest('tr').classList.toggle('selected', cb.checked);
        updateSelectionUI();
        syncSelectAllCheckbox();
      });
    });
  }

  // --- Init ---
  async function init() {
    applyI18n();
    syncDateModeUI();
    const ok = await checkAuth();
    if (ok) {
      renderResults();
    }
  }

  init();
})();
