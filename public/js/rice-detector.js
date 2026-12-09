let currentScanResult = null;
let currentUser = null;
let speechRecognition = null;
let isRecording = false;
let cameraStream = null;
let allHistoryScans = [];
let activeHistoryFilter = 'all';
let guestScanDatabasePromise = null;
let guestScanObjectUrls = new Map();
let guestScanSequence = 0;

function isGuestMode() {
  try {
    return localStorage.getItem('oryzatix_guest_mode') === 'true';
  } catch (_) {
    return false;
  }
}

function guestUserProfile() {
  return {
    id: 0,
    name: 'Guest Farmer',
    email: '',
    role: 'farmer',
    location: 'On this device',
    role_label: 'Guest',
  };
}

function openGuestScanDatabase() {
  if (!window.indexedDB) return Promise.reject(new Error('Local scan storage is unavailable in this browser.'));
  if (!guestScanDatabasePromise) {
    guestScanDatabasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open('oryzatix_guest_scans', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('scans')) {
          request.result.createObjectStore('scans', { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        guestScanDatabasePromise = null;
        reject(request.error || new Error('Could not open local scan storage.'));
      };
      request.onblocked = () => {
        guestScanDatabasePromise = null;
        reject(new Error('Local scan storage is busy. Close other Oryzatix tabs and try again.'));
      };
    });
  }
  return guestScanDatabasePromise;
}

async function saveGuestScanRecord(scan, imageBlob) {
  const db = await openGuestScanDatabase();
  const id = -(Date.now() * 1000 + ++guestScanSequence);
  const scanRecord = { ...scan, id, saved: true, local_only: true };
  delete scanRecord.image_url;
  const record = {
    id,
    scan: scanRecord,
    image_blob: imageBlob,
    created_at: new Date().toISOString(),
  };
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('scans', 'readwrite');
    transaction.objectStore('scans').put(record);
    transaction.oncomplete = () => resolve(id);
    transaction.onerror = () => reject(transaction.error || new Error('Could not save this guest scan on the device.'));
    transaction.onabort = () => reject(transaction.error || new Error('Could not save this guest scan on the device.'));
  }).then(async () => {
    try {
      const db = await openGuestScanDatabase();
      const records = await new Promise((resolve, reject) => {
        const transaction = db.transaction('scans', 'readonly');
        const request = transaction.objectStore('scans').getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = () => reject(request.error || new Error('Could not manage local scan storage.'));
      });
      records.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      for (const oldRecord of records.slice(100)) {
        await deleteGuestScanRecord(oldRecord.id);
      }
    } catch (error) {
      console.warn('Could not trim old guest scan records:', error);
    }
    return id;
  });
}

async function readGuestScanRecords() {
  const db = await openGuestScanDatabase();
  const records = await new Promise((resolve, reject) => {
    const transaction = db.transaction('scans', 'readonly');
    const request = transaction.objectStore('scans').getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error('Could not read local guest scans.'));
  });
  return records
    .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))
    .map(record => {
      let imageUrl = guestScanObjectUrls.get(record.id) || '';
      if (!imageUrl && record.image_blob) {
        imageUrl = URL.createObjectURL(record.image_blob);
        guestScanObjectUrls.set(record.id, imageUrl);
      }
      return {
        ...(record.scan || {}),
        id: record.id,
        saved: true,
        local_only: true,
        image_url: imageUrl || '',
        created_at: record.created_at || '',
        dateLabel: record.scan?.date || '',
      };
    });
}

async function deleteGuestScanRecord(id) {
  const db = await openGuestScanDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('scans', 'readwrite');
    transaction.objectStore('scans').delete(Number(id));
    transaction.oncomplete = () => {
      const imageUrl = guestScanObjectUrls.get(Number(id));
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      guestScanObjectUrls.delete(Number(id));
      resolve(true);
    };
    transaction.onerror = () => reject(transaction.error || new Error('Could not delete the local scan.'));
    transaction.onabort = () => reject(transaction.error || new Error('Could not delete the local scan.'));
  });
}

const ALL_DISEASES = {
  blast: {
    key: 'blast',
    name: 'Leaf Blast',
    scientific: 'Magnaporthe oryzae',
    severity: 'unassessed',
    cls: 'disease-blast',
    thumb: 'blast',
    symptoms: 'Spindle-shaped lesions with reddish-brown margins and gray centers. Attacks leaves, nodes, and panicles.',
  },
  blb: {
    key: 'blb',
    name: 'Bacterial Leaf Blight',
    scientific: 'Xanthomonas oryzae pv. oryzae',
    severity: 'unassessed',
    cls: 'disease-blb',
    thumb: 'blb',
    symptoms: 'Wavy water-soaked yellowing stripes drying from the leaf margins down toward the base.',
  },
  brown_spot: {
    key: 'brown_spot',
    name: 'Brown Spot',
    scientific: 'Bipolaris oryzae',
    severity: 'unassessed',
    cls: 'disease-blb',
    thumb: 'blb',
    symptoms: 'Numerous small oval or circular brown spots scattered across leaf blades, common in poor/potassium-deficient soils.',
  },
  tungro: {
    key: 'tungro',
    name: 'Rice Tungro Disease',
    scientific: 'RTBV + RTSV (Viral)',
    severity: 'unassessed',
    cls: 'disease-blast',
    thumb: 'blast',
    symptoms: 'Stunted plant growth, reduced tillering, and pronounced yellow-orange discoloration of upper leaves.',
  },
  sheath_blight: {
    key: 'sheath_blight',
    name: 'Sheath Blight',
    scientific: 'Rhizoctonia solani',
    severity: 'unassessed',
    cls: 'disease-blb',
    thumb: 'blb',
    symptoms: 'Irregular oval or snake-skin lesions with grayish-white centers and dark reddish-brown margins ascending from lower sheaths.',
  },
  healthy: {
    key: 'healthy',
    name: 'Healthy Rice Leaf',
    scientific: null,
    severity: 'healthy',
    cls: 'disease-healthy',
    thumb: 'healthy',
    symptoms: 'Vibrant green coloration, robust leaf blade, zero fungal lesions or bacterial streaks detected.',
  },
};

let csrfReady = false;

function getCookie(name) {
  const value = '; ' + document.cookie;
  const parts = value.split('; ' + name + '=');
  if (parts.length === 2) {
    const last = parts.pop();
    if (last) return decodeURIComponent(last.split(';').shift() || '');
  }
  return '';
}

function getCsrfToken() {
  const cookie = getCookie('XSRF-TOKEN');
  if (cookie) return cookie;
  const meta = document.querySelector('meta[name="csrf-token"]');
  return meta ? (meta.getAttribute('content') || '') : '';
}

function apiBase() {
  const loc = window.location;
  const path = loc.pathname;

  // The production Laravel API runs on Render, where the MobileNet inference
  // runtime and model are installed. Vercel serves the web app but does not
  // provide that inference runtime, so production web clients must use Render.
  const hostname = (loc.hostname || '').toLowerCase();
  const renderApiOrigin = 'https://oryzatix-backend.onrender.com';
  if (hostname === 'oryzatix-backend.onrender.com') {
    return loc.origin;
  }
  if (hostname.endsWith('.vercel.app')) {
    return renderApiOrigin;
  }

  // If running in subfolder like /Oryzatix/public/ or /Gregorio_Alaissa/public/
  const publicIndex = path.indexOf('/public');
  if (publicIndex !== -1) {
    return loc.origin + path.substring(0, publicIndex + 7);
  }
  if (path.toLowerCase().startsWith('/oryzatix')) {
    return loc.origin + '/Oryzatix/public';
  }
  if (path.startsWith('/Gregorio_Alaissa')) {
    return loc.origin + '/Gregorio_Alaissa/public';
  }

  // Keep local development on its own API; use Render for deployed frontends
  // (including custom domains) so scans reach the supported inference service.
  if (['localhost', '127.0.0.1', '::1'].includes(hostname)) {
    return loc.origin;
  }
  return renderApiOrigin;
}

function apiUrl(path) {
  const clean = path.replace(/^\//, '');
  return apiBase() + '/api/v1/' + clean;
}

let lastScannedLeafBlobUrl = null;
let pendingScan = null;

function getDiseaseCartoonName(keyOrName) {
  const key = String(keyOrName || '').toLowerCase();
  if (key === 'blb' || key.includes('bacterial')) return 'bacterial-leaf-blight';
  if (key === 'brown_spot' || key.includes('brown')) return 'brown-spot';
  if (key === 'sheath_blight' || key.includes('sheath')) return 'sheath-blight';
  if (key === 'tungro' || key.includes('tungro')) return 'rice-tungro';
  if (key === 'healthy' || key.includes('healthy')) return 'healthy-rice-leaf';
  return 'leaf-blast';
}

function resolveClientImageUrl(url) {
  if (!url) return null;
  if (url.startsWith('data:')) {
    return url;
  }
  if (url.includes('localhost') || url.includes('127.0.0.1')) {
    const isLocalClient = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
    if (!isLocalClient) {
      try {
        const parsed = new URL(url);
        const base = apiBase().replace(/\/+$/, '');
        return base + parsed.pathname + parsed.search;
      } catch (e) {
        return null;
      }
    }
  }
  return url;
}

function markScanPhotoUnavailable(image) {
  if (!image) return;
  const style = window.getComputedStyle(image);
  const placeholder = document.createElement('span');
  placeholder.setAttribute('role', 'img');
  placeholder.setAttribute('aria-label', 'Uploaded photo unavailable');
  placeholder.title = 'Uploaded photo unavailable';
  placeholder.textContent = '📷';
  placeholder.style.cssText = `display:flex;align-items:center;justify-content:center;width:${style.width};height:${style.height};border-radius:${style.borderRadius};background:var(--neutral-100);color:var(--neutral-400);border:1px solid var(--neutral-200);`;
  image.replaceWith(placeholder);
}

function getAuthToken() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('oryzatix_auth_token');
      window.localStorage.removeItem('oryzatix_token');
    }
    const ses = (typeof window !== 'undefined' && window.sessionStorage) ? window.sessionStorage.getItem('oryzatix_auth_token') : null;
    return ses || null;
  } catch (e) {
    return null;
  }
}

function setAuthToken(token) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem('oryzatix_auth_token');
      window.localStorage.removeItem('oryzatix_token');
    }
    if (typeof window !== 'undefined' && window.sessionStorage) {
      if (token) {
        window.sessionStorage.setItem('oryzatix_auth_token', token);
      } else {
        window.sessionStorage.removeItem('oryzatix_auth_token');
      }
    }
  } catch (e) { }
}

// The narrator key lives on Vercel, so deployed pages read aloud through their own origin.
function narrationUrl() {
  return (window.location.hostname || '').toLowerCase().endsWith('.vercel.app')
    ? window.location.origin + '/api/v1/consultation/narrate'
    : apiUrl('/consultation/narrate');
}

function authHeaders(extra = {}) {
  const token = getAuthToken();
  const headers = {
    'Accept': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
    'X-XSRF-TOKEN': getCsrfToken(),
    ...extra,
  };
  if (token) {
    headers['Authorization'] = 'Bearer ' + token;
  }
  return headers;
}

async function ensureCsrfCookie(force, signal) {
  if (csrfReady && !force) return;
  try {
    await fetch(apiBase() + '/sanctum/csrf-cookie', {
      signal,
      credentials: 'include',
      headers: { 'Accept': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    csrfReady = true;
  } catch (e) {
    console.warn('CSRF cookie fetch:', e);
  }
}

const NAVIGATION_SELECTOR = '.sidebar-menu, .mobile-bottom-nav';

function setUILanguage(lang) {
  if (window.localStorage) window.localStorage.setItem('oryzatix_ui_lang', lang);
  const hiddenInput = document.getElementById('uiLanguage');
  if (hiddenInput) hiddenInput.value = lang;

  document.querySelectorAll('[id^="langEn"], [id^="langTl"], #webLangEn, #webLangTl').forEach(btn => {
    const isEn = /langEn|webLangEn/.test(btn.id);
    btn.classList.toggle('active', (lang === 'english' && isEn) || (lang === 'tagalog' && !isEn));
  });

  const attr = lang === 'english' ? 'data-en' : 'data-tl';
  const attrPlaceholder = lang === 'english' ? 'data-en-placeholder' : 'data-tl-placeholder';

  document.querySelectorAll('[data-en], [data-tl]').forEach(el => {
    // Navigation stays in English so menus keep the same place and wording in either language.
    const val = el.closest(NAVIGATION_SELECTOR) ? el.getAttribute('data-en') : el.getAttribute(attr);
    if (val !== null) el.textContent = val;
  });

  document.querySelectorAll('[data-en-placeholder], [data-tl-placeholder]').forEach(el => {
    const val = el.getAttribute(attrPlaceholder);
    if (val !== null) el.setAttribute('placeholder', val);
  });

  const introBubble = document.querySelector('#chatMessages .ory-intro-message');
  const introText = introBubble && introBubble.querySelector('.chat-text-content p');
  if (introBubble && introText) {
    introBubble.setAttribute('data-raw-content', introText.textContent || '');
    introBubble.setAttribute('data-lang', lang === 'english' ? 'english' : 'tagalog');
  }
  const mascotGreeting = document.getElementById('oryAssistantIntro');
  if (mascotGreeting) {
    mascotGreeting.textContent = mascotGreeting.getAttribute(lang === 'english' ? 'data-en' : 'data-tl') || '';
  }

  const welcomeTag = document.getElementById('welcomeLangTag');
  if (welcomeTag) {
    welcomeTag.textContent = lang === 'english' ? 'English' : 'Tagalog';
    welcomeTag.className = 'lang-tag ' + (lang === 'english' ? 'english' : 'tagalog');
  }

  renderOryQuestions();

  // Update active screen title in desktop topbar
  const activeScreen = document.querySelector('.screen.active');
  if (activeScreen) {
    setActiveSidebar(activeScreen.id);
  }
}

const SCREEN_TITLES = {
  home: { en: 'Dashboard', tl: 'Dashboard' },
  'admin-dashboard': { en: 'Admin Executive Dashboard', tl: 'Admin Dashboard' },
  'staff-dashboard': { en: 'Staff Extension Dashboard', tl: 'Staff Dashboard' },
  scan: { en: 'Leaf Disease Scanner', tl: 'Scanner ng Dahon' },
  loading: { en: 'Analyzing Leaf Image', tl: 'Sinusuri ang Larawan' },
  results: { en: 'Detection Results', tl: 'Resulta ng Pagsusuri' },
  treatment: { en: 'Treatment & Care Guide', tl: 'Gabay sa Gamutan' },
  history: { en: 'Scan History & Records', tl: 'Kasaysayan ng mga Scan' },
  consultation: { en: 'AI Agricultural Consult', tl: 'AI Konsulta' },
  'staff-directory': { en: 'Extension Staff', tl: 'Mga Extension Staff' },
  'admin-users': { en: 'User Management', tl: 'Pamamahala ng mga Account' },
  'admin-diseases': { en: 'Disease Management', tl: 'Pamamahala ng Impormasyon ng Sakit' },
  'admin-scans-logs': { en: 'Detection Records & Logs', tl: 'Mga Tala ng Diagnosis Scan' },
  'admin-reports': { en: 'Reports & Analytics', tl: 'Mga Ulat at Pagsusuri' },
  'admin-settings': { en: 'Account & App Settings', tl: 'Mga Setting ng Account at App' },
  profile: { en: 'Account & App Settings', tl: 'Mga Setting ng Account at App' },
  login: { en: 'Sign In', tl: 'Mag-Log In' },
  register: { en: 'Create Account', tl: 'Gumawa ng Account' },
  'forgot-password': { en: 'Forgot Password', tl: 'Nakalimutan ang Password' },
  splash: { en: 'ORYZATIX', tl: 'ORYZATIX' },
};

function setActiveSidebar(screenId) {
  document.querySelectorAll('.sidebar-nav-btn').forEach(btn => {
    const match = btn.getAttribute('data-screen') === screenId;
    btn.classList.toggle('active', match);
  });

  document.querySelectorAll('.mobile-nav-btn').forEach(btn => {
    const onClick = (btn.getAttribute('onclick') || '').toLowerCase();
    let isMatch = false;
    if (screenId === 'home' && onClick.includes("'home'")) isMatch = true;
    if (screenId === 'profile' && onClick.includes("'profile'")) isMatch = true;
    btn.classList.toggle('active', isMatch);
  });

  const titleEl = document.getElementById('webPageTitle');
  if (titleEl && SCREEN_TITLES[screenId]) {
    const curLang = (document.getElementById('uiLanguage') || {}).value || 'english';
    const t = SCREEN_TITLES[screenId];
    titleEl.textContent = curLang === 'english' ? t.en : t.tl;
  }
}

const AUTH_SCREENS = ['login', 'register', 'splash', 'forgot-password'];

function setAuthMode(isAuthScreen) {
  const appShell = document.querySelector('.web-app-shell, .app-shell');
  if (!appShell) return;
  if (isAuthScreen) {
    appShell.classList.add('auth-mode');
  } else {
    appShell.classList.remove('auth-mode');
  }
}

let oryAssistantGreetingInterval = null;
let oryAssistantGreetingHideTimer = null;

function hideOryAssistantGreeting() {
  const shortcut = document.querySelector('.oryzatix-assistant-shortcut');
  const intro = document.getElementById('oryAssistantIntro');
  if (oryAssistantGreetingHideTimer) {
    window.clearTimeout(oryAssistantGreetingHideTimer);
    oryAssistantGreetingHideTimer = null;
  }
  if (shortcut) shortcut.classList.remove('is-introducing');
  if (intro) {
    intro.hidden = true;
    intro.setAttribute('aria-hidden', 'true');
  }
}

function showOryAssistantGreeting() {
  if (document.hidden) return;
  const shell = document.querySelector('.web-app-shell');
  const activeScreen = document.querySelector('.web-app-shell .screen.active');
  if (!shell || shell.classList.contains('auth-mode') || !activeScreen || activeScreen.id === 'consultation') return;

  const shortcut = document.querySelector('.oryzatix-assistant-shortcut');
  const intro = document.getElementById('oryAssistantIntro');
  if (!shortcut || !intro) return;

  const lang = (document.getElementById('uiLanguage') || {}).value || 'english';
  intro.textContent = intro.getAttribute(lang === 'tagalog' ? 'data-tl' : 'data-en') || '';
  intro.hidden = false;
  intro.setAttribute('aria-hidden', 'false');
  shortcut.classList.remove('is-introducing');
  void shortcut.offsetWidth;
  shortcut.classList.add('is-introducing');

  if (oryAssistantGreetingHideTimer) window.clearTimeout(oryAssistantGreetingHideTimer);
  oryAssistantGreetingHideTimer = window.setTimeout(hideOryAssistantGreeting, 4500);
}

function startOryAssistantGreetingLoop() {
  if (oryAssistantGreetingInterval) window.clearInterval(oryAssistantGreetingInterval);
  oryAssistantGreetingInterval = window.setInterval(showOryAssistantGreeting, 15000);
}

function enableOryDragging(button) {
  if (!button) return;
  let gesture = null;
  let suppressClick = false;
  function endGesture(event) {
    if (gesture?.id !== event.pointerId) return;
    clearTimeout(gesture.timer);
    gesture = null;
  }
  function place(x, y) {
    const left = Math.max(0, Math.min(x, document.documentElement.clientWidth - button.offsetWidth));
    const top = Math.max(0, Math.min(y, window.innerHeight - button.offsetHeight));
    button.classList.add('ory-positioned');
    Object.assign(button.style, { left: left + 'px', top: top + 'px', right: 'auto', bottom: 'auto' });
  }
  button.addEventListener('dragstart', event => event.preventDefault());
  button.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || gesture) return;
    suppressClick = false;
    const rect = button.getBoundingClientRect();
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, ready: event.pointerType !== 'touch' };
    if (!gesture.ready) {
      gesture.timer = setTimeout(() => {
        gesture.ready = true;
        suppressClick = true;
      }, 450);
    }
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', event => {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.ready) {
      if (Math.hypot(dx, dy) >= 8) {
        suppressClick = true;
        endGesture(event);
      }
      return;
    }
    if (!suppressClick && Math.hypot(dx, dy) < 6) return;
    suppressClick = true;
    place(gesture.left + dx, gesture.top + dy);
  });
  button.addEventListener('pointerup', endGesture);
  button.addEventListener('pointercancel', endGesture);
  button.addEventListener('lostpointercapture', endGesture);
  button.addEventListener('contextmenu', event => {
    if (gesture && event.pointerType !== 'mouse') event.preventDefault();
  });
  button.addEventListener('click', event => {
    if (suppressClick && event.detail !== 0) {
      event.stopImmediatePropagation();
      event.preventDefault();
    }
    suppressClick = false;
  }, true);
  const steps = { ArrowUp: [0, -16], ArrowDown: [0, 16], ArrowLeft: [-16, 0], ArrowRight: [16, 0] };
  button.addEventListener('keydown', event => {
    if (!Object.hasOwn(steps, event.key)) return;
    event.preventDefault();
    const anchored = getComputedStyle(button).position === 'absolute';
    const { left, top } = anchored ? button.getBoundingClientRect() : { left: button.offsetLeft, top: button.offsetTop };
    place(left + steps[event.key][0], top + steps[event.key][1]);
  });
  const resizeObserver = new ResizeObserver(() => {
    if (button.style.left && button.offsetWidth) place(button.offsetLeft, button.offsetTop);
  });
  resizeObserver.observe(document.documentElement);
  resizeObserver.observe(button);
}

enableOryDragging(document.querySelector('.oryzatix-assistant-shortcut'));

// Tapping Ory: Ory gathers, leaps in a double spin and opens its arms, then the chat window
// grows smoothly out of the spot where Ory stands. Reduced-motion settings open it at once.
let orySummoning = false;
function openOryAssistant() {
  hideOryAssistantGreeting();
  const button = document.querySelector('.oryzatix-assistant-shortcut');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!button || !button.offsetWidth || reduceMotion) {
    showScreen('consultation');
    return;
  }
  if (orySummoning) return;
  orySummoning = true;
  // The 3D Ory answers with how long its dance runs before the arms open; the flat picture
  // does a short CSS hop instead.
  const detail = { delay: 0 };
  button.dispatchEvent(new CustomEvent('ory:summon', { detail }));
  button.classList.add('is-summoning');
  if (!detail.delay) button.classList.add('ory-summon-2d');
  setTimeout(() => {
    const rect = button.getBoundingClientRect();
    const origin = { x: rect.left + rect.width / 2, y: rect.top + rect.height * 0.45 };
    oryRevealBurst(origin);
    button.classList.remove('is-summoning', 'ory-summon-2d');
    orySummoning = false;
    showScreen('consultation');
    revealConsultationFrom(origin);
  }, detail.delay ? detail.delay * 1000 : 650);
}

function oryRevealBurst(origin) {
  const burst = document.createElement('span');
  burst.className = 'ory-summon-burst';
  burst.setAttribute('aria-hidden', 'true');
  burst.style.left = origin.x + 'px';
  burst.style.top = origin.y + 'px';
  document.body.appendChild(burst);
  burst.addEventListener('animationend', () => burst.remove(), { once: true });
  setTimeout(() => burst.remove(), 1500);
}

function revealConsultationFrom(origin) {
  const screen = document.getElementById('consultation');
  if (!screen?.animate) return;
  const rect = screen.getBoundingClientRect();
  if (!rect.width) return;
  const radius = getComputedStyle(screen).borderRadius || '0px';
  screen.style.transformOrigin = `${origin.x - rect.left}px ${origin.y - rect.top}px`;
  const grow = screen.animate([
    { transform: 'scale(0.05)', opacity: 0, borderRadius: '60px' },
    { opacity: 1, offset: 0.3 },
    { transform: 'scale(1)', opacity: 1, borderRadius: radius },
  ], { duration: 1000, easing: 'cubic-bezier(.22, .8, .25, 1)' });
  const done = () => { screen.style.transformOrigin = ''; };
  grow.finished.then(done, done);
  // Then the header, Ory's first message and the message box settle in one after another.
  const parts = [
    screen.querySelector('.chat-header'),
    ...[...screen.querySelectorAll('.chat-messages > *')].slice(0, 3),
    screen.querySelector('.chat-input-bar'),
  ].filter(Boolean);
  parts.forEach((part, index) => part.animate([
    { opacity: 0, transform: 'translateY(16px)' },
    { opacity: 1, transform: 'none' },
  ], { duration: 560, delay: 240 + index * 100, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' }));
}

function showScreen(id, { freshScan = false } = {}) {
  if (id === 'loading' && !pendingScan) id = 'scan';
  document.getElementById('results').classList.toggle('new-scan-result', id === 'results' && freshScan);
  if (id !== 'loading' && document.getElementById('loading').classList.contains('active')) {
    pendingScan?.abort();
    pendingScan = null;
  }
  if (id === 'consultation' || AUTH_SCREENS.includes(id)) hideOryAssistantGreeting();

  // Redirect old saved links to the dashboard after the admin chatbot screen is removed.
  if (id === 'admin-chatbot') {
    id = currentUser && currentUser.role === 'admin' ? 'admin-dashboard' : 'home';
  }
  document.querySelectorAll('.screen').forEach(s => {
    s.classList.remove('active');
    s.style.setProperty('display', 'none', 'important');
  });
  const el = document.getElementById(id);
  if (el) {
    el.classList.add('active');
    el.style.removeProperty('display');
  }

  // Fetch the scanning animation ahead of the upload, and play it only while a scan runs.
  const scanAnimation = document.getElementById('scanAnimation');
  if (scanAnimation && id === 'scan') scanAnimation.preload = 'auto';
  if (scanAnimation && id === 'loading' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    scanAnimation.currentTime = 0;
    scanAnimation.play().catch(() => { });
  } else {
    scanAnimation?.pause();
  }

  const isAuth = AUTH_SCREENS.includes(id);
  setAuthMode(isAuth);
  setActiveSidebar(id);

  if (!isAuth) {
    try {
      sessionStorage.setItem('oryzatix_active_screen', id);
      sessionStorage.removeItem('oryzatix_active_auth_screen');
    } catch (e) { }
  } else {
    try {
      sessionStorage.removeItem('oryzatix_active_screen');
      sessionStorage.setItem('oryzatix_active_auth_screen', id);
    } catch (e) { }
  }

  // Sync Mobile Bottom Nav Buttons
  document.querySelectorAll('.mobile-bottom-nav .mobile-nav-btn').forEach(btn => {
    const match = btn.getAttribute('data-screen') === id;
    btn.classList.toggle('active', match);
  });

  // Sync Mobile Drawer Nav Buttons
  document.querySelectorAll('.drawer-menu .sidebar-nav-btn').forEach(btn => {
    const match = btn.getAttribute('data-screen') === id;
    btn.classList.toggle('active', match);
  });

  // Automatically stop any AI reading when switching screens
  if (typeof stopAiSpeech === 'function') {
    stopAiSpeech();
  }

  if (id === 'home') {
    loadHomeRecentScans();
  } else if (id === 'history') {
    loadHistory();
  } else if (id === 'treatment') {
    loadCurrentTreatment();
  } else if (id === 'staff-directory') {
    loadStaffDirectory();
  } else if (id === 'consultation') {
    loadChatMessages();
    loadOryScans();
    if (typeof initAiVoiceMuteUI === 'function') initAiVoiceMuteUI();
  } else if (id === 'admin-dashboard') {
    loadAdminDashboard();
  } else if (id === 'admin-users') {
    loadAdminUsers();
  } else if (id === 'admin-diseases') {
    loadAdminDiseases();
  } else if (id === 'admin-scans-logs') {
    loadAdminScansLogs();
  } else if (id === 'admin-reports') {
    loadAdminReports();
  } else if (id === 'admin-settings') {
    showScreen('profile');
    return;
  } else if (id === 'profile') {
    const secMenuItem = document.getElementById('profileSecurityMenuItem');
    if (secMenuItem) {
      secMenuItem.style.display = (currentUser && currentUser.role === 'admin') ? 'flex' : 'none';
    }
  } else if (id === 'staff-dashboard') {
    loadStaffDashboard();
  } else if (id === 'results') {
    if (!currentScanResult || currentScanResult.treatment_source === 'manual_guide') {
      try {
        const savedScan = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('oryzatix_last_scan_result') : null;
        if (savedScan) {
          const parsedScan = JSON.parse(savedScan);
          if (parsedScan && parsedScan.treatment_source !== 'manual_guide') applyScanResult(parsedScan);
        }
      } catch (e) { }
    }
    const resultsScreen = document.getElementById('results');
    if (resultsScreen) {
      resultsScreen.classList.toggle('no-detection-result', !currentScanResult || currentScanResult.treatment_source === 'manual_guide');
    }
  } else if (id === 'login') {
    resetAuthForms();
    checkLoginLockoutState();
    fetchSecurityConfig();
  } else if (id === 'register') {
    resetAuthForms();
  }

  if (id !== 'scan' && cameraStream) {
    stopLiveCamera();
  }

  if (el) el.scrollTop = 0;
}

function toggleMobileDrawer() {
  const overlay = document.getElementById('mobileDrawerOverlay');
  const drawer = document.getElementById('mobileDrawer');
  if (drawer && overlay) {
    const isOpen = drawer.classList.contains('show');
    if (isOpen) {
      closeMobileDrawer();
    } else {
      drawer.classList.add('show');
      overlay.classList.add('show');
    }
  }
}

function closeMobileDrawer() {
  const overlay = document.getElementById('mobileDrawerOverlay');
  const drawer = document.getElementById('mobileDrawer');
  if (drawer) drawer.classList.remove('show');
  if (overlay) overlay.classList.remove('show');
}

function navigateTo(screenId) {
  showScreen(screenId);
}

/* ═══════════ PROFILE PHOTO UPLOAD LOGIC ═══════════ */
let selectedProfilePhotoFile = null;
let removeProfilePhotoFlag = false;

function handleProfilePhotoSelected(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;

  if (!file.type.startsWith('image/')) {
    const errBanner = document.getElementById('editProfileError');
    if (errBanner) {
      errBanner.textContent = 'Please select a valid image file (JPG, PNG, WEBP, etc.).';
      errBanner.classList.add('show');
    }
    event.target.value = '';
    return;
  }

  // Max 5MB
  if (file.size > 5 * 1024 * 1024) {
    const errBanner = document.getElementById('editProfileError');
    if (errBanner) {
      errBanner.textContent = 'Image file is too large. Maximum size is 5MB.';
      errBanner.classList.add('show');
    }
    event.target.value = '';
    return;
  }

  const errBanner = document.getElementById('editProfileError');
  if (errBanner) errBanner.classList.remove('show');

  selectedProfilePhotoFile = file;
  removeProfilePhotoFlag = false;

  const reader = new FileReader();
  reader.onload = function (e) {
    const previewImg = document.getElementById('editProfilePhotoImg');
    const initialsSpan = document.getElementById('editProfilePhotoInitials');
    const removeBtn = document.getElementById('btnRemoveProfilePhoto');

    if (previewImg) {
      previewImg.src = e.target.result;
      previewImg.style.display = 'block';
    }
    if (initialsSpan) initialsSpan.style.display = 'none';
    if (removeBtn) removeBtn.style.display = 'inline-flex';
  };
  reader.readAsDataURL(file);
}

function handleRemoveProfilePhoto() {
  selectedProfilePhotoFile = null;
  removeProfilePhotoFlag = true;

  const input = document.getElementById('editProfilePhotoInput');
  if (input) input.value = '';

  const previewImg = document.getElementById('editProfilePhotoImg');
  const initialsSpan = document.getElementById('editProfilePhotoInitials');
  const removeBtn = document.getElementById('btnRemoveProfilePhoto');

  if (previewImg) {
    previewImg.src = '';
    previewImg.style.display = 'none';
  }
  const initials = (currentUser && currentUser.name ? currentUser.name : 'MJ').split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase() || 'MJ';
  if (initialsSpan) {
    initialsSpan.textContent = initials;
    initialsSpan.style.display = 'block';
  }
  if (removeBtn) removeBtn.style.display = 'none';
}

/* ═══════════ MODAL HANDLERS ═══════════ */
function openModal(modalId) {
  const m = document.getElementById(modalId);
  if (m) {
    m.classList.add('show');
    if (modalId === 'modalMobileConnect') {
      renderMobileConnectQr();
    }
    if (modalId === 'modalLogoutConfirm') {
      prepareSignoutDialog();
    }
    if (modalId === 'modalEditProfile' && currentUser) {
      selectedProfilePhotoFile = null;
      removeProfilePhotoFlag = false;
      const fileInput = document.getElementById('editProfilePhotoInput');
      if (fileInput) fileInput.value = '';

      const n = document.getElementById('editName');
      const l = document.getElementById('editLocation');
      if (n) n.value = currentUser.name || '';
      if (l) l.value = currentUser.location || '';
      const phoneInput = document.getElementById('editPhone');
      if (phoneInput) phoneInput.value = currentUser.phone || '';
      const p1 = document.getElementById('editPassword');
      const p2 = document.getElementById('editPasswordConfirm');
      if (p1) p1.value = '';
      if (p2) p2.value = '';

      const dn = document.getElementById('editProfileDisplayName');
      const dr = document.getElementById('editProfileDisplayRole');
      const initials = (currentUser.name || 'MJ').split(' ').map(x => x[0]).join('').slice(0, 2).toUpperCase();

      const previewImg = document.getElementById('editProfilePhotoImg');
      const initialsSpan = document.getElementById('editProfilePhotoInitials');
      const removeBtn = document.getElementById('btnRemoveProfilePhoto');

      if (currentUser.avatar_url) {
        if (previewImg) {
          previewImg.src = currentUser.avatar_url;
          previewImg.style.display = 'block';
        }
        if (initialsSpan) initialsSpan.style.display = 'none';
        if (removeBtn) removeBtn.style.display = 'inline-flex';
      } else {
        if (previewImg) {
          previewImg.src = '';
          previewImg.style.display = 'none';
        }
        if (initialsSpan) {
          initialsSpan.textContent = initials;
          initialsSpan.style.display = 'block';
        }
        if (removeBtn) removeBtn.style.display = 'none';
      }

      if (dn) dn.textContent = currentUser.name || 'User';

      const roleLabels = {
        farmer: 'Rice Farmer',
        agri_worker: 'Agri Extension Worker',
        admin: 'Administrator',
      };
      const rLabel = roleLabels[currentUser.role] || 'User';
      const locStr = currentUser.location ? ` · ${currentUser.location}` : '';
      if (dr) dr.textContent = `${rLabel}${locStr}`;

      const err = document.getElementById('editProfileError');
      const ok = document.getElementById('editProfileSuccess');
      if (err) err.classList.remove('show');
      if (ok) ok.classList.remove('show');
    }
  }
}

function closeModal(modalId) {
  const m = document.getElementById(modalId);
  if (m) m.classList.remove('show');
}

/* ═══════════ CROP NOTIFICATIONS ═══════════ */
let cropNotifications = [];
let notificationsLoading = false;

function tableSkeletonMarkup(columns, rows = 4, label = 'Loading records...', mediaFirst = true) {
  const widths = ['72%', '54%', '84%', '64%', '78%', '48%'];
  const status = `<tr class="app-skeleton-status-row"><td colspan="${columns}"><span class="sr-only" role="status">${escapeHtml(label)}</span></td></tr>`;
  const skeletonRows = Array.from({ length: rows }, (_, row) => `
    <tr class="app-skeleton-table-row" aria-hidden="true">
      ${Array.from({ length: columns }, (_, column) => `<td>${column === 0 && mediaFirst
        ? '<span class="app-skeleton-cell-image"></span>'
        : `<span class="app-skeleton-bar" style="width:${widths[(row + column) % widths.length]};"></span>`}</td>`).join('')}
    </tr>`).join('');
  return status + skeletonRows;
}

function activitySkeletonMarkup(rows = 3, label = 'Loading recent activity...') {
  const items = Array.from({ length: rows }, () => `
    <div class="activity-row app-skeleton-activity" aria-hidden="true">
      <span class="app-skeleton-cell-image"></span>
      <span class="app-skeleton-activity-copy"><i class="app-skeleton-bar wide"></i><i class="app-skeleton-bar short"></i></span>
      <i class="app-skeleton-bar app-skeleton-activity-time"></i>
    </div>`).join('');
  return `<span class="sr-only" role="status">${escapeHtml(label)}</span>${items}`;
}

function notificationsSkeletonMarkup(rows = 4, label = 'Loading recent scans...') {
  const items = Array.from({ length: rows }, () => `
    <div class="app-skeleton-notification" aria-hidden="true">
      <span class="app-skeleton-notification-icon"></span>
      <span class="app-skeleton-notification-copy"><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></span>
      <i class="app-skeleton-bar app-skeleton-notification-time"></i>
    </div>`).join('');
  return `<span class="sr-only" role="status">${escapeHtml(label)}</span>${items}`;
}

function barangaySkeletonMarkup(rows = 3, label = 'Loading field surveillance...') {
  const cards = Array.from({ length: rows }, () => `
    <div class="app-skeleton-barangay" aria-hidden="true">
      <div class="app-skeleton-barangay-head"><span><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></span><i class="app-skeleton-bar app-skeleton-chip"></i></div>
      <div class="app-skeleton-barangay-pills"><i></i><i></i><i></i><i></i></div>
      <i class="app-skeleton-bar wide"></i>
    </div>`).join('');
  return `<span class="sr-only" role="status">${escapeHtml(label)}</span>${cards}`;
}

function meterSkeletonMarkup(rows = 5, label = 'Loading disease metrics...') {
  const items = Array.from({ length: rows }, () => `
    <div class="app-skeleton-meter" aria-hidden="true">
      <div><i class="app-skeleton-bar medium"></i><i class="app-skeleton-bar short"></i></div>
      <i class="app-skeleton-meter-track"><i></i></i>
    </div>`).join('');
  return `<span class="sr-only" role="status">${escapeHtml(label)}</span>${items}`;
}

function chartSkeletonMarkup(label = 'Loading trends...') {
  return `<span class="sr-only" role="status">${escapeHtml(label)}</span><div class="app-skeleton-chart" aria-hidden="true">${[38, 67, 50, 82, 58, 74].map(height => `<i style="height:${height}%;"></i>`).join('')}</div>`;
}

function setDataSkeleton(element, markup) {
  if (!element) return;
  element.setAttribute('aria-busy', 'true');
  element.innerHTML = markup;
}

function setTextSkeleton(element, width = '42px', label = 'Loading data...') {
  setDataSkeleton(element, `<span class="sr-only" role="status">${escapeHtml(label)}</span><span class="app-skeleton-bar app-skeleton-value" style="width:${width};" aria-hidden="true"></span>`);
}

function setLoadedText(element, value) {
  if (!element) return;
  clearDataSkeleton(element);
  element.textContent = String(value);
}

function clearDataSkeleton(element) {
  element?.removeAttribute('aria-busy');
}

function notificationStorageKey() {
  const userKey = currentUser && (currentUser.id || currentUser.email || currentUser.role);
  return 'oryzatix_seen_notifications_' + String(userKey || 'guest');
}

function getSeenNotificationIds() {
  try {
    const saved = JSON.parse(localStorage.getItem(notificationStorageKey()) || '[]');
    return new Set(Array.isArray(saved) ? saved.map(String) : []);
  } catch (e) {
    return new Set();
  }
}

function getNotificationId(scan) {
  if (scan.isAdvisory) return 'advisory|' + scan.id + '|' + scan.advisory;
  return String(scan.id || [scan.created_at || scan.dateLabel || '', scan.disease_name || scan.disease || 'Rice leaf'].join('|'));
}

function setNotificationIndicator() {
  const dot = document.getElementById('topbarNotificationDot');
  const count = document.getElementById('notificationsUnreadCount');
  clearDataSkeleton(count);
  if (!dot) return;
  const seen = getSeenNotificationIds();
  const unread = cropNotifications.filter(scan => !seen.has(getNotificationId(scan))).length;
  dot.style.display = unread ? 'block' : 'none';
  const button = document.getElementById('topbarNotificationsButton');
  if (button) {
    button.setAttribute('aria-label', unread ? `Open notifications, ${unread} unread` : 'Open notifications');
    button.title = unread ? `Notifications (${unread} unread)` : 'Notifications';
  }
  if (count) count.textContent = unread ? `${unread} unread` : 'You’re all caught up';
}

function flattenHistoryScans(groups) {
  const scans = [];
  Object.entries(groups || {}).forEach(([dateLabel, entries]) => {
    (entries || []).forEach(scan => scans.push({ ...scan, dateLabel }));
  });
  return scans;
}

async function loadNotifications(showLoading = false) {
  const list = document.getElementById('notificationsList');
  const count = document.getElementById('notificationsUnreadCount');
  if (!currentUser) {
    cropNotifications = [];
    if (list) {
      list.innerHTML = '<div class="notifications-empty">Sign in to view crop notifications.</div>';
      clearDataSkeleton(list);
      list.setAttribute('aria-busy', 'false');
    }
    if (count) count.textContent = 'Sign in to view updates';
    setNotificationIndicator();
    return;
  }
  if (notificationsLoading) return;
  notificationsLoading = true;
  if (list) {
    list.setAttribute('aria-busy', 'true');
    if (showLoading) list.innerHTML = notificationsSkeletonMarkup();
  }
  if (showLoading && count) {
    count.setAttribute('aria-busy', 'true');
    count.innerHTML = '<span class="sr-only" role="status">Checking for notification updates...</span><span class="app-skeleton-bar app-skeleton-unread" aria-hidden="true"></span>';
  }

  try {
    await ensureCsrfCookie();
    const role = currentUser.role;
    const endpoint = role === 'admin' ? '/admin/overview' : (role === 'agri_worker' ? '/staff/overview' : '/rice-detector/history');
    const response = await fetch(apiUrl(endpoint), { credentials: 'include', headers: authHeaders() });
    const payload = await response.json();
    if (!response.ok || !payload || !payload.success) throw new Error('Unable to load crop notifications.');

    if (role === 'farmer') {
      cropNotifications = flattenHistoryScans(payload.scans).flatMap(scan => {
        const events = [{ ...scan, eventTime: Date.parse(scan.created_at_raw) || 0 }];
        if (scan.advisory) {
          const issued = scan.advisory.match(/ on ([^\]]+)\]:/);
          events.push({ ...scan, isAdvisory: true, time_ago: issued?.[1],
            eventTime: Date.parse(issued?.[1]) || events[0].eventTime });
        }
        return events;
      }).sort((a, b) => b.eventTime - a.eventTime || Number(Boolean(b.isAdvisory)) - Number(Boolean(a.isAdvisory)));
    } else {
      const data = payload.data || {};
      cropNotifications = (data.recent_scans || []).map(scan => ({
        ...scan,
        disease: scan.disease_name || scan.disease || 'Rice leaf',
      }));
    }
    cropNotifications = cropNotifications.slice(0, 20);
    renderNotifications();
  } catch (error) {
    if (list) list.innerHTML = '<div class="notifications-empty notifications-error">Could not load notifications. Check your connection and try again.</div>';
    clearDataSkeleton(count);
    if (count) count.textContent = 'Updates unavailable';
  } finally {
    notificationsLoading = false;
    if (list) list.setAttribute('aria-busy', 'false');
    clearDataSkeleton(list);
  }
}

function renderNotifications() {
  const list = document.getElementById('notificationsList');
  if (!list) return;
  list.replaceChildren();
  const seen = getSeenNotificationIds();
  if (!cropNotifications.length) {
    list.innerHTML = '<div class="notifications-empty">No recent scans to show yet.</div>';
    setNotificationIndicator();
    return;
  }

  cropNotifications.forEach(scan => {
    const disease = scan.disease_name || scan.disease || 'Rice leaf';
    const healthy = scan.severity === 'healthy' || /^healthy(?:\s|$)/i.test(disease);
    const id = getNotificationId(scan);
    const unread = !seen.has(id);
    const canOpenScan = Boolean(scan.id) && (currentUser.role === 'admin' || currentUser.role === 'farmer');
    const item = document.createElement(canOpenScan ? 'button' : 'div');
    if (canOpenScan) item.type = 'button';
    item.className = `notification-item${unread ? ' is-unread' : ''}${canOpenScan ? ' is-actionable' : ''}${scan.isAdvisory ? ' is-advisory' : ''}`;

    // Leaf photo with a small status mark (advice from staff gets a message mark instead).
    const photo = document.createElement('span');
    photo.className = 'notification-photo';
    photo.setAttribute('aria-hidden', 'true');
    if (scan.image_url) {
      const img = document.createElement('img');
      img.src = scan.image_url;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => img.remove(), { once: true });
      photo.appendChild(img);
    }
    const mark = document.createElement('span');
    mark.className = `notification-status ${scan.isAdvisory ? 'is-advice' : healthy ? 'is-healthy' : 'is-diseased'}`;
    mark.textContent = scan.isAdvisory ? '✉' : healthy ? '✓' : '!';
    photo.appendChild(mark);

    const details = document.createElement('span');
    details.className = 'notification-details';
    const title = document.createElement('strong');
    title.textContent = scan.isAdvisory ? 'Advice from staff · ' + disease : (healthy ? 'Healthy leaf' : disease);
    const meta = document.createElement('span');
    meta.className = 'notification-meta';
    if (scan.isAdvisory) {
      meta.textContent = String(scan.advisory || '').replace(/^\[[^\]]*\]:\s*/, '');
    } else {
      const { key, label } = recordSeverity(scan);
      const severity = document.createElement('b');
      severity.className = `notification-sev ${key}`;
      severity.textContent = healthy ? 'No disease found' : (key === 'unassessed' ? 'Severity not assessed' : label + ' severity');
      const extra = [];
      if (currentUser.role !== 'farmer' && scan.farmer_name) extra.push(scan.farmer_name);
      const confidence = Number(scan.confidence);
      if (Number.isFinite(confidence) && confidence > 0) extra.push(Math.round(confidence) + '% sure');
      meta.append(severity, ...(extra.length ? [document.createTextNode(' · ' + extra.join(' · '))] : []));
    }
    details.append(title, meta);

    const side = document.createElement('span');
    side.className = 'notification-side';
    const time = document.createElement('span');
    time.className = 'notification-time';
    time.textContent = scan.time_ago || scan.created_at || scan.dateLabel || 'Recent scan';
    side.appendChild(time);
    if (unread) {
      const dot = document.createElement('span');
      dot.className = 'notification-dot';
      dot.setAttribute('aria-hidden', 'true');
      side.appendChild(dot);
    }
    item.append(photo, details, side);
    item.setAttribute('aria-label', `${unread ? 'Unread: ' : ''}${title.textContent}. ${meta.textContent}. ${time.textContent}`);

    if (scan.id && currentUser.role === 'admin' && typeof openAdminScanPreview === 'function') {
      item.addEventListener('click', () => {
        closeModal('modalNotifications');
        openAdminScanPreview(scan.id);
      });
    } else if (scan.id && currentUser.role === 'farmer' && typeof viewHistoryScanDetail === 'function') {
      item.addEventListener('click', () => {
        closeModal('modalNotifications');
        applyScanResult(scan);
        navigateTo('results');
      });
    }
    list.appendChild(item);
  });
  setNotificationIndicator();
}

function openNotifications() {
  openModal('modalNotifications');
  loadNotifications(true);
}

function markNotificationsRead() {
  try {
    localStorage.setItem(notificationStorageKey(), JSON.stringify(cropNotifications.map(getNotificationId).slice(0, 100)));
  } catch (e) { }
  renderNotifications();
}

function refreshNotificationIndicator() {
  if (currentUser && !isGuestMode()) loadNotifications(false);
}

function openResultImagePreview() {
  const source = document.querySelector('#resultImageCard img.result-uploaded-img');
  const modal = document.getElementById('modalResultImagePreview');
  const preview = document.getElementById('resultImagePreview');
  const title = document.getElementById('resultImagePreviewTitle');
  if (!source || !source.src || !modal || !preview) return;

  preview.src = source.src;
  preview.alt = source.alt || 'Detection image preview';
  if (title) title.textContent = ((currentScanResult && currentScanResult.disease) || 'Detection') + ' Image';
  modal.classList.add('show');

  const closeButton = document.getElementById('resultImagePreviewClose');
  if (closeButton) closeButton.focus();
}

/* ═══════════ TOPBAR USER PROFILE & SETTINGS DROPDOWN ═══════════ */
function toggleTopbarUserDropdown(e) {
  if (e) {
    e.stopPropagation();
    e.preventDefault();
  }
  const dd = document.getElementById('topbarUserDropdown');
  const btn = document.getElementById('topbarUserBtn');
  if (!dd) return;

  const isCurrentlyOpen = dd.style.display === 'block';
  if (isCurrentlyOpen) {
    dd.style.display = 'none';
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      btn.classList.remove('active');
    }
  } else {
    dd.style.display = 'block';
    if (btn) {
      btn.setAttribute('aria-expanded', 'true');
      btn.classList.add('active');
    }
  }
}

function closeTopbarUserDropdown() {
  const dd = document.getElementById('topbarUserDropdown');
  const btn = document.getElementById('topbarUserBtn');
  if (dd) dd.style.display = 'none';
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('active');
  }
}

// Close modals when clicking backdrop, or close topbar dropdown on outside click
window.addEventListener('click', function (e) {
  if (e.target.classList && e.target.classList.contains('modal-backdrop')) {
    e.target.classList.remove('show');
  }
  const userMenuWrap = document.getElementById('topbarUserMenuWrap');
  if (userMenuWrap && !userMenuWrap.contains(e.target)) {
    closeTopbarUserDropdown();
  }
});

// Close modals and dropdowns on Escape key
window.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-backdrop.show').forEach(m => m.classList.remove('show'));
    closeTopbarUserDropdown();
    closeMobileDrawer();
  }
});

/* ═══════════ AUTHENTICATION ═══════════ */
function navigateAfterAuth() {
  if (!currentUser) {
    showScreen('login');
    return;
  }
  if (currentUser.role === 'admin') {
    showScreen('admin-dashboard');
  } else if (currentUser.role === 'agri_worker') {
    showScreen('staff-dashboard');
  } else {
    showScreen('home');
  }
}

function continueAsGuest() {
  try {
    localStorage.setItem('oryzatix_guest_mode', 'true');
  } catch (_) {
    showLoginError('Guest mode needs browser storage enabled on this device.', 4000);
    return;
  }

  setAuthToken(null);
  currentUser = guestUserProfile();
  closeServerSessionForGuest();
  try {
    sessionStorage.setItem('oryzatix_is_logged_in', 'true');
    sessionStorage.removeItem('oryzatix_active_auth_screen');
  } catch (_) {}
  applyUserToUI();
  navigateAfterAuth();
}

function closeServerSessionForGuest() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  ensureCsrfCookie().then(() => fetch(apiUrl('/auth/logout'), {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })).catch(() => {});
}

async function checkAuthAndProceed() {
  const urlParams = new URLSearchParams(window.location.search);
  const paramToken = urlParams.get('auth_token');
  const isGoogleParam = urlParams.get('google_login') === '1';

  if (paramToken) {
    setAuthToken(paramToken);
    try {
      sessionStorage.setItem('oryzatix_is_logged_in', 'true');
    } catch (e) { }
    // Clean URL query string without page reload
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (e) { }
  }

  const isSessionLoggedIn = (typeof sessionStorage !== 'undefined') && sessionStorage.getItem('oryzatix_is_logged_in') === 'true';
  const isGoogleCallback = isGoogleParam || !!(window.INITIAL_AUTH && window.INITIAL_AUTH.googleLoginSuccess);
  const savedScreen = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('oryzatix_active_screen') : null;
  const savedAuthScreen = (typeof sessionStorage !== 'undefined') ? sessionStorage.getItem('oryzatix_active_auth_screen') : null;

  if (isGuestMode() && !paramToken && !isGoogleCallback) {
    setAuthToken(null);
    currentUser = guestUserProfile();
    closeServerSessionForGuest();
    try { sessionStorage.setItem('oryzatix_is_logged_in', 'true'); } catch (_) {}
    applyUserToUI();
    if (savedScreen && !AUTH_SCREENS.includes(savedScreen) && document.getElementById(savedScreen)) {
      showScreen(savedScreen);
    } else {
      navigateAfterAuth();
    }
    return;
  }

  // A server cookie alone must not restore a closed browser or PWA session.
  // Reloads keep sessionStorage, while closing the tab/app clears it.
  const canRestoreInitialAuth = isSessionLoggedIn || !!paramToken || isGoogleCallback;

  // 1. If user is pre-rendered in INITIAL_AUTH or returning from Google login
  if (window.INITIAL_AUTH && window.INITIAL_AUTH.user && canRestoreInitialAuth) {
    try {
      sessionStorage.setItem('oryzatix_is_logged_in', 'true');
    } catch (e) { }
    currentUser = window.INITIAL_AUTH.user;
    try { localStorage.removeItem('oryzatix_guest_mode'); } catch (_) {}
    if (window.INITIAL_AUTH.token) {
      setAuthToken(window.INITIAL_AUTH.token);
    }
    applyUserToUI();

    if (savedScreen && !AUTH_SCREENS.includes(savedScreen) && document.getElementById(savedScreen)) {
      showScreen(savedScreen);
    } else {
      navigateAfterAuth();
    }
    return;
  }

  // 2. If token exists (from URL param or storage), fetch user info directly
  const activeToken = getAuthToken() || paramToken;
  if (activeToken || isSessionLoggedIn || isGoogleCallback) {
    if (activeToken) {
      setAuthToken(activeToken);
    }
    try {
      const res = await fetch(apiUrl('/auth/user'), {
        credentials: 'include',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (res.ok && data && data.success && data.user) {
        try {
          sessionStorage.setItem('oryzatix_is_logged_in', 'true');
        } catch (e) { }
        currentUser = data.user;
        try { localStorage.removeItem('oryzatix_guest_mode'); } catch (_) {}
        applyUserToUI();
        if (savedScreen && !AUTH_SCREENS.includes(savedScreen) && document.getElementById(savedScreen)) {
          showScreen(savedScreen);
        } else {
          navigateAfterAuth();
        }
        return;
      }
    } catch (e) {
      console.warn('Auth token verification error:', e);
    }
  }

  // 3. User is NOT in an active session or is on an auth screen (login, register, forgot-password)
  setAuthToken(null);
  currentUser = null;
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem('oryzatix_is_logged_in');
    sessionStorage.removeItem('oryzatix_active_screen');
    sessionStorage.removeItem('oryzatix_last_scan_result');
  }
  resetAuthForms();
  const targetAuthScreen = (savedAuthScreen && AUTH_SCREENS.includes(savedAuthScreen) && document.getElementById(savedAuthScreen))
    ? savedAuthScreen
    : 'login';
  showScreen(targetAuthScreen);
}

function setUserAvatarImage(container, imageUrl, fallbackInitials) {
  const image = document.createElement('img');
  image.alt = '';
  image.decoding = 'async';
  image.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;';
  image.addEventListener('error', () => {
    if (!container.contains(image)) return;
    const fallback = document.createElement('span');
    fallback.textContent = fallbackInitials;
    container.replaceChildren(fallback);
  }, { once: true });
  container.replaceChildren(image);
  image.src = imageUrl;
}

function applyUserToUI() {
  if (!currentUser) return;
  const u = currentUser;
  document.querySelector('.web-app-shell').dataset.userRole = u.role || '';
  const uname = document.getElementById('homeUserName');
  if (uname) uname.textContent = u.name || 'Mang Juan';
  const pname = document.getElementById('profileName');
  if (pname) pname.textContent = u.name || 'Mang Juan';

  const roleMap = {
    farmer: { en: 'Rice Farmer', tl: 'Magsasaka ng Palay' },
    agri_worker: { en: 'Agri Extension Worker', tl: 'Agri Extension Worker' },
    admin: { en: 'Administrator', tl: 'Administrator' },
  };
  const roleObj = isGuestMode()
    ? { en: 'Guest', tl: 'Bisita' }
    : (roleMap[u.role] || { en: 'Rice Farmer', tl: 'Magsasaka ng Palay' });
  const loc = u.location ? ' · ' + u.location : ' · Roxas, Oriental Mindoro';

  const psub = document.getElementById('profileSubtitle');
  if (psub) psub.textContent = roleObj.en + loc;

  const initials = (u.name || 'MJ').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  const avatar = document.getElementById('profileAvatar');
  if (avatar) {
    if (u.avatar_url) {
      setUserAvatarImage(avatar, u.avatar_url, initials);
    } else {
      avatar.textContent = initials;
    }
  }

  // Topbar user trigger avatar & meta
  const topbarUserAvatarImg = document.getElementById('topbarUserAvatarImg');
  const topbarUserAvatarInitials = document.getElementById('topbarUserAvatarInitials');
  if (topbarUserAvatarImg && topbarUserAvatarInitials) {
    if (u.avatar_url) {
      topbarUserAvatarImg.onerror = () => {
        topbarUserAvatarImg.onerror = null;
        topbarUserAvatarImg.src = '';
        topbarUserAvatarImg.style.display = 'none';
        topbarUserAvatarInitials.textContent = initials;
        topbarUserAvatarInitials.style.display = 'block';
      };
      topbarUserAvatarImg.src = u.avatar_url;
      topbarUserAvatarImg.style.display = 'block';
      topbarUserAvatarInitials.style.display = 'none';
    } else {
      topbarUserAvatarImg.onerror = null;
      topbarUserAvatarImg.src = '';
      topbarUserAvatarImg.style.display = 'none';
      topbarUserAvatarInitials.textContent = initials;
      topbarUserAvatarInitials.style.display = 'block';
    }
  }
  const topbarUserName = document.getElementById('topbarUserName');
  if (topbarUserName) topbarUserName.textContent = u.name || 'Mang Juan';
  const topbarUserRole = document.getElementById('topbarUserRole');
  if (topbarUserRole) {
    topbarUserRole.setAttribute('data-en', roleObj.en);
    topbarUserRole.setAttribute('data-tl', roleObj.tl);
    const curLang = (document.getElementById('uiLanguage') || {}).value || 'english';
    topbarUserRole.textContent = curLang === 'english' ? roleObj.en : roleObj.tl;
  }

  // Topbar dropdown user card details
  const dropdownAvatar = document.getElementById('dropdownAvatar');
  if (dropdownAvatar) {
    if (u.avatar_url) {
      setUserAvatarImage(dropdownAvatar, u.avatar_url, initials);
    } else {
      dropdownAvatar.textContent = initials;
    }
  }
  const dropdownUserName = document.getElementById('dropdownUserName');
  if (dropdownUserName) dropdownUserName.textContent = u.name || 'Mang Juan';
  const dropdownUserEmail = document.getElementById('dropdownUserEmail');
  if (dropdownUserEmail) dropdownUserEmail.textContent = u.email || 'user@oryzatix.ph';
  const dropdownUserRoleBadge = document.getElementById('dropdownUserRoleBadge');
  if (dropdownUserRoleBadge) dropdownUserRoleBadge.textContent = roleObj.en;
  const dropdownLocationText = document.getElementById('dropdownLocationText');
  if (dropdownLocationText) dropdownLocationText.textContent = u.location || 'Roxas, Oriental Mindoro';

  // Edit profile display preview sync
  const editProfileDisplayName = document.getElementById('editProfileDisplayName');
  if (editProfileDisplayName) editProfileDisplayName.textContent = u.name || 'User';
  const editProfileDisplayRole = document.getElementById('editProfileDisplayRole');
  if (editProfileDisplayRole) editProfileDisplayRole.textContent = roleObj.en + (u.location ? ' · ' + u.location : ' · Roxas, Oriental Mindoro');
  const editProfilePhotoImg = document.getElementById('editProfilePhotoImg');
  const editProfilePhotoInitials = document.getElementById('editProfilePhotoInitials');
  const btnRemoveProfilePhoto = document.getElementById('btnRemoveProfilePhoto');
  if (editProfilePhotoImg && editProfilePhotoInitials) {
    if (u.avatar_url) {
      editProfilePhotoImg.onerror = () => {
        editProfilePhotoImg.style.display = 'none';
        editProfilePhotoInitials.textContent = initials;
        editProfilePhotoInitials.style.display = 'block';
      };
      editProfilePhotoImg.src = u.avatar_url;
      editProfilePhotoImg.style.display = 'block';
      editProfilePhotoInitials.style.display = 'none';
      if (btnRemoveProfilePhoto) btnRemoveProfilePhoto.style.display = 'inline-flex';
    } else {
      editProfilePhotoImg.onerror = null;
      editProfilePhotoImg.src = '';
      editProfilePhotoImg.style.display = 'none';
      editProfilePhotoInitials.textContent = initials;
      editProfilePhotoInitials.style.display = 'block';
      if (btnRemoveProfilePhoto) btnRemoveProfilePhoto.style.display = 'none';
    }
  }

  const sbAvatar = document.getElementById('sidebarUserAvatar');
  if (sbAvatar) {
    if (u.avatar_url) {
      setUserAvatarImage(sbAvatar, u.avatar_url, initials);
    } else {
      sbAvatar.textContent = initials;
    }
  }
  const sbName = document.getElementById('sidebarUserName');
  if (sbName) sbName.textContent = u.name || 'User';
  const sbRole = document.getElementById('sidebarUserRole');
  if (sbRole) {
    sbRole.setAttribute('data-en', roleObj.en);
    sbRole.setAttribute('data-tl', roleObj.tl);
    const curLang = (document.getElementById('uiLanguage') || {}).value || 'english';
    sbRole.textContent = curLang === 'english' ? roleObj.en : roleObj.tl;
  }

  const farmerHomeBtn = document.getElementById('sidebarFarmerHomeBtn');
  const adminHomeBtn = document.getElementById('sidebarAdminHomeBtn');
  const staffHomeBtn = document.getElementById('sidebarStaffHomeBtn');

  if (u.role === 'agri_worker') {
    if (farmerHomeBtn) farmerHomeBtn.style.display = 'none';
    if (adminHomeBtn) adminHomeBtn.style.display = 'none';
    if (staffHomeBtn) staffHomeBtn.style.display = 'flex';
  } else if (u.role === 'admin') {
    if (farmerHomeBtn) farmerHomeBtn.style.display = 'none';
    if (adminHomeBtn) adminHomeBtn.style.display = 'flex';
    if (staffHomeBtn) staffHomeBtn.style.display = 'none';
  } else {
    if (farmerHomeBtn) farmerHomeBtn.style.display = 'flex';
    if (adminHomeBtn) adminHomeBtn.style.display = 'none';
    if (staffHomeBtn) staffHomeBtn.style.display = 'none';
  }

  const drawerFarmerHomeBtn = document.getElementById('drawerFarmerHomeBtn');
  const drawerAdminHomeBtn = document.getElementById('drawerAdminHomeBtn');
  const drawerStaffHomeBtn = document.getElementById('drawerStaffHomeBtn');

  if (u.role === 'agri_worker') {
    if (drawerFarmerHomeBtn) drawerFarmerHomeBtn.style.display = 'none';
    if (drawerAdminHomeBtn) drawerAdminHomeBtn.style.display = 'none';
    if (drawerStaffHomeBtn) drawerStaffHomeBtn.style.display = 'flex';
  } else if (u.role === 'admin') {
    if (drawerFarmerHomeBtn) drawerFarmerHomeBtn.style.display = 'none';
    if (drawerAdminHomeBtn) drawerAdminHomeBtn.style.display = 'flex';
    if (drawerStaffHomeBtn) drawerStaffHomeBtn.style.display = 'none';
  } else {
    if (drawerFarmerHomeBtn) drawerFarmerHomeBtn.style.display = 'flex';
    if (drawerAdminHomeBtn) drawerAdminHomeBtn.style.display = 'none';
    if (drawerStaffHomeBtn) drawerStaffHomeBtn.style.display = 'none';
  }

  // Farmers get a directory of extension staff to contact.
  ['sidebarStaffDirectoryBtn', 'drawerStaffDirectoryBtn'].forEach(btnId => {
    const btn = document.getElementById(btnId);
    if (btn) btn.style.display = u.role === 'farmer' ? 'flex' : 'none';
  });

  const adminGroup = document.getElementById('sidebarAdminGroup');
  if (adminGroup) {
    adminGroup.style.display = (u.role === 'admin') ? 'block' : 'none';
  }

  const drawerAdminGroup = document.getElementById('drawerAdminGroup');
  if (drawerAdminGroup) {
    drawerAdminGroup.style.display = (u.role === 'admin') ? 'block' : 'none';
  }

  const secMenuItem = document.getElementById('profileSecurityMenuItem');
  if (secMenuItem) {
    secMenuItem.style.display = (u.role === 'admin') ? 'flex' : 'none';
  }

  // Mobile Bottom Nav Sync
  const mobHomeBtn = document.querySelector('.mobile-bottom-nav .mobile-nav-btn[data-screen="home"], .mobile-bottom-nav .mobile-nav-btn[data-screen="staff-dashboard"], .mobile-bottom-nav .mobile-nav-btn[data-screen="admin-dashboard"]');
  if (mobHomeBtn) {
    if (u.role === 'admin') {
      mobHomeBtn.setAttribute('data-screen', 'admin-dashboard');
      mobHomeBtn.setAttribute('onclick', "showScreen('admin-dashboard');");
    } else if (u.role === 'agri_worker') {
      mobHomeBtn.setAttribute('data-screen', 'staff-dashboard');
      mobHomeBtn.setAttribute('onclick', "showScreen('staff-dashboard');");
    } else {
      mobHomeBtn.setAttribute('data-screen', 'home');
      mobHomeBtn.setAttribute('onclick', "showScreen('home');");
    }
  }

  const mobDiseaseInfoBtn = document.getElementById('mobileDiseaseInfoNav');
  if (mobDiseaseInfoBtn) {
    const diseaseInfoScreen = u.role === 'admin' ? 'admin-diseases' : 'treatment';
    mobDiseaseInfoBtn.setAttribute('data-screen', diseaseInfoScreen);
    mobDiseaseInfoBtn.setAttribute('onclick', `showScreen('${diseaseInfoScreen}');`);
  }

  refreshNotificationIndicator();
}

function isValidGmail(email) {
  if (!email) return false;
  return /^[a-zA-Z0-9._%+-]+@gmail\.com$/i.test(email.trim());
}

let currentGoogleAuthMode = 'login';

/* ═══════════ GOOGLE / GMAIL 1-TAP AUTHENTICATION ═══════════ */
function handleGoogleCredentialResponse(response) {
  if (response && response.credential) {
    executeGoogleLogin('', '', response.credential);
  }
}

function initGoogleIdentityServices() {
  const meta = document.querySelector('meta[name="google-signin-client_id"]');
  const clientId = meta ? meta.getAttribute('content') : '';
  if (window.google && window.google.accounts && window.google.accounts.id && clientId) {
    try {
      google.accounts.id.initialize({
        client_id: clientId,
        callback: handleGoogleCredentialResponse,
        auto_select: false,
      });

      const btnWrapper = document.getElementById('googleOfficialBtnWrapper');
      if (btnWrapper) {
        google.accounts.id.renderButton(btnWrapper, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text: 'signin_with',
          logo_alignment: 'left',
          width: 320,
        });
      }
    } catch (e) {
      console.warn('Google Identity Services notice:', e);
    }
  }
}

async function openGoogleAuthModal(mode = 'login') {
  currentGoogleAuthMode = mode || 'login';
  const err = document.getElementById('googleAuthError');
  if (err) { err.classList.remove('show'); err.textContent = ''; }

  const meta = document.querySelector('meta[name="google-signin-client_id"]');
  const clientId = meta ? meta.getAttribute('content') : '';

  // If official Google Client ID is configured and Google SDK is loaded, render button and trigger native prompt
  if (window.google && window.google.accounts && window.google.accounts.id && clientId) {
    try {
      google.accounts.id.initialize({
        client_id: clientId,
        callback: handleGoogleCredentialResponse,
        auto_select: false,
      });

      const btnWrapper = document.getElementById('googleOfficialBtnWrapper');
      if (btnWrapper) {
        btnWrapper.innerHTML = '';
        google.accounts.id.renderButton(btnWrapper, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text: currentGoogleAuthMode === 'register' ? 'signup_with' : 'signin_with',
          logo_alignment: 'left',
          width: 320,
        });
      }

      google.accounts.id.prompt();
    } catch (e) { }
  }

  openModal('modalGoogleAuth');
}

async function executeGoogleLogin(email, name, idToken) {
  const errBanner = document.getElementById('googleAuthError');
  if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }

  try {
    await ensureCsrfCookie();
    const res = await fetch(apiUrl('/auth/google-login'), {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email, name, id_token: idToken, mode: currentGoogleAuthMode, terms_accepted: document.getElementById('regTerms')?.checked === true }),
    });

    let data = {};
    try {
      data = await res.json();
    } catch (parseError) {
      console.warn('Rice scan API returned a non-JSON response.', parseError);
    }

    if (res.ok && data && data.success) {
      if (currentGoogleAuthMode === 'register' || data.requires_login) {
        try { localStorage.removeItem('oryzatix_guest_mode'); } catch (_) {}
        currentUser = null;
        setAuthToken(null);
        try { sessionStorage.removeItem('oryzatix_is_logged_in'); } catch (_) {}
        closeModal('modalGoogleAuth');
        resetAuthForms();
        showScreen('login');
        showLoginSuccess(data.message || 'Account has been created successfully! Please sign in with Continue with Google.', 3000);
        return;
      }

      currentUser = data.user;
      try { localStorage.removeItem('oryzatix_guest_mode'); } catch (_) {}
      if (data.token) setAuthToken(data.token);
      try {
        sessionStorage.setItem('oryzatix_is_logged_in', 'true');
      } catch (e) { }
      applyUserToUI();
      closeModal('modalGoogleAuth');
      resetAuthForms();
      navigateAfterAuth();
    } else {
      let msg = (data && data.message) ? data.message : 'Walang account na nakarehistro para sa Google account na ito. Mangyaring magrehistro muna.';
      if (errBanner) {
        errBanner.textContent = msg;
        errBanner.classList.add('show');
      }
    }
  } catch (err) {
    console.error('Google Sign-in error:', err);
    if (errBanner) {
      errBanner.textContent = 'Hindi makakonekta sa server. Pakisuri ang koneksyon.';
      errBanner.classList.add('show');
    }
  }
}

function handleCustomGoogleLogin(e) {
  if (e) e.preventDefault();
  const input = document.getElementById('googleCustomEmail');
  const email = (input ? input.value : '').trim().toLowerCase();
  const errBanner = document.getElementById('googleAuthError');

  if (!email || !isValidGmail(email)) {
    if (errBanner) {
      errBanner.textContent = 'Pakilagay ang inyong valid na Gmail address (@gmail.com).';
      errBanner.classList.add('show');
    }
    return;
  }

  executeGoogleLogin(email, '');
}

/* ═══════════ FORGOT PASSWORD & OTP HANDLERS ═══════════ */
async function handleSendOtp(e) {
  if (e) e.preventDefault();
  const emailInput = document.getElementById('forgotEmail');
  const email = (emailInput ? emailInput.value : '').trim().toLowerCase();
  const btn = document.getElementById('btnSendOtp');
  const errBanner = document.getElementById('forgotError');
  const okBanner = document.getElementById('forgotSuccess');

  if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }
  if (okBanner) { okBanner.classList.remove('show'); okBanner.textContent = ''; }

  if (!email || !isValidGmail(email)) {
    if (errBanner) {
      errBanner.textContent = 'Please enter a valid email address.';
      errBanner.classList.add('show');
    }
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Sending Verification Code...'; }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 75000);
  try {
    await ensureCsrfCookie(false, controller.signal);
    const res = await fetch(apiUrl('/auth/forgot-password'), {
      signal: controller.signal,
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email }),
    });

    const data = await res.json();

    if (res.ok && data && data.success) {
      const step1 = document.getElementById('forgotStep1');
      const step2 = document.getElementById('forgotStep2');
      const sentText = document.getElementById('forgotSentEmailText');
      if (step1) step1.style.display = 'none';
      if (step2) step2.style.display = 'block';
      if (sentText) sentText.textContent = email;

      const otpField = document.getElementById('forgotOtp');
      if (otpField) {
        otpField.value = '';
        otpField.focus();
      }

      if (okBanner) {
        okBanner.textContent = data.message || 'A 6-digit verification code has been sent to your email!';
        okBanner.classList.add('show');
      }
    } else {
      let msg = (data && data.message) ? data.message : 'Unable to process request. Please check your email address.';
      if (errBanner) {
        errBanner.textContent = msg;
        errBanner.classList.add('show');
      }
    }
  } catch (err) {
    console.error('Send OTP error:', err);
    if (errBanner) {
      errBanner.textContent = controller.signal.aborted
        ? 'The request timed out. Check your inbox and spam folder before requesting another code.'
        : 'Cannot connect to the server. Please check your connection.';
      errBanner.classList.add('show');
    }
  } finally {
    clearTimeout(timeout);
    if (btn) { btn.disabled = false; btn.textContent = 'Send Verification Code'; }
  }
}

async function handleResetPassword(e) {
  if (e) e.preventDefault();
  const emailInput = document.getElementById('forgotEmail');
  const email = (emailInput ? emailInput.value : '').trim().toLowerCase();
  const token = (document.getElementById('forgotOtp') || {}).value || '';
  const password = (document.getElementById('forgotNewPassword') || {}).value || '';
  const password_confirmation = (document.getElementById('forgotNewPasswordConfirm') || {}).value || '';

  const btn = document.getElementById('btnResetPassword');
  const errBanner = document.getElementById('forgotError');
  const okBanner = document.getElementById('forgotSuccess');

  if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }
  if (okBanner) { okBanner.classList.remove('show'); okBanner.textContent = ''; }

  if (!token || token.length !== 6) {
    if (errBanner) {
      errBanner.textContent = 'Please enter the 6-digit verification code from your email.';
      errBanner.classList.add('show');
    }
    return;
  }

  if (!password || password.length < 6) {
    if (errBanner) {
      errBanner.textContent = 'New password must be at least 6 characters.';
      errBanner.classList.add('show');
    }
    return;
  }

  if (password !== password_confirmation) {
    if (errBanner) {
      errBanner.textContent = 'New password and confirm password do not match.';
      errBanner.classList.add('show');
    }
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Resetting Password...'; }

  try {
    await ensureCsrfCookie();
    const res = await fetch(apiUrl('/auth/reset-password'), {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email, token, password, password_confirmation }),
    });

    const data = await res.json();

    if (res.ok && data && data.success) {
      clearLoginLockoutUI();
      try { localStorage.removeItem('oryzatix_guest_mode'); } catch (_) {}
      currentUser = data.user;
      setAuthToken(data.token);
      try { sessionStorage.setItem('oryzatix_is_logged_in', 'true'); } catch (_) {}
      applyUserToUI();
      resetAuthForms();
      navigateAfterAuth();
    } else {
      let msg = (data && data.message) ? data.message : 'Invalid or expired verification code. Please try again.';
      if (errBanner) {
        errBanner.textContent = msg;
        errBanner.classList.add('show');
      }
    }
  } catch (err) {
    console.error('Reset password error:', err);
    if (errBanner) {
      errBanner.textContent = 'Cannot connect to the server. Please check your connection.';
      errBanner.classList.add('show');
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Reset Password & Sign In'; }
  }
}

function handleResendOtp() {
  handleSendOtp();
}

function changeForgotEmail() {
  const step1 = document.getElementById('forgotStep1');
  const step2 = document.getElementById('forgotStep2');
  if (step1) step1.style.display = 'block';
  if (step2) step2.style.display = 'none';
  const errBanner = document.getElementById('forgotError');
  const okBanner = document.getElementById('forgotSuccess');
  if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }
  if (okBanner) { okBanner.classList.remove('show'); okBanner.textContent = ''; }
}

let loginLockoutInterval = null;
let currentSecurityConfig = { max_login_attempts: 3, lockout_duration_seconds: 30 };

async function fetchSecurityConfig() {
  try {
    const res = await fetch(apiUrl('/auth/security-config'), {
      headers: authHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data.success) {
        currentSecurityConfig = {
          max_login_attempts: data.max_login_attempts || 3,
          lockout_duration_seconds: data.lockout_duration_seconds || 30,
        };
        if (data.is_locked && data.remaining_seconds > 0) {
          startLoginLockoutTimer(data.remaining_seconds, data.lockout_duration_seconds);
        }
      }
    }
  } catch (e) {
    console.warn('Could not fetch security config:', e);
  }
}

function checkLoginLockoutState() {
  const storedUntil = parseInt(localStorage.getItem('oryzatix_login_lockout_until') || '0', 10);
  const now = Date.now();
  if (storedUntil > now) {
    const remainingSeconds = Math.ceil((storedUntil - now) / 1000);
    const totalDuration = parseInt(localStorage.getItem('oryzatix_login_lockout_total') || '30', 10);
    startLoginLockoutTimer(remainingSeconds, totalDuration);
  } else {
    clearLoginLockoutUI();
  }
}

function startLoginLockoutTimer(remainingSeconds, totalDuration = 30, customMsg = '') {
  if (loginLockoutInterval) clearInterval(loginLockoutInterval);

  const lockoutCard = document.getElementById('loginLockoutCard');
  const timerDisplay = document.getElementById('loginLockoutTimer');
  const progressFill = document.getElementById('loginLockoutProgress');
  const lockoutMsg = document.getElementById('loginLockoutMsg');
  const attemptsBadge = document.getElementById('loginAttemptsBadge');
  const btn = document.getElementById('loginBtn');
  const passwordInput = document.getElementById('loginPassword');
  const emailInput = document.getElementById('loginEmail');
  const errBanner = document.getElementById('loginError');

  if (errBanner) {
    errBanner.classList.remove('show');
    errBanner.textContent = '';
  }
  if (attemptsBadge) attemptsBadge.style.display = 'none';

  if (lockoutCard) lockoutCard.style.display = 'block';
  if (lockoutMsg && customMsg) lockoutMsg.textContent = customMsg;

  // Persist lockout timestamp to localStorage
  const expireAt = Date.now() + (remainingSeconds * 1000);
  localStorage.setItem('oryzatix_login_lockout_until', expireAt.toString());
  localStorage.setItem('oryzatix_login_lockout_total', totalDuration.toString());

  let currentSec = remainingSeconds;

  const updateUI = () => {
    if (currentSec <= 0) {
      clearInterval(loginLockoutInterval);
      loginLockoutInterval = null;
      localStorage.removeItem('oryzatix_login_lockout_until');
      localStorage.removeItem('oryzatix_login_lockout_total');

      if (lockoutCard) lockoutCard.style.display = 'none';
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Sign In';
      }
      if (passwordInput) passwordInput.disabled = false;
      if (emailInput) emailInput.disabled = false;

      const errBanner = document.getElementById('loginError');
      if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }
      showLoginSuccess('Lockout period ended. You may now sign in again.', 3000);
      return;
    }

    const mins = Math.floor(currentSec / 60);
    const secs = currentSec % 60;
    const timeStr = (mins < 10 ? '0' : '') + mins + ':' + (secs < 10 ? '0' : '') + secs;

    if (timerDisplay) timerDisplay.textContent = timeStr;
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Locked out (' + timeStr + ')...';
    }
    if (passwordInput) passwordInput.disabled = true;

    if (progressFill) {
      const pct = Math.max(0, Math.min(100, (currentSec / totalDuration) * 100));
      progressFill.style.width = pct + '%';
    }

    currentSec--;
  };

  updateUI();
  loginLockoutInterval = setInterval(updateUI, 1000);
}

function clearLoginLockoutUI() {
  if (loginLockoutInterval) {
    clearInterval(loginLockoutInterval);
    loginLockoutInterval = null;
  }
  localStorage.removeItem('oryzatix_login_lockout_until');
  localStorage.removeItem('oryzatix_login_lockout_total');

  const lockoutCard = document.getElementById('loginLockoutCard');
  const attemptsBadge = document.getElementById('loginAttemptsBadge');
  const btn = document.getElementById('loginBtn');
  const passwordInput = document.getElementById('loginPassword');
  const emailInput = document.getElementById('loginEmail');

  if (lockoutCard) lockoutCard.style.display = 'none';
  if (attemptsBadge) attemptsBadge.style.display = 'none';
  if (btn) {
    btn.disabled = false;
    btn.textContent = 'Sign In';
  }
  if (passwordInput) passwordInput.disabled = false;
  if (emailInput) emailInput.disabled = false;
}

let loginErrorTimeout = null;
let loginSuccessTimeout = null;

function showLoginError(msg, autoHideMs = 3000) {
  const errBanner = document.getElementById('loginError');
  const attemptsBadge = document.getElementById('loginAttemptsBadge');
  if (loginErrorTimeout) {
    clearTimeout(loginErrorTimeout);
    loginErrorTimeout = null;
  }
  if (errBanner) {
    errBanner.textContent = msg;
    errBanner.classList.add('show');
  }
  if (autoHideMs && autoHideMs > 0) {
    loginErrorTimeout = setTimeout(() => {
      if (errBanner) {
        errBanner.classList.remove('show');
        errBanner.textContent = '';
      }
      if (attemptsBadge && !loginLockoutInterval) {
        attemptsBadge.style.display = 'none';
      }
    }, autoHideMs);
  }
}

function showLoginSuccess(msg, autoHideMs = 3000) {
  const okBanner = document.getElementById('loginSuccess');
  if (loginSuccessTimeout) {
    clearTimeout(loginSuccessTimeout);
    loginSuccessTimeout = null;
  }
  if (okBanner) {
    okBanner.textContent = msg;
    okBanner.classList.add('show');
  }
  if (autoHideMs && autoHideMs > 0) {
    loginSuccessTimeout = setTimeout(() => {
      if (okBanner) {
        okBanner.classList.remove('show');
        okBanner.textContent = '';
      }
    }, autoHideMs);
  }
}

async function handleLogin(e) {
  if (e) {
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
  }

  const emailEl = document.getElementById('loginEmail');
  const passwordEl = document.getElementById('loginPassword');
  let email = (emailEl ? emailEl.value : '').trim();
  const password = passwordEl ? passwordEl.value : '';
  const btn = document.getElementById('loginBtn');
  const errBanner = document.getElementById('loginError');
  const okBanner = document.getElementById('loginSuccess');
  const attemptsBadge = document.getElementById('loginAttemptsBadge');
  const attemptsText = document.getElementById('loginAttemptsText');

  if (loginErrorTimeout) {
    clearTimeout(loginErrorTimeout);
    loginErrorTimeout = null;
  }
  if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }
  if (okBanner) { okBanner.classList.remove('show'); okBanner.textContent = ''; }
  if (attemptsBadge) { attemptsBadge.style.display = 'none'; }

  if (!email || !password) {
    showLoginError('Please enter your username or email address and password.', 3000);
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Signing in...'; }

  try {
    await ensureCsrfCookie();
    const res = await fetch(apiUrl('/auth/login'), {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ email, password }),
    });

    const data = await res.json();

    if (res.ok && data && data.success) {
      clearLoginLockoutUI();
      try { localStorage.removeItem('oryzatix_guest_mode'); } catch (_) {}
      currentUser = data.user;
      if (data.token) setAuthToken(data.token);
      try {
        sessionStorage.setItem('oryzatix_is_logged_in', 'true');
      } catch (e) { }
      applyUserToUI();
      if (okBanner) {
        okBanner.textContent = data.message || 'Login successful!';
        okBanner.classList.add('show');
      }
      resetAuthForms();
      navigateAfterAuth();
    } else {
      // 1. Check if user is locked out (HTTP 429 or data.locked)
      if (res.status === 429 || (data && data.locked)) {
        const remainingSec = data.remaining_seconds || 30;
        const totalDuration = data.lockout_duration || remainingSec;
        const lockMsg = data.message_en || data.message || 'Too many failed login attempts. Login is temporarily locked out.';
        startLoginLockoutTimer(remainingSec, totalDuration, lockMsg);
        if (errBanner) {
          errBanner.classList.remove('show');
          errBanner.textContent = '';
        }
        return;
      }

      // 2. Check remaining attempts warning (HTTP 401 with remaining_attempts)
      if (data && typeof data.remaining_attempts !== 'undefined' && data.remaining_attempts > 0) {
        if (attemptsBadge && attemptsText) {
          attemptsBadge.style.display = 'flex';
          attemptsBadge.classList.toggle('severe', data.remaining_attempts <= 1);
          attemptsText.textContent = `Remaining login attempts before lockout: ${data.remaining_attempts} / ${data.max_attempts || 3}`;
        }
      }

      let msg = 'Invalid username/email or password. Please try again.';
      if (data && data.errors) {
        msg = Object.values(data.errors).flat().join(' ');
      } else if (data && (data.message_en || data.message)) {
        msg = data.message_en || data.message;
      }
      showLoginError(msg, 3000);
    }
  } catch (err) {
    console.error('Login error:', err);
    showLoginError('Could not connect to the server. Please check your network connection.', 3000);
  } finally {
    if (btn && !loginLockoutInterval) { btn.disabled = false; btn.textContent = 'Sign In'; }
  }
}

async function handleRegister(e) {
  if (e) {
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
  }

  const nameEl = document.getElementById('regName');
  const emailEl = document.getElementById('regEmail');
  const locEl = document.getElementById('regLocation');
  const passEl = document.getElementById('regPassword');
  const passConfirmEl = document.getElementById('regPasswordConfirm');
  const btn = document.getElementById('regBtn');
  const errBanner = document.getElementById('registerError');
  const okBanner = document.getElementById('registerSuccess');

  if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }
  if (okBanner) { okBanner.classList.remove('show'); okBanner.textContent = ''; }

  const name = nameEl ? nameEl.value.trim() : '';
  const email = emailEl ? emailEl.value.trim().toLowerCase() : '';
  const location = locEl ? locEl.value.trim() : '';
  const password = passEl ? passEl.value : '';
  const password_confirmation = passConfirmEl ? passConfirmEl.value : '';

  if (!name || !email || !password || !password_confirmation) {
    if (errBanner) {
      errBanner.textContent = 'Pakipunan ang lahat ng kinakailangang impormasyon.';
      errBanner.classList.add('show');
    }
    return;
  }

  if (password.length < 6) {
    if (errBanner) {
      errBanner.textContent = 'Ang password ay dapat hindi bababa sa 6 na karakter.';
      errBanner.classList.add('show');
    }
    return;
  }

  if (password !== password_confirmation) {
    if (errBanner) {
      errBanner.textContent = 'Hindi nagtutugma ang Password at Confirm Password.';
      errBanner.classList.add('show');
    }
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Creating Account...'; }

  try {
    await ensureCsrfCookie();
    const res = await fetch(apiUrl('/auth/register'), {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name, email, role: 'farmer', location, password, password_confirmation, terms_accepted: document.getElementById('regTerms').checked }),
    });

    const data = await res.json();

    if (res.ok && data && data.success) {
      const createdEmail = email;
      try { localStorage.removeItem('oryzatix_guest_mode'); } catch (_) {}
      resetAuthForms();
      showScreen('login');
      showLoginSuccess(data.message || 'Account has been created successfully! Please sign in with your credentials.', 3000);
      const loginEmailField = document.getElementById('loginEmail');
      if (loginEmailField && createdEmail) {
        loginEmailField.value = createdEmail;
      }
      const loginPassField = document.getElementById('loginPassword');
      if (loginPassField) {
        loginPassField.focus();
      }
    } else {
      let msg = 'Hindi ma-proseso ang pagrehistro. Pakisuri ang impormasyon.';
      if (data && data.errors) {
        msg = Object.values(data.errors).flat().join(' ');
      } else if (data && data.message) {
        msg = data.message;
      }
      if (errBanner) {
        errBanner.textContent = msg;
        errBanner.classList.add('show');
      }
    }
  } catch (err) {
    console.error('Register error:', err);
    if (errBanner) {
      errBanner.textContent = 'Hindi makakonekta sa server. Pakisuri ang koneksyon.';
      errBanner.classList.add('show');
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Create Account'; }
  }
}


async function handleUpdateProfile(e) {
  if (e) e.preventDefault();
  const name = document.getElementById('editName').value.trim();
  const location = document.getElementById('editLocation').value.trim();
  const phone = (document.getElementById('editPhone')?.value || '').trim();
  const password = document.getElementById('editPassword').value;
  const password_confirmation = document.getElementById('editPasswordConfirm').value;

  const errBanner = document.getElementById('editProfileError');
  const okBanner = document.getElementById('editProfileSuccess');
  const saveBtn = document.getElementById('saveProfileBtn');

  if (errBanner) errBanner.classList.remove('show');
  if (okBanner) okBanner.classList.remove('show');

  if (password && password !== password_confirmation) {
    if (errBanner) {
      errBanner.textContent = 'New passwords do not match. Please re-type.';
      errBanner.classList.add('show');
    }
    return;
  }

  const formData = new FormData();
  formData.append('name', name);
  formData.append('location', location);
  formData.append('phone', phone);
  if (password) {
    formData.append('password', password);
    formData.append('password_confirmation', password_confirmation);
  }
  if (selectedProfilePhotoFile) {
    formData.append('avatar', selectedProfilePhotoFile);
  }
  if (removeProfilePhotoFlag) {
    formData.append('remove_avatar', '1');
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="loading-spinner-sm"></span> Saving Profile...';
  }

  await ensureCsrfCookie();
  fetch(apiUrl('/auth/profile'), {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: formData,
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        currentUser = data.user;
        selectedProfilePhotoFile = null;
        removeProfilePhotoFlag = false;
        applyUserToUI();
        if (okBanner) {
          okBanner.textContent = data.message || 'Profile updated successfully!';
          okBanner.classList.add('show');
        }
        setTimeout(() => {
          closeModal('modalEditProfile');
          if (okBanner) okBanner.classList.remove('show');
        }, 900);
      } else {
        if (errBanner) {
          errBanner.textContent = data.message || 'Failed to update profile.';
          errBanner.classList.add('show');
        }
      }
    })
    .catch(() => {
      if (errBanner) {
        errBanner.textContent = 'Network error while updating profile. Please try again.';
        errBanner.classList.add('show');
      }
    })
    .finally(() => {
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg><span>Save Profile</span>';
      }
    });
}

function resetAuthForms() {
  const loginForm = document.getElementById('loginForm');
  if (loginForm && typeof loginForm.reset === 'function') {
    loginForm.reset();
  }

  const registerForm = document.getElementById('registerForm');
  if (registerForm && typeof registerForm.reset === 'function') {
    registerForm.reset();
  }

  // Clear specific login inputs directly
  const loginEmail = document.getElementById('loginEmail');
  if (loginEmail) loginEmail.value = '';

  const loginPass = document.getElementById('loginPassword');
  if (loginPass) {
    loginPass.value = '';
    loginPass.type = 'password';
  }

  // Clear register inputs directly
  const regName = document.getElementById('regName');
  if (regName) regName.value = '';
  const regEmail = document.getElementById('regEmail');
  if (regEmail) regEmail.value = '';
  const regLoc = document.getElementById('regLocation');
  if (regLoc) regLoc.value = '';
  const regPass = document.getElementById('regPassword');
  if (regPass) {
    regPass.value = '';
    regPass.type = 'password';
  }
  const regPassConf = document.getElementById('regPasswordConfirm');
  if (regPassConf) {
    regPassConf.value = '';
    regPassConf.type = 'password';
  }

  // Clear error & success banners
  const loginErr = document.getElementById('loginError');
  if (loginErr) {
    loginErr.classList.remove('show');
    loginErr.textContent = '';
  }

  const loginOk = document.getElementById('loginSuccess');
  if (loginOk) {
    loginOk.classList.remove('show');
    loginOk.textContent = '';
  }

  const regErr = document.getElementById('registerError');
  if (regErr) {
    regErr.classList.remove('show');
    regErr.textContent = '';
  }

  const regOk = document.getElementById('registerSuccess');
  if (regOk) {
    regOk.classList.remove('show');
    regOk.textContent = '';
  }

  // Clear Forgot Password fields
  const forgotEmail = document.getElementById('forgotEmail');
  if (forgotEmail) forgotEmail.value = '';
  const forgotOtp = document.getElementById('forgotOtp');
  if (forgotOtp) forgotOtp.value = '';
  const forgotNewPass = document.getElementById('forgotNewPassword');
  if (forgotNewPass) forgotNewPass.value = '';
  const forgotNewPassConf = document.getElementById('forgotNewPasswordConfirm');
  if (forgotNewPassConf) forgotNewPassConf.value = '';

  const forgotStep1 = document.getElementById('forgotStep1');
  const forgotStep2 = document.getElementById('forgotStep2');
  if (forgotStep1) forgotStep1.style.display = 'block';
  if (forgotStep2) forgotStep2.style.display = 'none';

  const forgotErr = document.getElementById('forgotError');
  if (forgotErr) { forgotErr.classList.remove('show'); forgotErr.textContent = ''; }
  const forgotOk = document.getElementById('forgotSuccess');
  if (forgotOk) { forgotOk.classList.remove('show'); forgotOk.textContent = ''; }

  // Reset submit buttons
  const loginBtn = document.getElementById('loginBtn');
  if (loginBtn) {
    loginBtn.disabled = false;
    loginBtn.textContent = 'Sign In';
  }

  const regBtn = document.getElementById('regBtn');
  if (regBtn) {
    regBtn.disabled = false;
    regBtn.textContent = 'Create Account';
  }

  // Reset all password toggle buttons back to closed eye icon
  document.querySelectorAll('.toggle-password-btn').forEach(btn => {
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  });
}

function handleLogout() {
  openModal('modalLogoutConfirm');
}

async function confirmLogoutAction() {
  const btn = document.getElementById('confirmLogoutBtn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="loading-spinner-sm"></span> Signing out…';
  }

  const wasGuest = isGuestMode();
  const finishLogout = () => {
      try { localStorage.removeItem('oryzatix_guest_mode'); } catch (_) {}
      setAuthToken(null);
      currentUser = null;
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.removeItem('oryzatix_is_logged_in');
        sessionStorage.removeItem('oryzatix_active_screen');
      }
      resetAuthForms();
      const adminGroup = document.getElementById('sidebarAdminGroup');
      if (adminGroup) adminGroup.style.display = 'none';
      ['sidebarStaffDirectoryBtn', 'drawerStaffDirectoryBtn'].forEach(btnId => {
        const btn = document.getElementById(btnId);
        if (btn) btn.style.display = 'none';
      });
      staffDirectoryList = null;
      const adminHomeBtn = document.getElementById('sidebarAdminHomeBtn');
      if (adminHomeBtn) adminHomeBtn.style.display = 'none';
      const staffHomeBtn = document.getElementById('sidebarStaffHomeBtn');
      if (staffHomeBtn) staffHomeBtn.style.display = 'none';
      const farmerHomeBtn = document.getElementById('sidebarFarmerHomeBtn');
      if (farmerHomeBtn) farmerHomeBtn.style.display = 'flex';
      closeModal('modalLogoutConfirm');
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>${signoutInTagalog() ? 'Mag-sign out' : 'Sign out'}</span>`;
      }
      showScreen('login');
  };

  if (wasGuest) {
    finishLogout();
    return;
  }

  try {
    await ensureCsrfCookie();
    await fetch(apiUrl('/auth/logout'), {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
    });
  } catch (_) {
    // Local sign-out should still complete if the server is unavailable.
  } finally {
    finishLogout();
  }
}

function togglePassword(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  } else {
    input.type = 'password';
    btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  }
}

/* ═══════════ CAMERA & SCANNING ═══════════ */
async function toggleLiveCamera() {
  const video = document.getElementById('cameraStream');
  const toggleBtn = document.getElementById('cameraToggleBtn');
  const overlay = document.getElementById('scanOverlay');

  if (cameraStream) {
    stopLiveCamera();
    if (toggleBtn) toggleBtn.classList.remove('active-flash');
    return;
  }

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (video) {
        video.srcObject = cameraStream;
        video.classList.add('active');
      }
      if (overlay) overlay.style.display = 'none';
      if (toggleBtn) toggleBtn.classList.add('active-flash');
    } catch (err) {
      alert('Unable to access camera. Please check camera permissions or upload an image.');
    }
  } else {
    alert('Camera API is not supported on this browser.');
  }
}

function stopLiveCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach(track => track.stop());
    cameraStream = null;
  }
  const video = document.getElementById('cameraStream');
  const overlay = document.getElementById('scanOverlay');
  const toggleBtn = document.getElementById('cameraToggleBtn');
  if (video) {
    video.srcObject = null;
    video.classList.remove('active');
  }
  if (overlay) overlay.style.display = '';
  if (toggleBtn) toggleBtn.classList.remove('active-flash');
}

// The preview is cropped to fill the viewfinder. Scan only the part the user can see.
function visibleVideoArea(video) {
  const shown = video.getBoundingClientRect();
  const frame = (document.getElementById('cameraViewfinder') || video).getBoundingClientRect();
  const scale = Math.max(shown.width / video.videoWidth, shown.height / video.videoHeight);
  const left = Math.max(shown.left, frame.left);
  const top = Math.max(shown.top, frame.top);
  const width = Math.min(shown.right, frame.right) - left;
  const height = Math.min(shown.bottom, frame.bottom) - top;
  if (!(scale > 0) || width <= 0 || height <= 0) {
    return { x: 0, y: 0, width: video.videoWidth, height: video.videoHeight };
  }
  const offsetX = (video.videoWidth - shown.width / scale) / 2;
  const offsetY = (video.videoHeight - shown.height / scale) / 2;
  return {
    x: offsetX + (left - shown.left) / scale,
    y: offsetY + (top - shown.top) / scale,
    width: width / scale,
    height: height / scale,
  };
}

function canvasSharpness(source) {
  const size = 224;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, size, size);
  const rgba = ctx.getImageData(0, 0, size, size).data;
  const gray = new Float32Array(size * size);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  let sum = 0;
  let squares = 0;
  let count = 0;
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const i = y * size + x;
      const edge = gray[i - size] + gray[i + size] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      sum += edge;
      squares += edge * edge;
      count++;
    }
  }
  return squares / count - (sum / count) ** 2;
}

// Hand shake often blurs a single frame, so keep the sharpest of several.
async function captureSharpestFrame(video) {
  const area = visibleVideoArea(video);
  let best = null;
  let bestScore = -1;
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise(resolve => setTimeout(resolve, 100));
    if (!cameraStream || !video.videoWidth) break;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(area.width);
    canvas.height = Math.round(area.height);
    canvas.getContext('2d').drawImage(video, area.x, area.y, area.width, area.height, 0, 0, canvas.width, canvas.height);
    const score = canvasSharpness(canvas);
    if (score > bestScore) {
      best = canvas;
      bestScore = score;
    }
  }
  return best;
}

// Send supported photos untouched. Convert only what the server would refuse:
// files over 10 MB and formats such as HEIC, when this browser can open them.
async function prepareScanPhoto(file) {
  const supported = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
  if (supported && file.size <= 10 * 1024 * 1024) return file;
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95));
    return blob ? new File([blob], 'leaf_' + Date.now() + '.jpg', { type: 'image/jpeg' }) : file;
  } catch (err) {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

let capturingFrame = false;

async function handleCaptureClick() {
  if (capturingFrame) return;
  const video = document.getElementById('cameraStream');
  if (cameraStream && video && video.videoWidth) {
    capturingFrame = true;
    let canvas = null;
    try {
      canvas = await captureSharpestFrame(video);
    } finally {
      capturingFrame = false;
    }
    // The user left the camera while frames were being taken.
    if (!canvas || !cameraStream) return;
    canvas.toBlob(blob => {
      if (blob) {
        const file = new File([blob], 'captured_leaf_' + Date.now() + '.jpg', { type: 'image/jpeg' });
        stopLiveCamera();
        uploadAndAnalyze(file);
      }
    }, 'image/jpeg', 0.95);
  } else {
    const fileInput = document.getElementById('fileInput');
    if (fileInput) fileInput.click();
  }
}

function testSampleLeaf(diseaseKey) {
  // Generate a test canvas representing the requested disease
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 400;
  const ctx = canvas.getContext('2d');

  // Green leaf background
  ctx.fillStyle = '#2d6a3e';
  ctx.fillRect(0, 0, 400, 400);

  if (diseaseKey === 'blast') {
    // Leaf blast spindle lesions
    ctx.fillStyle = '#8B4513';
    ctx.beginPath();
    ctx.ellipse(200, 200, 80, 25, Math.PI / 4, 0, 2 * Math.PI);
    ctx.fill();
    ctx.fillStyle = '#D3D3D3';
    ctx.beginPath();
    ctx.ellipse(200, 200, 50, 14, Math.PI / 4, 0, 2 * Math.PI);
    ctx.fill();
  } else if (diseaseKey === 'blb') {
    // Bacterial leaf blight wavy margins
    ctx.fillStyle = '#DAA520';
    ctx.fillRect(0, 0, 100, 400);
    ctx.fillStyle = '#F5DEB3';
    ctx.fillRect(0, 0, 40, 400);
  } else if (diseaseKey === 'brown_spot') {
    // Small brown spots
    ctx.fillStyle = '#5C2C16';
    for (let i = 0; i < 20; i++) {
      const x = 50 + (i * 35) % 300;
      const y = 60 + (i * 45) % 300;
      ctx.beginPath();
      ctx.arc(x, y, 8 + (i % 5), 0, 2 * Math.PI);
      ctx.fill();
    }
  } else if (diseaseKey === 'tungro') {
    // Yellow-orange tint
    ctx.fillStyle = '#FFA500';
    ctx.globalAlpha = 0.55;
    ctx.fillRect(0, 0, 400, 400);
    ctx.globalAlpha = 1.0;
  }

  canvas.toBlob(blob => {
    if (blob) {
      const filename = diseaseKey + '_sample.jpg';
      const file = new File([blob], filename, { type: 'image/jpeg' });
      uploadAndAnalyze(file);
    }
  }, 'image/jpeg', 0.92);
}

async function handleFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = '';
  uploadAndAnalyze(await prepareScanPhoto(file));
}

async function displayScanResponse(data, file, localFileUrl) {
  const scan = data && data.scan && typeof data.scan === 'object' ? data.scan : null;
  const supportedDiseaseKeys = new Set(['blast', 'blb', 'brown_spot', 'healthy', 'sheath_blight', 'tungro']);
  const confidence = scan && scan.confidence !== null && scan.confidence !== undefined && scan.confidence !== ''
    ? Number(scan.confidence)
    : null;
  const confidenceIsValid = confidence === null || (Number.isFinite(confidence) && confidence >= 0 && confidence <= 100);
  const diagnosisIsValid = data && data.success === true && data.recognized === true &&
    data.rice_leaf_validated === true && data.validation && data.validation.rice_leaf === true &&
    data.quality && data.quality.status === 'passed' && scan && scan.recognized === true &&
    supportedDiseaseKeys.has(scan.disease_key) && typeof scan.disease === 'string' &&
    scan.disease.trim().length > 0 && confidenceIsValid;
  const recordWasSaved = data.saved === true && Number(scan && scan.id) > 0;

  if (diagnosisIsValid && (recordWasSaved || isGuestMode() || data.local_only === true)) {

    if (lastScannedLeafBlobUrl) URL.revokeObjectURL(lastScannedLeafBlobUrl);
    lastScannedLeafBlobUrl = localFileUrl;
    if (isGuestMode() || data.local_only === true) {
      scan.local_only = true;
      scan.saved = false;
      scan.image_url = localFileUrl || scan.image_url || '';
      applyScanResult(scan, { saving: true, freshScan: true });
      try {
        scan.id = await saveGuestScanRecord(scan, file);
        scan.saved = true;
      } catch (storageError) {
        console.warn('The scan was classified locally but could not be saved on this device:', storageError);
      }
      if (currentScanResult === scan) {
        updateResultSaveStatus(scan);
        rememberScanResult(scan);
      }
      if (isGuestMode() || currentScanResult === scan) {
        loadHomeRecentScans();
        loadHistory();
      }
      return;
    } else {
      scan.saved = true;
    }
    if (!scan.image_url || (scan.image_url.includes('localhost') && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1')) {
      scan.image_url = localFileUrl || scan.image_url;
    }
    applyScanResult(scan, { freshScan: true });
  } else {
    showUnrecognizedScreen({
      ...data,
      reason: diagnosisIsValid && !recordWasSaved
        ? 'record_save_failed'
        : (data.reason || 'uncertain_prediction'),
    });
  }
}

async function uploadAndAnalyze(file) {
  if (file && file.size > 10 * 1024 * 1024) {
    showUnrecognizedScreen({ reason: 'upload_too_large' });
    return;
  }

  if (navigator.onLine === false) {
    showUnrecognizedScreen({ reason: 'internet_required' });
    return;
  }

  pendingScan?.abort();
  const request = new AbortController();
  pendingScan = request;
  const localFileUrl = URL.createObjectURL(file);
  showScreen('loading');

  const formData = new FormData();
  formData.append('image', file);
  if (isGuestMode()) formData.append('guest_mode', '1');

  try {
    await ensureCsrfCookie(false, request.signal);
    if (request.signal.aborted) return;
    const res = await fetch(apiUrl('/rice-detector/upload'), {
      method: 'POST',
      signal: request.signal,
      credentials: 'include',
      headers: authHeaders(),
      body: formData,
    });

    const responseText = await res.text();
    if (request.signal.aborted) return;
    pendingScan = null;
    let data = {};
    try {
      const parsedResponse = responseText ? JSON.parse(responseText) : {};
      data = parsedResponse && typeof parsedResponse === 'object' ? parsedResponse : {};
    } catch (parseError) {
      console.error('Rice scan API returned a non-JSON response:', res.status, res.headers.get('content-type'));
    }

    if (!res.ok) {
      const validationErrors = data && data.errors && typeof data.errors === 'object'
        ? Object.values(data.errors).flat().join(' ')
        : '';
      const errorText = `${data.message || ''} ${validationErrors} ${responseText}`;
      let reason = data.reason || 'server_error';
      if (res.status === 413 || /post_max_size|file.{0,20}too large|maximum.{0,20}(size|kilobyte)/i.test(errorText)) {
        reason = 'upload_too_large';
      } else if (res.status === 422) {
        reason = 'unsupported_image';
      } else if (res.status === 401 || res.status === 403) {
        reason = 'authentication_required';
      }

      showUnrecognizedScreen({
        ...data,
        reason,
        message: data.message || data.message_en,
        message_tl: data.message_tl,
      });
      return;
    }

    await displayScanResponse(data, file, localFileUrl);
  } catch (err) {
    if (request.signal.aborted) return;
    console.error('Upload and scan error:', err);
    showUnrecognizedScreen({ reason: navigator.onLine === false ? 'internet_required' : 'server_error' });
  } finally {
    if (lastScannedLeafBlobUrl !== localFileUrl) URL.revokeObjectURL(localFileUrl);
  }
}

function showUnrecognizedScreen(data) {
  const reason = data && data.reason ? data.reason : 'uncertain_prediction';
  const curLang = (document.getElementById('uiLanguage') || {}).value || 'english';
  const titleEl = document.getElementById('unrecTitle');
  const titles = {
    not_rice_leaf: { en: 'Rice Leaf Not Detected', tl: 'Walang Nakilalang Dahon ng Palay' },
    blurry_image: { en: 'Image Too Blurry', tl: 'Malabo ang Larawan' },
    uncertain_prediction: { en: 'Disease Result Uncertain', tl: 'Hindi Tiyak ang Resulta ng Sakit' },
    model_unavailable: { en: 'Scanner Temporarily Unavailable', tl: 'Pansamantalang Hindi Magamit ang Scanner' },
    upload_too_large: { en: 'Image File Too Large', tl: 'Masyadong Malaki ang Larawan' },
    unsupported_image: { en: 'Unsupported Image', tl: 'Hindi Suportadong Uri ng Larawan' },
    authentication_required: { en: 'Sign-in Required', tl: 'Kailangang Mag-sign In' },
    internet_required: { en: 'Internet Connection Required', tl: 'Kailangan ng Internet' },
    guest_scan_limit: { en: 'Guest Scan Limit Reached', tl: 'Naabot ang Limit ng Guest Scan' },
    record_save_failed: { en: 'Scan Not Saved', tl: 'Hindi Na-save ang Scan' },
    server_error: { en: 'Scan Could Not Be Completed', tl: 'Hindi Nakumpleto ang Pag-scan' },
  };
  const selectedTitle = titles[reason] || { en: 'Scan Result Needs Review', tl: 'Kailangang Suriin ang Resulta' };
  if (titleEl) {
    titleEl.setAttribute('data-en', selectedTitle.en);
    titleEl.setAttribute('data-tl', selectedTitle.tl);
    titleEl.textContent = curLang === 'tagalog' ? selectedTitle.tl : selectedTitle.en;
  }

  const msgEl = document.getElementById('unrecMessage');
  if (msgEl) {
    const fallbackMessages = {
      not_rice_leaf: {
        en: 'This image does not appear to show a rice leaf. Upload a clear, close-up photo of a rice leaf.',
        tl: 'Mukhang walang dahon ng palay sa larawang ito. Mag-upload ng malinaw at malapit na larawan ng dahon ng palay.',
      },
      blurry_image: {
        en: 'This photo is too blurry to scan reliably. Retake it with the rice leaf in focus and good light.',
        tl: 'Masyadong malabo ang larawang ito para masuri nang maayos. Kumuha ulit ng malinaw na larawan ng dahon ng palay sa sapat na liwanag.',
      },
      uncertain_prediction: {
        en: 'The rice leaf was validated, but the disease result is uncertain. Try a clear, close-up photo of one leaf.',
        tl: 'Napatunayang dahon ito ng palay ngunit hindi tiyak ang resulta ng sakit. Subukan ang malinaw at malapit na larawan ng isang dahon.',
      },
      model_unavailable: {
        en: 'The rice-leaf scanner is temporarily unavailable. Please try again later.',
        tl: 'Pansamantalang hindi magamit ang rice-leaf scanner. Subukan muli mamaya.',
      },
      upload_too_large: {
        en: 'This image is larger than the 10 MB upload limit. Choose a smaller photo and try again.',
        tl: 'Lampas sa 10 MB na limit ang larawang ito. Pumili ng mas maliit na larawan at subukan muli.',
      },
      unsupported_image: {
        en: 'Use a JPEG, PNG, or WebP image of a rice leaf.',
        tl: 'Gumamit ng JPEG, PNG, o WebP na larawan ng dahon ng palay.',
      },
      authentication_required: {
        en: 'Your session may have expired. Sign in again, then retry the scan.',
        tl: 'Maaaring nag-expire ang iyong session. Mag-sign in muli at subukan ang pag-scan.',
      },
      internet_required: {
        en: 'Scanning requires an internet connection. Connect to the internet and try again.',
        tl: 'Kailangan ng internet para mag-scan. Kumonekta at subukan muli.',
      },
      guest_scan_limit: {
        en: 'The guest scan limit was reached. Wait a minute before scanning again.',
        tl: 'Naabot na ang limit ng guest scan. Maghintay ng isang minuto bago mag-scan muli.',
      },
      record_save_failed: {
        en: 'The diagnosis was not added to Scan History & Records. Please retry the scan.',
        tl: 'Hindi naidagdag ang diagnosis sa Kasaysayan at Mga Tala ng Scan. Subukang muli.',
      },
      server_error: {
        en: 'The scan could not be completed because of a server or network error. Please try again later.',
        tl: 'Hindi nakumpleto ang pag-scan dahil sa problema sa server o network. Subukan muli mamaya.',
      },
    };
    const fallback = fallbackMessages[reason] || fallbackMessages.uncertain_prediction;
    if (curLang === 'tagalog' && data && data.message_tl) {
      msgEl.textContent = data.message_tl;
    } else if (curLang === 'tagalog') {
      msgEl.textContent = fallback.tl;
    } else if (data && data.message_en) {
      msgEl.textContent = data.message_en;
    } else if (data && data.message) {
      msgEl.textContent = data.message;
    } else {
      msgEl.textContent = fallback.en;
    }
  }

  const predictionEl = document.getElementById('unrecPrediction');
  if (predictionEl) {
    const scan = data && data.scan && typeof data.scan === 'object' ? data.scan : null;
    const isValidatedRiceLeaf = data && (data.rice_leaf_validated === true || (data.validation && data.validation.rice_leaf === true));
    const hasConfidenceValue = scan && scan.confidence !== null && scan.confidence !== undefined && scan.confidence !== '';
    const confidence = hasConfidenceValue ? Number(scan.confidence) : NaN;
    const hasMinimumConfidenceValue = scan && scan.minimum_confidence !== null && scan.minimum_confidence !== undefined && scan.minimum_confidence !== '';
    const minimumConfidence = hasMinimumConfidenceValue
      ? Number(scan.minimum_confidence)
      : NaN;
    const diseaseNames = {
      blb: 'Bacterial Leaf Blight',
      brown_spot: 'Brown Spot',
      healthy: 'Healthy Rice Leaf',
      sheath_blight: 'Sheath Blight',
      tungro: 'Rice Tungro Disease',
      blast: 'Rice Leaf Blast',
    };
    const candidateName = scan && diseaseNames[scan.disease_key];
    const hasActualConfidence = Number.isFinite(confidence) && confidence >= 0 && confidence <= 100;
    if (reason === 'uncertain_prediction' && isValidatedRiceLeaf && candidateName && hasActualConfidence) {
      const confidenceText = formatConfidencePercent(confidence);
      const thresholdText = Number.isFinite(minimumConfidence) && confidence < minimumConfidence && minimumConfidence <= 100
        ? (curLang === 'tagalog' ? `; mas mababa sa itinakdang ${formatConfidencePercent(minimumConfidence)}` : `; below the validated ${formatConfidencePercent(minimumConfidence)} cutoff`)
        : '';
      predictionEl.textContent = curLang === 'tagalog'
        ? `Pinakamataas na hula ng modelo: ${candidateName} (${confidenceText})${thresholdText}. Hindi ito kumpirmadong diagnosis.`
        : `Model's top candidate: ${candidateName} (${confidenceText})${thresholdText}. This is not a confirmed diagnosis.`;
      predictionEl.style.display = 'block';
    } else {
      predictionEl.textContent = '';
      predictionEl.style.display = 'none';
    }
  }
  showScreen('unrecognized-result');
  titleEl?.focus({ preventScroll: true });
}

function formatConfidencePercent(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return 'N/A';
  const confidence = Number(value);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 100) return 'N/A';
  return confidence.toFixed(1) + '%';
}

function isHealthyScanResult(scan) {
  const key = String(scan.disease_key || '').trim().toLowerCase();
  if (key && key !== 'unknown') return key === 'healthy';
  const name = String(scan.disease || scan.disease_name || '').trim().toLowerCase();
  return name ? ['healthy', 'healthy rice', 'healthy leaf', 'healthy leaves', 'healthy rice leaf', 'healthy rice leaves'].includes(name)
    : scan.severity === 'healthy';
}

function severitySource(scan) {
  return scan.severity_status ?? scan.severity_source;
}

function resolvedSeverityLevel(scan) {
  if (!scan || isHealthyScanResult(scan)) return null;
  const source = severitySource(scan);
  const rawArea = scan.affected_percentage;
  if (source === 'expert_validated' && (typeof rawArea === 'number' || (typeof rawArea === 'string' && rawArea.trim()))) {
    const area = Number(rawArea);
    if (Number.isFinite(area) && area >= 0 && area <= 100) {
      return area <= 25 ? 'mild' : area <= 60 ? 'moderate' : 'severe';
    }
  }
  const guideSelection = scan.treatment_source === 'manual_guide' && source === 'user_selected';
  if (!guideSelection && !['model_estimated', 'user_assessed', 'expert_validated'].includes(source)) return null;
  const level = String(scan.severity || '').trim().toLowerCase();
  return ['mild', 'moderate', 'severe'].includes(level) ? level : null;
}

function canUseSeverityForGuidance(scan) {
  return severitySource(scan) !== 'model_estimated' && resolvedSeverityLevel(scan) !== null;
}

// Share of the leaf affected: an agriculturist's measurement, else the photo estimate, else the level's range.
const SEVERITY_LIMITS = { mild: 25, moderate: 60, severe: 100 };

function percentValue(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

function severityPercent(scan, level) {
  if (!level) return null;
  const source = severitySource(scan);
  const measured = source === 'expert_validated' ? percentValue(scan.affected_percentage) : null;
  if (measured !== null) return { width: measured, exact: Math.round(measured) + '%' };
  const estimated = source === 'model_estimated' ? percentValue(scan.severity_percentage) : null;
  const low = { mild: 0, moderate: 25, severe: 60 }[level];
  if (estimated !== null && estimated >= low && estimated <= SEVERITY_LIMITS[level]) {
    return { width: estimated, exact: Math.max(1, Math.round(estimated)) + '%', estimated: true };
  }
  return { width: SEVERITY_LIMITS[level], exact: null };
}

function severityPercentText(level, percent, lang) {
  if (percent.exact) return (percent.estimated ? (lang === 'tagalog' ? 'mga ' : 'about ') : '') + percent.exact;
  const ranges = lang === 'tagalog'
    ? { mild: 'hanggang 25%', moderate: '26–60%', severe: 'higit 60%' }
    : { mild: 'up to 25%', moderate: '26–60%', severe: 'over 60%' };
  return ranges[level];
}

function updateSeverityReadout(scan, lang = 'english', level = resolvedSeverityLevel(scan)) {
  const meter = document.querySelector('.severity-meter');
  const readout = document.getElementById('resultSeverityReadout');
  const percent = severityPercent(scan, level);
  if (meter) {
    meter.dataset.severity = level || 'unassessed';
    if (meter.style) meter.style.setProperty('--level-width', percent ? percent.width + '%' : '0%');
  }
  if (!readout) return;

  const labels = lang === 'tagalog'
    ? { mild: 'Bahagya', moderate: 'Katamtaman', severe: 'Malala' }
    : { mild: 'Mild', moderate: 'Moderate', severe: 'Severe' };
  readout.className = 'severity-readout' + (level ? ' level-' + level : '');
  readout.textContent = level
    ? labels[level] + ' · ' + severityPercentText(level, percent, lang)
    : (lang === 'tagalog' ? 'Hindi pa natatasa' : 'Not assessed');
  updateSeverityRing(scan, lang, level, percent);
}

// The ring summary: fill to the percentage, the number in the middle, and what it means.
function updateSeverityRing(scan, lang, level, percent) {
  const tl = lang === 'tagalog';
  const ring = document.getElementById('resultSeverityRing');
  const ringText = document.getElementById('resultSeverityRingText');
  const explain = document.getElementById('resultSeverityExplain');
  const note = document.getElementById('resultSeverityNote');
  const heading = document.getElementById('resultSeverityHeading');
  if (heading) heading.textContent = tl ? 'Antas ng tindi' : 'Severity level';
  if (ring) ring.setAttribute('stroke-dasharray', `${percent ? percent.width : 0} 100`);
  if (ringText) {
    const short = { mild: '≤25%', moderate: '26–60%', severe: '>60%' };
    ringText.textContent = !level ? '–' : percent.exact || short[level];
    ringText.setAttribute('class', 'severity-ring-text' + (!percent || percent.exact ? '' : ' is-range'));
  }
  if (explain) {
    const scale = tl ? 'Bahagya: hanggang 25%; malala: higit 60%.' : 'Mild is up to 25%, severe is over 60%.';
    explain.textContent = !level
      ? (tl ? 'Hindi pa natatasa ang antas ng tindi.' : 'Severity level has not been assessed.')
      : percent.exact
        ? (percent.estimated
          ? (tl ? `Mga ${percent.exact} ng dahon ang mukhang apektado. ` : `About ${percent.exact} of the leaf looks affected. `) + scale
          : (tl ? `${percent.exact} ng dahon ang apektado, sinukat ng agriculturist.` : `${percent.exact} of the leaf is affected, measured by an agriculturist.`))
        : (tl ? `Ibig sabihin, ${severityPercentText(level, percent, lang)} ng dahon ang apektado.`
          : `This means ${severityPercentText(level, percent, lang)} of the leaf is affected.`);
  }
  if (note) {
    const source = severitySource(scan);
    const text = !level ? ''
      : source === 'model_estimated' ? ''
      : source === 'expert_validated' ? (tl ? 'Sinuri ng agriculturist' : 'Checked by an agriculturist')
      : (tl ? 'Ikaw ang pumili ng antas na ito' : 'You chose this level');
    note.textContent = text;
    note.hidden = !text;
  }
}

function getDefaultTreatments(key, severity = 'moderate') {
  if (key === 'blast') {
    if (severity === 'mild') {
      return {
        chemical: [
          { name: 'Tricyclazole 75% WP (Beam / Blast-Off)', desc: 'Apply 0.6–1.0 g/L (300–400 g/ha) as early preventive foliar spray. DA-PhilRice standard systemic protective fungicide that inhibits fungal melanin biosynthesis.', tag: 'Fungicide', tag_class: 'fungicide' },
          { name: 'Kasugamycin 2% SL (Kasumin)', desc: 'Apply 1.5–2.0 ml/L. Systemic protective agricultural bio-fungicide with translaminar action that prevents fungal spore penetration and hyphal growth.', tag: 'Bio-Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Balanced Nitrogen (Follow DA Leaf Color Chart - LCC)', desc: 'Avoid excess urea application during vegetative stage. Split nitrogen fertilizer into 3-4 split applications based on LCC reading.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Maintain Continuous Shallow Water (3–5 cm)', desc: 'Do not allow the paddy field to dry out during tillering. Water-stressed/dry paddies significantly heighten blast vulnerability.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Carbonized Rice Hull (CRH) / Silica Application', desc: 'Apply 200–300 kg/ha CRH or calcium silicate to enrich soil silica and toughen leaf epidermal silica cells against fungal piercing.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Trichoderma harzianum (Bio-Control Agent)', desc: 'Spray 5–10 g/L Trichoderma suspension on leaf canopy in late afternoon to biologically compete with fungal spores.', tag: 'Biological', tag_class: 'biological' },
        ],
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          { name: 'Therapeutic Tricyclazole + Propiconazole / Mancozeb Tank Mix', desc: 'Emergency therapeutic tank spray (1.5–2.0 g/L) directed at upper leaves and panicle boot to save productive tillers and prevent catastrophic neck blast.', tag: 'Emergency Therapeutic', tag_class: 'fungicide' },
          { name: 'Carbendazim 50% WP + Epoxiconazole', desc: 'Apply 1.5–2.0 g/L for rapid curative eradication of active sporulating mycelial masses.', tag: 'Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Field Sanitation & Burning of Severely Stricken Residues', desc: 'Carefully collect and burn heavily blasted crop stubbles away from paddies to eradicate overwintering conidia/spore reserves.', tag: 'Sanitation', tag_class: 'cultural' },
          { name: 'Plant DA-PhilRice Recommended Blast-Resistant Varieties', desc: 'Shift strictly next cropping season to certified resistant varieties such as NSIC Rc222, NSIC Rc160, NSIC Rc402, PSB Rc18, or Tubigan series.', tag: 'Varietal Selection', tag_class: 'cultural' },
          { name: 'Certified Clean Seed Treatment', desc: 'Source only PhilRice certified seeds and treat seeds with warm water (52–54°C for 15 mins) or bio-fungicide prior to soaking and incubation.', tag: 'Cultural', tag_class: 'cultural' },
        ],
      };
    } else {
      // Moderate
      return {
        chemical: [
          { name: 'Isoprothiolane 40% EC (Fuji-One)', desc: 'Apply 1.5–2.0 ml/L (750–1000 ml/ha) foliar spray. Systemic fungicide with strong translaminar and acropetal translocation that arrests active lesion expansion.', tag: 'Fungicide', tag_class: 'fungicide' },
          { name: 'Azoxystrobin + Difenoconazole (Amistar Top 325 SC)', desc: 'Apply 1.0 ml/L spray. Dual systemic strobilurin + triazole active ingredients providing curative inhibition of mycelial growth and anti-sporulant action.', tag: 'Systemic Fungicide', tag_class: 'fungicide' },
          { name: 'Tebuconazole + Trifloxystrobin (Nativo 75 WG)', desc: 'Apply 0.5–0.75 g/L spray. Provides broad-spectrum curative and mesostemic protection across canopy leaves.', tag: 'Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Complete Nitrogen (Urea) Suspension', desc: 'Immediately halt all topdressing of nitrogenous fertilizers until blast spots completely dry up and active sporulation ceases.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Potassium Boost (Muriate of Potash - 0-0-60)', desc: 'Apply 30–40 kg/ha K₂O to strengthen cell walls and enhance plant physiological resistance against fungal enzymes.', tag: 'Nutritional', tag_class: 'cultural' },
          { name: 'Canopy Aeration & Water Flow Management', desc: 'Maintain proper spacing and avoid water stagnant overflow from infected field sections to uninfected plots.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Compost Tea & Seaweed Extract Foliar Spray', desc: 'Foliar application to stimulate Systemic Acquired Resistance (SAR) and boost plant vigor.', tag: 'Biological', tag_class: 'biological' },
        ],
      };
    }
  }
  if (key === 'blb') {
    if (severity === 'mild') {
      return {
        chemical: [
          { name: 'Copper Hydroxide 77% WP', desc: 'Apply 2.0 g/L of water as preventive contact foliar spray to sanitize leaf surfaces and inhibit bacterial entry through hydathodes.', tag: 'Bactericide', tag_class: 'bactericide' },
          { name: 'Copper Oxychloride 50% WP', desc: 'Use 2.5–3.0 g/L spray during early vegetative stage. Provides an active protective barrier against Xanthomonas multiplication.', tag: 'Bactericide', tag_class: 'bactericide' },
        ],
        organic: [
          { name: 'Field Drainage & Humidity Control', desc: 'Drain standing water from the paddy for 2–3 days to reduce canopy relative humidity and stop bacterial spread.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Potassium & Silica Fertilization', desc: 'Apply Muriate of Potash (30–40 kg K₂O/ha) and silica/rice hull ash to strengthen leaf epidermal cell walls.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Bacillus subtilis / Pseudomonas fluorescens', desc: 'Apply antagonistic bio-agent foliar spray at 5–10 g/L to naturally colonize leaf phyllosphere and suppress blight bacteria.', tag: 'Biological', tag_class: 'biological' },
          { name: 'Halt High Nitrogen (Urea)', desc: 'Temporarily suspend topdress urea to avoid excessive succulent leaf tissue vulnerable to bacterial invasion.', tag: 'Cultural', tag_class: 'cultural' },
        ],
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          { name: 'Therapeutic Streptomycin-Tetracycline (200 ppm)', desc: 'Emergency therapeutic application (2.0–2.5 g/L) directed at upper foliage and flag leaves to salvage productive tillers.', tag: 'Emergency Antibiotic', tag_class: 'bactericide' },
          { name: 'Zinc Thiazole 20% SC + Copper Hydroxide Tank Mix', desc: 'Dual-action systemic + contact application to rapidly arrest active bacterial streaming from cuticular cracks.', tag: 'Bactericide', tag_class: 'bactericide' },
        ],
        organic: [
          { name: 'Deep Field Aeration & Sun Drying', desc: 'Completely drain water from the field and allow the soil surface to crack and sun-dry to eradicate bacterial ooze.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Rogueing Severely Stricken Clumps', desc: 'Carefully pull out completely wilted/kresek tillers at field borders, place in bags, and destroy away from paddy.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Post-Harvest Sanitation & Deep Plowing', desc: 'Plow down and decompose all crop residues and stubbles immediately after harvest to destroy bacterial overwintering shelters.', tag: 'Sanitation', tag_class: 'cultural' },
          { name: 'Switch to Resistant Varieties Next Season', desc: 'In the next cropping cycle, plant certified rice varieties with proven multi-gene resistance (Xa4, Xa7, Xa21) such as NSIC Rc152, PSB Rc82, or IRBB varieties.', tag: 'Varietal Selection', tag_class: 'cultural' },
        ],
      };
    } else {
      // Moderate
      return {
        chemical: [
          { name: 'Streptomycin Sulfate + Oxytetracycline (Plantomycin / Agrimycin)', desc: 'Apply 150–200 ppm (1.5–2.0 g/L) foliar spray. Systemic agricultural antibiotic that penetrates vascular bundles to arrest bacterial replication. Repeat after 7–10 days.', tag: 'Antibiotic', tag_class: 'bactericide' },
          { name: 'Zinc Thiazole / Bismerthiazol 20% SC', desc: 'Apply 1.5–2.0 ml/L. Highly effective systemic bactericide specifically targeting Xanthomonas bacterial cells.', tag: 'Bactericide', tag_class: 'bactericide' },
          { name: 'Kasugamycin + Copper Oxychloride', desc: 'Apply 2.0 ml/L for combined protective and curative bactericidal action across the mid-canopy.', tag: 'Bactericide', tag_class: 'bactericide' },
        ],
        organic: [
          { name: 'Strict Nitrogen Suspension', desc: 'Strictly suspend all top-dress nitrogen applications until disease spread is completely halted.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Avoid Field Operations During Morning Dew', desc: 'Do not walk through, weed, or touch the crop while morning dew is on the leaves to prevent mechanical bacterial transmission.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Irrigation Water Isolation', desc: 'Ensure irrigation water does not flow from infected fields into healthy neighboring rice plots.', tag: 'Cultural', tag_class: 'cultural' },
        ],
      };
    }
  }
  if (key === 'brown_spot') {
    if (severity === 'mild') {
      return {
        chemical: [
          { name: 'Mancozeb 80% WP (Dithane M-45)', desc: 'Apply 2.0–2.5 g/L protective contact foliar spray at early tillering to halt spore germination and shield young rice leaves.', tag: 'Fungicide', tag_class: 'fungicide' },
          { name: 'Propiconazole 25% EC (Tilt)', desc: 'Apply 1.0 ml/L spray at first emergence of pinpoint brown specks. Provides translaminar protection against Bipolaris oryzae.', tag: 'Systemic Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Potassium & Zinc Soil Amendment', desc: 'Apply Muriate of Potash (0-0-60 @ 30–40 kg/ha) and Zinc Sulfate (25 kg/ha) to rectify nutrient deficiencies causing brown spot vulnerability.', tag: 'Nutritional', tag_class: 'cultural' },
          { name: 'Well-Decomposed Organic Compost', desc: 'Incorporate 2–3 tons/ha compost or decomposed rice straw to enrich soil biological activity and increase micronutrient availability.', tag: 'Soil Health', tag_class: 'cultural' },
          { name: 'Trichoderma / Bacillus subtilis Biopesticide', desc: 'Apply antagonistic bio-agent foliar spray at 5–10 g/L to naturally colonize leaf surfaces and suppress fungal sporulation.', tag: 'Biological', tag_class: 'biological' },
        ],
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          { name: 'Propiconazole 25% EC + Mancozeb 80% WP Tank Mix', desc: 'Therapeutic emergency spray (1.0 ml + 2.0 g/L). Combines systemic curative eradication with protective surface contact against aggressive blighting.', tag: 'Emergency Fungicide', tag_class: 'fungicide' },
          { name: 'Carbendazim 50% WP + Tebuconazole 250 EC', desc: 'Apply 1.0–1.5 g/L spray targeted at flag leaves and emerging panicles to prevent glume discoloration and pecky rice grain damage.', tag: 'Systemic Fungicide', tag_class: 'fungicide' },
          { name: 'Difenoconazole 250 EC (Score)', desc: 'Apply 1.0 ml/L to arrest extensive lesion coalescence and protect remaining healthy tissue.', tag: 'Curative Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Certified Resistant Seeds Next Cropping', desc: 'Source certified disease-free seeds with high field tolerance against brown spot (NSIC Rc216, NSIC Rc222, PSB Rc14).', tag: 'Varietal Selection', tag_class: 'cultural' },
          { name: 'Hot Water Seed Disinfection', desc: 'Soak seeds in 52–54°C warm water for 15 minutes before pre-germination to eliminate seed-borne fungal mycelia.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Deep Plowing & Crop Residue Incorporation', desc: 'Plow down and decompose all infected stubbles and straw immediately after harvest to destroy fungal overwintering inoculum.', tag: 'Sanitation', tag_class: 'cultural' },
          { name: 'Field Drainage & Soil Aeration', desc: 'Drain toxic stagnant field water and allow root aeration to eliminate root rot and iron/hydrogen sulfide toxicity.', tag: 'Cultural', tag_class: 'cultural' },
        ],
      };
    } else {
      // Moderate
      return {
        chemical: [
          { name: 'Tebuconazole 250 EC (Folicur)', desc: 'Apply 1.0 ml/L foliar spray. Strong systemic triazole fungicide that halts mycelial elongation and controls spreading brown circular lesions.', tag: 'Systemic Fungicide', tag_class: 'fungicide' },
          { name: 'Azoxystrobin + Difenoconazole (Amistar Top 325 SC)', desc: 'Apply 1.0 ml/L spray. Dual systemic strobilurin + triazole with powerful curative and anti-sporulant action.', tag: 'Fungicide', tag_class: 'fungicide' },
          { name: 'Hexaconazole 5% EC', desc: 'Apply 2.0 ml/L as canopy spray to protect middle and upper leaves from coalescing brown spot patches.', tag: 'Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Split Potassium Topdressing (MOP 0-0-60)', desc: 'Apply 50% potash at basal and 50% at panicle initiation stage (15–20 kg/ha K₂O) to strengthen leaf tissue against fungal penetration.', tag: 'Nutritional', tag_class: 'cultural' },
          { name: 'Alternate Wetting and Drying (AWD)', desc: 'Practice controlled AWD irrigation to improve soil aeration, enhance root vigor, and prevent nutrient lock-up.', tag: 'Water Management', tag_class: 'cultural' },
          { name: 'Foliar Micronutrient Spray (Silica + Boron + Zinc)', desc: 'Foliar spray with potassium silicate and zinc chelate to thicken epidermal silicon-cellulose layer on leaf blades.', tag: 'Biological', tag_class: 'biological' },
        ],
      };
    }
  }
  if (key === 'tungro') {
    if (severity === 'mild') {
      return {
        chemical: [
          { name: 'Imidacloprid 17.8% SL', desc: 'Apply 0.5–0.75 ml/L foliar spray. Rapid systemic knockdown of Green Leafhopper (GLH) vectors before viral inoculation.', tag: 'Insecticide', tag_class: 'bactericide' },
          { name: 'Thiamethoxam 25% WG', desc: 'Apply 0.2–0.3 g/L as systemic neonicotinoid protective vector barrier across field borders.', tag: 'Insecticide', tag_class: 'bactericide' },
        ],
        organic: [
          { name: 'Synchronous Community Planting', desc: 'Coordinate community planting within a 2-week window to break the continuous insect vector breeding cycle.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Yellow Sticky Vector Traps', desc: 'Install 20–25 yellow sticky insect traps per hectare to monitor and trap green leafhoppers.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Potassium & Zinc Nutrition', desc: 'Apply Muriate of Potash (30–40 kg K₂O/ha) and Zinc Sulfate (25 kg/ha) to fortify plant vascular health.', tag: 'Cultural', tag_class: 'cultural' },
        ],
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          { name: 'Etofenprox 10% EC', desc: 'Apply 1.5–2.0 ml/L pyrethroid ether for rapid emergency knockdown of high-density leafhopper populations.', tag: 'Insecticide', tag_class: 'bactericide' },
          { name: 'Fipronil 5% SC / Clothianidin 50% WDG', desc: 'Emergency vector eradication directed at the base and foliage of the crop.', tag: 'Insecticide', tag_class: 'bactericide' },
        ],
        organic: [
          { name: 'Systemic Rogueing & Field Sanitation', desc: 'Pull out completely stunted, unheading hills and burn away from the field.', tag: 'Sanitation', tag_class: 'cultural' },
          { name: 'Foliar Micronutrient & Amino Acid Boost', desc: 'Spray liquid potassium silicate + seaweed extract to salvage productive border tillers.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Switch to Resistant Varieties Next Season', desc: 'Plant certified Tungro-resistant rice varieties (NSIC Rc160, NSIC Rc120, PSB Rc10, IR64-Sub1, or Matatag lines) in the following cropping season.', tag: 'Varietal Selection', tag_class: 'cultural' },
          { name: 'Fallow Period & Deep Plowing', desc: 'Implement a strict 30-day crop-free fallow period after harvest and deep-plow all ratoon growths to eliminate overwintering RTBV/RTSV viral reservoirs.', tag: 'Cultural', tag_class: 'cultural' },
        ],
      };
    } else {
      // Moderate
      return {
        chemical: [
          { name: 'Dinotefuran 20% SG', desc: 'Apply 0.5–1.0 g/L. Fast-acting 3rd-generation neonicotinoid with systemic and translaminar activity against leafhopper nymphs and adults.', tag: 'Insecticide', tag_class: 'bactericide' },
          { name: 'Clothianidin + Pymetrozine', desc: 'Apply 1.0 g/L. Paralyzes insect feeding mouthparts and arrests vector transmission immediately.', tag: 'Insecticide', tag_class: 'bactericide' },
          { name: 'Buprofezin 25% SC', desc: 'Apply 1.5–2.0 ml/L. Insect growth regulator (IGR) that inhibits nymphal molting of leafhopper vectors.', tag: 'IGR', tag_class: 'bactericide' },
        ],
        organic: [
          { name: 'Selective Rogueing', desc: 'Uproot and bury individual severely yellowed hills displaying distinct stunting to reduce field viral inoculum sources.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Neem Seed Kernel Extract (NSKE 5%)', desc: 'Spray 5% neem extract to act as an antifeedant and oviposition deterrent against vectors.', tag: 'Biological', tag_class: 'biological' },
          { name: 'Water Management', desc: 'Maintain shallow water depth (2–3 cm) to hinder leafhopper nymph movement between tillers.', tag: 'Cultural', tag_class: 'cultural' },
        ],
      };
    }
  }
  if (key === 'sheath_blight') {
    if (severity === 'mild') {
      return {
        chemical: [
          { name: 'Validamycin 3% L (Sheathmar / Validacin)', desc: 'Apply 2.0–2.5 ml/L foliar spray targeted at the lower canopy/culm base. Highly effective antibiotic fungicide that halts Rhizoctonia hyphal elongation.', tag: 'Bio-Fungicide', tag_class: 'fungicide' },
          { name: 'Hexaconazole 5% SC (Contaf)', desc: 'Apply 1.5–2.0 ml/L spray to arrest mycelial growth on lower leaf sheaths.', tag: 'Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Canopy Aeration & Proper Spacing', desc: 'Maintain 20x20 cm plant spacing to improve sunlight penetration and air circulation across the lower culm.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Trichoderma viride / harzianum', desc: 'Apply antagonistic bio-agent foliar/soil drench at 5–10 g/L to biologically suppress Rhizoctonia sclerotia.', tag: 'Biological', tag_class: 'biological' },
          { name: 'Potassium & Silicon Amendment', desc: 'Apply Muriate of Potash (30–40 kg K₂O/ha) and Carbonized Rice Hull (CRH) to toughen sheath epidermal cell walls.', tag: 'Nutritional', tag_class: 'cultural' },
        ],
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          { name: 'Therapeutic Thifluzamide + Tebuconazole Tank Mix', desc: 'Emergency therapeutic spray (1.5–2.0 g/L) to salvage flag leaves and booting panicles from catastrophic lodging and blighting.', tag: 'Emergency Therapeutic', tag_class: 'fungicide' },
          { name: 'Carbendazim 50% WP + Difenoconazole', desc: 'Apply 1.5–2.0 g/L for rapid curative eradication of active ascending fungal colonies.', tag: 'Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Destroy Stricken Stubbles & Floating Sclerotia', desc: 'Skim floating sclerotia during final land leveling and burn severely infected crop residues after harvest.', tag: 'Sanitation', tag_class: 'cultural' },
          { name: 'Strict 30-Day Fallow Period & Deep Plowing', desc: 'Deep-plow stubble to bury sclerotia at least 15 cm deep where they lose viability.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Plant Tolerant Varieties Next Cropping', desc: 'Shift to certified erect-leaf, moderate-tillering tolerant varieties (NSIC Rc222, NSIC Rc216, PSB Rc14).', tag: 'Varietal Selection', tag_class: 'cultural' },
        ],
      };
    } else {
      // Moderate
      return {
        chemical: [
          { name: 'Azoxystrobin + Difenoconazole (Amistar Top 325 SC)', desc: 'Apply 1.0 ml/L spray directed at mid-canopy. Dual systemic strobilurin + triazole with powerful translaminar curative action.', tag: 'Systemic Fungicide', tag_class: 'fungicide' },
          { name: 'Thifluzamide 24% SC (Pulsor)', desc: 'Apply 0.75–1.0 ml/L. Highly potent succinate dehydrogenase inhibitor (SDHI) fungicide specifically active against Rhizoctonia sheath blight.', tag: 'Fungicide', tag_class: 'fungicide' },
          { name: 'Propiconazole 25% EC (Tilt)', desc: 'Apply 1.0 ml/L foliar spray to halt lesion ascension up the rice tiller.', tag: 'Fungicide', tag_class: 'fungicide' },
        ],
        organic: [
          { name: 'Alternate Wetting and Drying (AWD)', desc: 'Drain field water intermittently for 2–3 days to reduce relative humidity inside the crop canopy.', tag: 'Water Management', tag_class: 'cultural' },
          { name: 'Complete Urea Suspension', desc: 'Halt all topdress nitrogen applications immediately to prevent succulent tissue expansion.', tag: 'Cultural', tag_class: 'cultural' },
          { name: 'Neem Seed Kernel Extract (NSKE 5%)', desc: 'Spray 5% neem extract to act as natural anti-fungal repellent and plant tonic.', tag: 'Biological', tag_class: 'biological' },
        ],
      };
    }
  }
  return {
    chemical: [
      { name: 'Preventive Mild Fungicide', desc: 'Apply mild protective spray only during prolonged wet periods.', tag: 'Fungicide', tag_class: 'fungicide' },
    ],
    organic: [
      { name: 'Good Agricultural Practices', desc: 'Maintain 20x20 cm plant spacing, balanced NPK fertilization, and clean irrigation.', tag: 'Cultural', tag_class: 'cultural' },
      { name: 'Compost & Organic Matter', desc: 'Incorporate 2-3 tons/ha well-decomposed compost into field soil.', tag: 'Cultural', tag_class: 'cultural' },
    ],
  };
}

function scanSeverityLabel(scan) {
  if (isHealthyScanResult(scan)) return 'Healthy Leaf';
  const level = resolvedSeverityLevel(scan);
  if (!level) return 'Not assessed';
  return level.charAt(0).toUpperCase() + level.slice(1);
}

function renderSeverityMeter(scan, isHealthy) {
  const meter = document.querySelector('.severity-meter');
  if (meter) meter.style.display = isHealthy ? 'none' : '';
  const notice = document.getElementById('resultSeverityUnavailable');
  const level = resolvedSeverityLevel(scan);
  updateSeverityReadout(scan, currentResultLang || 'english', level);
  if (notice) {
    notice.style.display = level ? 'none' : 'block';
    notice.textContent = 'Severity level has not been assessed.';
  }
}

function rememberScanResult(scan) {
  try {
    if (typeof sessionStorage !== 'undefined' && scan) {
      sessionStorage.setItem('oryzatix_last_scan_result', JSON.stringify(scan));
    }
  } catch (e) { }
}

function updateResultSaveStatus(scan, saving = false) {
  const saveStatus = document.getElementById('resultSaveStatus');
  const saveStatusText = document.getElementById('resultSaveStatusText');
  if (saveStatus && saveStatusText) {
    const isSaved = scan.saved === true || Number(scan.id) > 0;
    saveStatus.classList.toggle('is-saved', isSaved);
    saveStatus.classList.toggle('is-not-saved', !isSaved && !saving);
    saveStatusText.textContent = saving ? 'Saving on this device…' : isSaved
      ? (scan.local_only ? 'Saved on this device. It is not in an online account.' : 'Saved to Scan History & Records.')
      : (currentUser
        ? (scan.local_only ? 'The result was shown but could not be saved on this device.' : 'This scan could not be saved to your records. Please try again.')
        : 'Sign in to save this scan to your history.');
    saveStatus.style.display = 'flex';
  }
}

function applyScanResult(scan, { saving = false, freshScan = false } = {}) {
  currentScanResult = scan;
  rememberScanResult(scan);
  updateResultSaveStatus(scan, saving);

  const imgCard = document.getElementById('resultImageCard');
  if (imgCard) {
    imgCard.classList.remove('disease-blast', 'disease-blb', 'disease-healthy');
    const lower = (scan.disease || '').toLowerCase();
    let cls = 'disease-blast';
    if (lower.includes('blight') || lower.includes('blb') || lower.includes('brown')) cls = 'disease-blb';
    else if (lower.includes('healthy')) cls = 'disease-healthy';
    imgCard.classList.add(cls);
  }

  const icon = document.getElementById('resultImageCardIcon');
  if (icon && imgCard) {
    const rawImageUrl = scan.image_url || lastScannedLeafBlobUrl;
    const resolvedUrl = resolveClientImageUrl(rawImageUrl);
    if (resolvedUrl) {
      icon.style.display = 'none';
      let img = imgCard.querySelector('img.result-uploaded-img');
      if (!img) {
        img = document.createElement('img');
        img.className = 'result-uploaded-img';
        img.style.position = 'absolute';
        img.style.inset = '0';
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'contain';
        imgCard.insertBefore(img, imgCard.firstChild);
      }
      img.alt = (scan.disease || 'Rice leaf') + ' detection image';
      img.onerror = function() {
        if (lastScannedLeafBlobUrl && this.src !== lastScannedLeafBlobUrl) {
          this.src = lastScannedLeafBlobUrl;
        } else {
          this.remove();
          icon.style.display = '';
        }
      };
      img.src = resolvedUrl;
    } else {
      icon.style.display = '';
      const existing = imgCard.querySelector('img.result-uploaded-img');
      if (existing) existing.remove();
    }
  }

  const isHealthy = isHealthyScanResult(scan);
  const conf = document.getElementById('resultConfidence');
  if (conf) {
    conf.style.display = 'none';
  }
  const date = document.getElementById('resultDateTag');
  if (date) date.textContent = scan.date || 'Today';

  const diag = document.getElementById('resultDiagnosis');
  const diagIcon = document.getElementById('resultDiagIcon');
  if (diag && diagIcon) {
    diag.classList.remove('warning', 'safe');
    diagIcon.classList.remove('warn', 'ok');
    if (isHealthy) {
      diag.classList.add('safe');
      diagIcon.classList.add('ok');
    } else {
      diag.classList.add('warning');
      diagIcon.classList.add('warn');
    }

    const illustration = getDiseaseCartoonName(scan.disease_key || scan.disease);
    let illustrationImage = diagIcon.querySelector('img');
    if (!illustrationImage) {
      illustrationImage = document.createElement('img');
      illustrationImage.width = 48;
      illustrationImage.height = 48;
      diagIcon.replaceChildren(illustrationImage);
    }
    illustrationImage.src = diagIcon.dataset.imageBase + '/' + illustration + '-cartoon.png';
    illustrationImage.alt = (scan.disease || 'Rice leaf') + ' illustration';
  }

  renderSeverityMeter(scan, isHealthy);

  const dname = document.getElementById('resultDiseaseName');
  if (dname) dname.textContent = isHealthy ? 'Healthy Rice Leaf' : (scan.disease || 'Disease result unavailable');

  const sciname = document.getElementById('resultScientificName');
  if (sciname) {
    sciname.innerHTML = isHealthy ? 'No pathogens detected · Optimal Vegetative Crop Health' : (scan.scientific ? 'Caused by <em>' + scan.scientific + '</em>' : 'Symptoms evaluated by MobileNet convolutional neural network.');
  }

  // Set initial symptoms language to English
  currentResultLang = 'english';

  renderResultLanguage();

  showScreen('results', { freshScan });
  if (freshScan) dname?.focus({ preventScroll: true });
  if (!saving) {
    loadHomeRecentScans();
    loadHistory();
  }
}

let currentResultLang = 'english';

const RESULT_TRANSLATIONS = {
  diseases: {
    blast: {
      tagalog: {
        symptoms: {
          mild: 'Maagang yugto: may maliliit na kayumangging tuldok at hugis-diamanteng sugat sa dahon. Malusog at buo pa ang karamihan ng tanim. Mag-spray agad ng Tricyclazole o Isoprothiolane bilang proteksyon.',
          moderate: 'Katamtamang yugto: aktibong hugis-bangkang sugat (spindle-shaped lesions) na may abong gitna at mapulang gilid na nagdurugtong. Mag-spray ng Azoxystrobin + Difenoconazole at itigil ang sobrang Urea.',
          severe: 'Malalang yugto: malawak na pagkasunog ng mga dahon (burnt appearance), collar rot, at matinding panganib ng neck blast sa uhay. Mag-spray agad ng therapeutic systemic fungicide.'
        }
      },
      english: {
        symptoms: {
          mild: 'Early blast stage: small initial brown specks and pinhead-sized diamond spots on leaf blades with mostly green intact canopy. Apply preventive Tricyclazole or Isoprothiolane.',
          moderate: 'Moderate blast stage: active spindle-shaped lesions with necrotic gray centers and reddish-brown margins coalescing across leaves. Spray Azoxystrobin + Difenoconazole and suspend nitrogen topdressing.',
          severe: 'Severe blast stage: extensive coalesced lesions, scorched/burnt foliage appearance, collar rot, and acute danger of neck and panicle blast failure. Apply therapeutic systemic fungicide immediately.'
        }
      }
    },
    blb: {
      tagalog: {
        symptoms: {
          mild: 'Maagang yugto ng impeksyon: may bahagyang paninilaw at panunuyo sa dulo at gilid ng dahon. Agarang kontrolin gamit ang Copper Hydroxide bago kumalat sa buong taniman.',
          moderate: 'Katamtamang yugto: may kapansin-pansing kulot at mala-alon na paninilaw na bumababa sa ugat ng dahon. Mag-spray ng Streptomycin Sulfate / Zinc Thiazole at patuyuin ang bukid nang 2-3 araw.',
          severe: 'Malalang yugto: malawak na panunuyo, abo/puting patay na tisyu ng dahon (kresek stage) na humahadlang sa photosynthesis. Mag-apply ng emergency therapeutic bactericide at itigil ang abono ng Urea.'
        }
      },
      english: {
        symptoms: {
          mild: 'Early infection stage: minor yellowing and water-soaked margins at leaf tips. Apply preventive Copper Hydroxide immediately to halt further spread.',
          moderate: 'Intermediate stage: prominent wavy water-soaked margins extending down leaf veins. Spray Streptomycin Sulfate / Zinc Thiazole and drain paddy water for 2–3 days.',
          severe: 'Advanced severe stage: extensive blighted, grayish-white necrotic tissue with severe photosynthetic disruption. Apply therapeutic bactericide and immediately suspend nitrogen fertilization.'
        }
      }
    },
    brown_spot: {
      tagalog: {
        symptoms: {
          mild: 'Maagang yugto: maliliit na bilog na kayumangging batik sa dahon dahil sa kakulangan sa sustansya (Potassium/Zinc). Mag-abono ng Muriate of Potash (0-0-60) at mag-spray ng Mancozeb.',
          moderate: 'Katamtamang yugto: malalaking bilog o hugis-itlog na mantsang kayumanggi na may manilaw-nilaw na paligid (chlorotic halo). Mag-spray ng Tebuconazole o Propiconazole at isagawa ang AWD patubig.',
          severe: 'Malalang yugto: malalaking patay na tisyu sa dahon at panunuyo ng uhay (pecky rice grain rot). Mag-spray ng Propiconazole + Difenoconazole tank mix at maglagay ng organikong pataba sa susunod na cropping.'
        }
      },
      english: {
        symptoms: {
          mild: 'Early brown spot stage: scattered small circular brown specks indicating soil nutrient stress. Apply Muriate of Potash (0-0-60) and spray Mancozeb.',
          moderate: 'Moderate brown spot stage: prominent oval to circular dark brown lesions with yellow chlorotic halos. Spray Tebuconazole or Propiconazole and practice AWD water management.',
          severe: 'Severe brown spot stage: extensive dark brown necrotic patches, leaf withering, and grain infection leading to pecky rice. Spray Propiconazole + Difenoconazole tank mix and incorporate organic compost.'
        }
      }
    },
    tungro: {
      tagalog: {
        symptoms: {
          mild: 'Maagang yugto ng impeksyon: bahagyang paninilaw sa dulo ng itaas na dahon. Kontrolin agad ang berdeng ngusong damo (Green Leafhopper) gamit ang Imidacloprid o Thiamethoxam.',
          moderate: 'Katamtamang yugto: kapansin-pansing dilaw-kahel (yellow-orange) na kulay sa mga dahon at may senyales ng pagkabansot ng suwi. Mag-spray ng Dinotefuran o Clothianidin at magkabit ng yellow sticky traps.',
          severe: 'Malalang yugto: matingkad na kahel na paninilaw, matinding pagkabansot, kakaunting suwi, at hindi paglabas ng uhay. Bunutin at sunugin ang mga grabeng apektadong tumpok (rogueing) upang hindi mahawa ang buong bukid.'
        }
      },
      english: {
        symptoms: {
          mild: 'Early viral infection stage: light yellowing restricted to leaf tips. Control green leafhopper vectors immediately with Imidacloprid or Thiamethoxam.',
          moderate: 'Moderate stage: pronounced yellow-orange discoloration extending across leaf blade with visible plant stunting. Spray Dinotefuran or Clothianidin and deploy yellow sticky traps.',
          severe: 'Severe viral stage: intense orange-yellow discoloration, severe stunting, compact tillers, and failure of panicle emergence. Pull out and destroy severely infected hills (rogueing) to protect the crop.'
        }
      }
    },
    sheath_blight: {
      tagalog: {
        symptoms: {
          mild: 'Maagang yugto: may hugis-itlog na kulay berdeng-abo na basa-basang sugat (water-soaked lesions) sa ibaba ng puno malapit sa tubig. Mag-spray agad ng Validamycin 3% L o Hexaconazole bilang proteksyon.',
          moderate: 'Katamtamang yugto: may mala-balat ng ahas (snake-skin pattern) na mga sugat na may maputing gitna at mamulang kayumangging gilid na umaakyat sa itaas na dahon. Mag-spray ng Azoxystrobin + Difenoconazole o Thifluzamide at isagawa ang AWD patubig.',
          severe: 'Malalang yugto: umabot na ang mga sugat sa flag leaf sheath, nagdudulot ng paghiga ng palay (lodging), pagkabulok ng puno, at pagkasira ng uhay. Mag-spray agad ng therapeutic systemic fungicide at linisin ang bukid.'
        }
      },
      english: {
        symptoms: {
          mild: 'Early stage: initial oval greenish-gray water-soaked spots on leaf sheaths near the water level. Apply preventive Validamycin or Hexaconazole.',
          moderate: 'Moderate stage: characteristic irregular ellipsoid snake-skin lesions ascending to upper sheaths and leaves. Spray Azoxystrobin + Difenoconazole or Thifluzamide and practice AWD irrigation.',
          severe: 'Severe stage: extensive blighting reaching flag leaf sheaths, causing widespread lodging, tiller death, and sclerotial formation. Apply emergency therapeutic systemic fungicide.'
        }
      }
    },
    healthy: {
      tagalog: {
        symptoms: 'Malusog at berde ang dahon ng palay. Walang anumang fungal lesions, bacterial streaks, o viral discoloration na natukoy. Ipagpatuloy ang Good Agricultural Practices (GAP) tulad ng balanseng pataba (NPK), tamang patubig (AWD), at regular na pagmamasid sa bukid.'
      },
      english: {
        symptoms: 'The rice leaf is healthy and vibrant green. No fungal lesions, bacterial streaks, or viral discoloration detected. Continue Good Agricultural Practices (GAP) such as balanced NPK fertilization, AWD irrigation, and regular field monitoring.'
      }
    }
  }
};

// General facts for each disease. They hold at any severity level and contain no doses.
const DISEASE_OVERVIEW = {
  blast: {
    english: {
      symptoms: 'Diamond-shaped spots with gray or whitish centers and brown to reddish borders. Spots can join and dry out the leaf. The collar, nodes and neck of the panicle can also be infected.',
      cause: 'Caused by the fungus Magnaporthe oryzae (Pyricularia oryzae). Spores travel by wind and thrive in cool, humid weather, long leaf wetness from rain or dew, and fields with excess nitrogen fertilizer.',
      impact: 'Damaged leaves make less food for the grain. Infection at the neck can leave panicles with empty grains. It spreads fast in humid weather, on leaves that stay wet, and with too much nitrogen.',
      care: [
        ['Stop extra nitrogen', 'Hold urea for now. Later, split it into small applications using the Leaf Color Chart.'],
        ['Keep water in the field', 'Do not let the field dry out. Drought stress makes blast worse.'],
        ['Check the field often', 'Look at nearby plants every few days, especially before the panicles come out.'],
      ],
      ask: 'Fungicides with tricyclazole or isoprothiolane.',
    },
    tagalog: {
      symptoms: 'Hugis-diyamanteng batik na abo o maputi ang gitna at kayumanggi o mapula ang gilid. Maaaring magdugtong ang mga batik at matuyo ang dahon. Maaari ring tamaan ang leeg ng dahon, mga buko, at leeg ng uhay.',
      cause: 'Dulot ng amag na Magnaporthe oryzae (Pyricularia oryzae). Dinadala ng hangin ang mga spore at mabilis dumami kapag malamig at mahalumigmig ang panahon, matagal na basa ang dahon mula sa ulan o hamog, at sobra ang patabang nitrogen.',
      impact: 'Humihina ang paggawa ng pagkain ng dahon para sa butil. Kapag tinamaan ang leeg ng uhay, maaaring maging ipa ang mga butil. Mabilis itong kumalat kapag mahalumigmig, matagal na basa ang dahon, at sobra ang nitrogen.',
      care: [
        ['Itigil muna ang dagdag na nitrogen', 'Huwag munang maglagay ng urea. Sa susunod, hatiin ito sa maliliit na lagay gamit ang Leaf Color Chart.'],
        ['Panatilihing may tubig ang bukid', 'Huwag hayaang matuyo ang bukid. Lumalala ang blast kapag kulang sa tubig.'],
        ['Suriin nang madalas ang bukid', 'Tingnan ang mga katabing tanim tuwing ilang araw, lalo na bago lumabas ang uhay.'],
      ],
      ask: 'Mga fungicide na may tricyclazole o isoprothiolane.',
    },
  },
  blb: {
    english: {
      symptoms: 'Yellow to straw-colored streaks with wavy edges that start at the leaf tip or sides and move down. Young plants may wilt. Milky drops may appear on the leaves in the early morning.',
      cause: 'Caused by the bacterium Xanthomonas oryzae pv. oryzae. It enters through natural leaf openings or wounds and spreads quickly via wind-driven rain, typhoons, irrigation water, and infected stubbles.',
      impact: 'Leaves dry early, so plants make less food and the grains fill poorly. Losses are higher when young plants are infected. It spreads through wind-blown rain, irrigation water and wounds on the leaves.',
      care: [
        ['Stop extra nitrogen', 'Hold urea for now. Too much nitrogen makes the disease worse.'],
        ['Drain the field for a few days', 'Let standing water out, and avoid sending it into healthy fields.'],
        ['Stay out while leaves are wet', 'Walking through wet plants can carry the bacteria to healthy ones.'],
      ],
      ask: 'Copper-based products. Sprays may slow the disease but do not cure infected leaves.',
    },
    tagalog: {
      symptoms: 'Dilaw hanggang kulay-dayaming guhit na maalon ang gilid, nagsisimula sa dulo o tabi ng dahon at bumababa. Maaaring malanta ang batang tanim. Maaaring may mala-gatas na patak sa dahon sa madaling-araw.',
      cause: 'Dulot ng bakteryang Xanthomonas oryzae pv. oryzae. Pumapasok ito sa mga natural na butas o sugat ng dahon at mabilis kumalat sa pamamagitan ng ulang may hangin, bagyo, tubig-irigasyon, at mga tirang dayaming may sakit.',
      impact: 'Maagang natutuyo ang dahon kaya kulang ang pagkain ng tanim at hindi napupuno ang butil. Mas malaki ang lugi kapag batang tanim ang tinamaan. Kumakalat ito sa ulang may hangin, tubig-irigasyon, at sugat sa dahon.',
      care: [
        ['Itigil muna ang dagdag na nitrogen', 'Huwag munang maglagay ng urea. Lumalala ang sakit kapag sobra ang nitrogen.'],
        ['Patuyuin ang bukid nang ilang araw', 'Alisin ang nakatayong tubig, at iwasang paagusin ito sa malulusog na bukid.'],
        ['Huwag pumasok habang basa ang dahon', 'Maaaring madala ang bakterya sa malulusog na tanim kapag dumaan sa basang palay.'],
      ],
      ask: 'Mga produktong may tanso (copper). Maaaring pabagalin ng spray ang sakit pero hindi nito ginagamot ang dahong may impeksyon.',
    },
  },
  brown_spot: {
    english: {
      symptoms: 'Many small round to oval brown spots on the leaves. Larger spots may have a gray center and a yellow ring. Spots can also appear on the grain husks.',
      cause: 'Caused by the fungus Bipolaris oryzae (Cochliobolus miyabeanus). It is carried on infected seed and crop debris, and commonly develops in nutrient-deficient soil (low potassium or silicon) and drought-stressed fields.',
      impact: 'Infected seedlings may weaken or die, and grains can be light, spotted and lower in quality. It is more common in poor soil, in fields that dry out, and when infected seed is used.',
      care: [
        ['Feed the soil correctly', 'Have the soil tested. Brown spot often points to low potassium, silicon or other nutrients.'],
        ['Avoid drought stress', 'Water the field before the plants show stress.'],
        ['Use clean seed next season', 'Plant certified seed, and clear infected straw and weeds after harvest.'],
      ],
      ask: 'Fungicides with mancozeb or propiconazole, after the soil problem is checked.',
    },
    tagalog: {
      symptoms: 'Maraming maliliit na bilog hanggang hugis-itlog na kayumangging batik sa dahon. Ang malalaking batik ay maaaring may abong gitna at dilaw na paligid. Maaari ring magkabatik ang balat ng butil.',
      cause: 'Dulot ng amag na Bipolaris oryzae (Cochliobolus miyabeanus). Nananatili ito sa may sakit na binhi at tirang dayami, at madalas lumitaw sa lupang kulang sa sustansya (mababang potassium o silicon) at sa bukid na kinakapos sa tubig.',
      impact: 'Maaaring humina o mamatay ang punla, at maging magaan, may batik, at mababa ang kalidad ng butil. Mas karaniwan ito sa lupang kulang sa sustansya, sa bukid na natutuyuan, at kapag may sakit ang binhi.',
      care: [
        ['Itama ang sustansya ng lupa', 'Ipasuri ang lupa. Madalas na senyales ang brown spot ng kulang na potassium, silicon, o ibang sustansya.'],
        ['Iwasang matuyuan ang tanim', 'Patubigan ang bukid bago pa magpakita ng pagkauhaw ang palay.'],
        ['Gumamit ng malinis na binhi sa susunod', 'Magtanim ng sertipikadong binhi, at alisin ang dayami at damong may sakit pagkatapos ng ani.'],
      ],
      ask: 'Mga fungicide na may mancozeb o propiconazole, pagkatapos masuri ang problema sa lupa.',
    },
  },
  tungro: {
    english: {
      symptoms: 'Leaves turn yellow to orange, starting from the tip. Plants are short and have fewer tillers.',
      cause: 'Caused by two viruses (Rice tungro bacilliform virus and Rice tungro spherical virus) transmitted by green leafhoppers (Nephotettix spp.). Asynchronous planting and nearby infected ratoon or volunteer rice help the insects spread it.',
      impact: 'Flowering is late, and panicles are small with many empty grains. Losses are highest when plants are infected early. Green leafhoppers carry the virus from plant to plant.',
      care: [
        ['Remove infected plants early', 'If only a few hills are affected, pull them out and bury them away from the field.'],
        ['Check for green leafhoppers', 'Look at the plants and field edges. Controlling the insect limits new infections.'],
        ['Plant together next season', 'Plant at the same time as your neighbors and choose a tungro-resistant variety.'],
      ],
      ask: 'Insecticides for green leafhoppers. No spray cures a plant that already has the virus.',
    },
    tagalog: {
      symptoms: 'Naninilaw hanggang nagiging kahel ang dahon, simula sa dulo. Bansot ang tanim at kakaunti ang suwi.',
      cause: 'Dulot ng dalawang virus (Rice tungro bacilliform virus at Rice tungro spherical virus) na ikinakalat ng berdeng leafhopper (Nephotettix spp.). Nakatutulong sa pagkalat nito ang hindi sabay-sabay na pagtatanim at ang kalapit na tirang palay o suwing may sakit.',
      impact: 'Huli ang pamumulaklak, at maliit ang uhay na maraming ipa. Pinakamalaki ang lugi kapag maagang tinamaan ang tanim. Dala ng berdeng leafhopper ang virus mula sa isang tanim papunta sa iba.',
      care: [
        ['Bunutin agad ang may sakit', 'Kung iilang tumpok lang ang apektado, bunutin at ibaon ang mga ito nang malayo sa bukid.'],
        ['Bantayan ang berdeng leafhopper', 'Tingnan ang mga tanim at gilid ng bukid. Nababawasan ang bagong impeksyon kapag nakokontrol ang insekto.'],
        ['Magsabay-sabay ng tanim sa susunod', 'Sumabay sa pagtatanim ng mga kapitbahay at pumili ng uring matibay sa tungro.'],
      ],
      ask: 'Mga insecticide para sa berdeng leafhopper. Walang spray na gumagamot sa tanim na may virus na.',
    },
  },
  sheath_blight: {
    english: {
      symptoms: 'Oval greenish-gray spots on the leaf sheath near the water line. They grow into patches with whitish centers and brown borders, and can climb to the upper leaves.',
      cause: 'Caused by the soil-borne fungus Rhizoctonia solani. Hard fungal bodies (sclerotia) survive in soil and floating straw, then infect rice under high humidity, dense canopy spacing, and heavy nitrogen application.',
      impact: 'Lower leaves die, stems weaken and may fall over, and grains fill poorly. It spreads in thick plantings, in humid weather and with too much nitrogen.',
      care: [
        ['Stop extra nitrogen', 'Hold urea for now. Thick, soft growth helps the fungus spread.'],
        ['Let air move between plants', 'Remove weeds now, and use wider spacing next season.'],
        ['Clean up after harvest', 'Remove infected straw and floating debris, where the fungus survives.'],
      ],
      ask: 'Fungicides with validamycin or hexaconazole.',
    },
    tagalog: {
      symptoms: 'Hugis-itlog na berdeng-abong batik sa kaluban ng dahon malapit sa tubig. Lumalaki ito at nagiging maputi ang gitna at kayumanggi ang gilid, at maaaring umakyat sa itaas na dahon.',
      cause: 'Dulot ng amag sa lupa na Rhizoctonia solani. Nananatili ang matitigas na sclerotia sa lupa at lumulutang na dayami, at umaatake sa palay kapag mataas ang halumigmig, masyadong masinsin ang tanim, at mabigat ang lagay ng nitrogen.',
      impact: 'Namamatay ang ibabang dahon, humihina at maaaring humiga ang puno, at hindi napupuno ang butil. Kumakalat ito sa masisinsing tanim, mahalumigmig na panahon, at sobrang nitrogen.',
      care: [
        ['Itigil muna ang dagdag na nitrogen', 'Huwag munang maglagay ng urea. Nakatutulong sa amag ang makapal at malambot na tubo.'],
        ['Padaluyin ang hangin sa pagitan ng tanim', 'Alisin ang damo ngayon, at luwagan ang agwat ng tanim sa susunod.'],
        ['Maglinis pagkatapos ng ani', 'Alisin ang dayaming may sakit at mga lumulutang na dumi kung saan nabubuhay ang amag.'],
      ],
      ask: 'Mga fungicide na may validamycin o hexaconazole.',
    },
  },
};

function toggleResultSymptomsTranslation() {
  currentResultLang = currentResultLang === 'english' ? 'tagalog' : 'english';
  if (typeof stopAiSpeech === 'function') {
    stopAiSpeech();
  }
  renderResultLanguage();
}

function setResultLanguage(lang) {
  currentResultLang = lang;
  if (typeof stopAiSpeech === 'function') {
    stopAiSpeech();
  }
  renderResultLanguage();
}

function renderResultLanguage() {
  if (!currentScanResult) return;
  const scan = currentScanResult;
  const lang = currentResultLang || 'english';
  updateSeverityReadout(scan, lang);
  const isHealthy = isHealthyScanResult(scan);
  const severityNeedsAssessment = !isHealthy && !canUseSeverityForGuidance(scan);
  const diseaseData = RESULT_TRANSLATIONS.diseases[isHealthy ? 'healthy' : scan.disease_key];
  const localized = diseaseData?.[lang] || diseaseData?.english || {};

  // Disease Name & Scientific Subtitle stay constant
  const dname = document.getElementById('resultDiseaseName');
  if (dname) dname.textContent = isHealthy ? 'Healthy Rice Leaf' : (scan.disease || 'Disease result unavailable');

  const sciname = document.getElementById('resultScientificName');
  if (sciname) {
    sciname.innerHTML = isHealthy ? 'Photo classified as a healthy rice leaf' : (scan.scientific ? 'Associated with <em>' + escapeHtml(scan.scientific) + '</em>' : '');
  }

  // Symptoms, Cause, and Field Impact heading & text (translates between EN/TL)
  const symptomsHeading = document.getElementById('resultSymptomsHeading');
  if (symptomsHeading) {
    symptomsHeading.textContent = lang === 'tagalog'
      ? 'Mga Sintomas, Sanhi, at Epekto sa Bukid'
      : 'Symptoms, Cause, and Field Impact';
  }

  const symptomsText = document.getElementById('resultSymptomsText');
  if (symptomsText) {
    let symp = '';
    if (isHealthy) {
      symp = localized.symptoms;
    } else if (!severityNeedsAssessment && localized.symptoms) {
      const sevKey = resolvedSeverityLevel(scan);
      symp = localized.symptoms[sevKey] || localized.symptoms.moderate || '';
    }
    const overview = isHealthy ? null : DISEASE_OVERVIEW[scan.disease_key]?.[lang];
    const causeLabel = lang === 'tagalog' ? 'Sanhi: ' : 'Cause: ';
    const impactLabel = lang === 'tagalog' ? 'Epekto sa bukid: ' : 'Field impact: ';
    symptomsText.style.whiteSpace = 'pre-line';
    symptomsText.textContent = overview
      ? [
          overview.symptoms,
          overview.cause ? causeLabel + overview.cause : '',
          impactLabel + overview.impact,
          symp,
        ].filter(Boolean).join('\n\n')
      : symp || scan.symptoms || '';
  }

  // Translation button label in Symptoms card footer
  const transBtnText = document.getElementById('resultTranslateBtnText');
  if (transBtnText) {
    transBtnText.textContent = lang === 'english' ? 'Translate to Tagalog' : 'Translate to English';
  }

  // Read button label remains permanently 'Read' (or 'Stop' when speaking)
  const speakBtnText = document.getElementById('resultSpeakBtnText');
  if (speakBtnText) {
    const isSpeaking = window.speechSynthesis && window.speechSynthesis.speaking;
    speakBtnText.textContent = isSpeaking ? 'Stop' : 'Read';
  }

  // Render prominent treatment suggestions & staff advisory on the result card
  renderResultTreatments(scan, lang);
}

function renderResultTreatments(scan, lang) {
  const container = document.getElementById('resultTreatmentItemsList');
  const cardHeading = document.getElementById('resultTreatmentCardHeading');
  const guideLink = document.getElementById('resultTreatmentGuideLinkText');
  const advisoryBox = document.getElementById('resultStaffAdvisoryBox');
  const advisoryText = document.getElementById('resultStaffAdvisoryText');
  const advisoryHeader = document.getElementById('resultStaffAdvisoryHeader');

  if (cardHeading) {
    cardHeading.textContent = lang === 'tagalog' ? 'Mga Mungkahing Gamot at Hakbang na Ilalagay' : 'Recommended Treatments & What to Apply';
  }
  if (guideLink) {
    guideLink.textContent = lang === 'tagalog' ? 'Buong Gabay at Dosis' : 'Full Guide & Dosage';
  }
  if (advisoryHeader) {
    advisoryHeader.textContent = lang === 'tagalog' ? 'Opisyal na Payo mula sa Agriculturist / Staff' : 'Official Agronomist Advisory';
  }

  // Handle Staff Advisory
  const staffNotes = scan ? (scan.notes || scan.advisory || scan.staff_notes || '') : '';
  if (advisoryBox && advisoryText) {
    if (staffNotes && staffNotes.trim()) {
      advisoryBox.style.display = 'block';
      advisoryText.textContent = staffNotes.trim();
    } else {
      advisoryBox.style.display = 'none';
      advisoryText.textContent = '';
    }
  }

  if (!container) return;

  const isHealthy = isHealthyScanResult(scan);
  if (isHealthy) {
    container.innerHTML = `
      <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:10px; padding:14px; display:flex; align-items:flex-start; gap:12px;">
        <span style="display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; border-radius:50%; background:#22c55e; color:#fff; flex-shrink:0;">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
        </span>
        <div>
          <h5 style="margin:0 0 4px; font-size:14px; font-weight:700; color:#15803d;">
            ${lang === 'tagalog' ? 'Malusog ang Tanim at Walang Sakit' : 'Optimal Vegetative Crop Health'}
          </h5>
          <p style="margin:0; font-size:13px; color:#166534; line-height:1.5;">
            ${lang === 'tagalog' ? 'Ipagpatuloy ang Good Agricultural Practices (GAP): balanseng pataba (NPK), tamang patubig (AWD), at regular na pagmamasid sa bukid.' : 'Continue standard Good Agricultural Practices (GAP): balanced NPK fertilization, Alternate Wetting and Drying (AWD) irrigation, and routine field scouting.'}
          </p>
        </div>
      </div>
    `;
    return;
  }

  if (!scan.disease_key || !canUseSeverityForGuidance(scan)) {
    const confirmFirst = lang === 'tagalog'
      ? 'Ipakumpirma sa isang agriculturist ang sakit at antas ng tindi bago pumili ng gamot o dosis.'
      : 'Ask an agriculturist to confirm the disease and severity before choosing a treatment or dose.';
    const overview = DISEASE_OVERVIEW[scan.disease_key]?.[lang];
    if (!overview) {
      container.textContent = confirmFirst;
      return;
    }
    // The level is not confirmed, so show field care and product types, never doses.
    const item = (title, text) => `
      <div class="result-care-item">
        <span class="result-care-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-9"/><path d="M12 13C8 13 4 9 4 4c5 0 9 4 9 9z"/><path d="M12 8c2-3 5-4 8-4 0 5-4 9-8 9"/></svg></span>
        <h5>${escapeHtml(title)}</h5>
        <p>${escapeHtml(text)}</p>
      </div>`;
    container.innerHTML = `
      <h5 class="result-care-heading">${lang === 'tagalog' ? 'Pangangalaga sa bukid' : 'Field care'}</h5>
      <div class="result-care-grid">${overview.care.map(([title, text]) => item(title, text)).join('')}</div>
      <h5 class="result-care-heading">${lang === 'tagalog' ? 'Itanong sa agriculturist' : 'Ask an agriculturist about'}</h5>
      <div class="result-care-item ask"><p>${escapeHtml(overview.ask)}</p><p>${escapeHtml(confirmFirst)}</p></div>
    `;
    return;
  }
  const data = getLocalizedTreatmentsData(scan.disease_key, resolvedSeverityLevel(scan), lang);
  let html = '';

  // Chemical Treatments / Recommended Sprays
  if (data.chemical && data.chemical.length) {
    html += `
      <div style="margin-bottom:4px;">
        <div style="display:flex; align-items:center; gap:6px; margin-bottom:8px;">
          <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; padding:3px 8px; border-radius:4px; background:#fee2e2; color:#b91c1c;">
            ${lang === 'tagalog' ? 'Mungkahing Gamot / Kemikal na I-spray' : 'Recommended Chemical Spray & Dosage'}
          </span>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${data.chemical.map(item => `
            <div style="background:#fff; border:1px solid #fecaca; border-radius:10px; padding:12px 14px; box-shadow:0 1px 2px rgba(0,0,0,0.02);">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px; flex-wrap:wrap;">
                <h5 style="margin:0; font-size:13.5px; font-weight:700; color:#991b1b;">${escapeHtml(item.name)}</h5>
                ${item.dosage ? `<span style="font-size:11.5px; font-weight:700; color:#1e3a8a; background:#dbeafe; padding:2px 8px; border-radius:12px;">${escapeHtml(item.dosage)}</span>` : ''}
              </div>
              <p style="margin:0; font-size:12.5px; color:#4b5563; line-height:1.5;">${escapeHtml(item.desc)}</p>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Organic & Cultural Management
  if (data.organic && data.organic.length) {
    html += `
      <div style="margin-top:6px;">
        <div style="display:flex; align-items:center; gap:6px; margin-bottom:8px;">
          <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; padding:3px 8px; border-radius:4px; background:#dcfce7; color:#15803d;">
            ${lang === 'tagalog' ? 'Organiko at Wastong Pamamahala sa Bukid' : 'Organic & Cultural Farm Practices'}
          </span>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${data.organic.map(item => `
            <div style="background:#fff; border:1px solid #bbf7d0; border-radius:10px; padding:12px 14px; box-shadow:0 1px 2px rgba(0,0,0,0.02);">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px; flex-wrap:wrap;">
                <h5 style="margin:0; font-size:13.5px; font-weight:700; color:#166534;">${escapeHtml(item.name)}</h5>
                <span style="font-size:11px; font-weight:600; color:#15803d; background:#f0fdf4; border:1px solid #86efac; padding:2px 8px; border-radius:12px;">${escapeHtml(item.tag || 'Action')}</span>
              </div>
              <p style="margin:0; font-size:12.5px; color:#4b5563; line-height:1.5;">${escapeHtml(item.desc)}</p>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Cultural Management Practices
  const mPractices = (scan && scan.management_practices) || (data && data.management_practices);
  if (mPractices && mPractices.length) {
    html += `
      <div style="margin-top:10px;">
        <div style="display:flex; align-items:center; gap:6px; margin-bottom:8px;">
          <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; padding:3px 8px; border-radius:4px; background:#e0f2fe; color:#0369a1;">
            ${lang === 'tagalog' ? 'Wastong Pamamahala at Pag-iingat sa Bukid' : 'Field Management & Cultural Practices'}
          </span>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${mPractices.map(item => `
            <div style="background:#fff; border:1px solid #bae6fd; border-radius:10px; padding:12px 14px; box-shadow:0 1px 2px rgba(0,0,0,0.02);">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px; flex-wrap:wrap;">
                <h5 style="margin:0; font-size:13.5px; font-weight:700; color:#0369a1;">${escapeHtml(item.practice || item.name || '')}</h5>
                <span style="font-size:11px; font-weight:600; color:#0284c7; background:#f0f9ff; border:1px solid #7dd3fc; padding:2px 8px; border-radius:12px;">${escapeHtml(item.category || item.tag || 'Management')}</span>
              </div>
              <p style="margin:0; font-size:12.5px; color:#4b5563; line-height:1.5;">${escapeHtml(item.desc || '')}</p>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Agricultural Strategies for High Productivity & Fruitful Harvests
  const agStrategies = (scan && scan.agricultural_strategies) || (data && data.agricultural_strategies);
  if (agStrategies && agStrategies.length) {
    html += `
      <div style="margin-top:10px;">
        <div style="display:flex; align-items:center; gap:6px; margin-bottom:8px;">
          <span style="font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.5px; padding:3px 8px; border-radius:4px; background:#fef3c7; color:#b45309;">
            ${lang === 'tagalog' ? 'Estratehiya sa Pagsasaka para sa Masaganang Ani' : 'Agricultural Strategies for Fruitful Harvests'}
          </span>
        </div>
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${agStrategies.map(item => `
            <div style="background:#fff; border:1px solid #fde68a; border-radius:10px; padding:12px 14px; box-shadow:0 1px 2px rgba(0,0,0,0.02);">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:4px; flex-wrap:wrap;">
                <h5 style="margin:0; font-size:13.5px; font-weight:700; color:#b45309;">${escapeHtml(item.strategy || item.name || '')}</h5>
                <span style="font-size:11px; font-weight:600; color:#d97706; background:#fffbeb; border:1px solid #fcd34d; padding:2px 8px; border-radius:12px;">${escapeHtml(item.category || item.tag || 'Strategy')}</span>
              </div>
              <p style="margin:0; font-size:12.5px; color:#4b5563; line-height:1.5;">${escapeHtml(item.desc || '')}</p>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Productivity & Harvest Impact Banner
  const prodImpact = (scan && scan.productivity_harvest_impact) || (data && data.productivity_harvest_impact);
  if (prodImpact) {
    html += `
      <div style="margin-top:12px; background:linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%); border:1px solid #86efac; border-radius:10px; padding:12px 14px; display:flex; align-items:flex-start; gap:10px;">
        <span style="display:inline-flex; align-items:center; justify-content:center; width:24px; height:24px; border-radius:50%; background:#10b981; color:#fff; flex-shrink:0; margin-top:2px;">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
        </span>
        <div>
          <h5 style="margin:0 0 2px; font-size:12.5px; font-weight:700; color:#047857; text-transform:uppercase; letter-spacing:0.5px;">
            ${lang === 'tagalog' ? 'Inaasahang Ani at Proteksyon sa Palayan' : 'Productivity & Harvest Yield Protection'}
          </h5>
          <p style="margin:0; font-size:12.5px; color:#065f46; line-height:1.45;">
            ${escapeHtml(prodImpact)}
          </p>
        </div>
      </div>
    `;
  }

  container.innerHTML = html;
}

function getLocalizedTreatmentsData(key, severity = 'moderate', lang = 'english') {
  const isTagalog = lang === 'tagalog';

  if (key === 'blast') {
    if (severity === 'mild') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Tricyclazole 75% WP (Beam / Blast-Off)' : 'Tricyclazole 75% WP (Beam / Blast-Off)',
            dosage: isTagalog ? 'Dosis: 0.6–1.0 g / Litro ng tubig' : 'Dosage: 0.6–1.0 g / L water',
            desc: isTagalog ? 'I-spray bilang maagang proteksyon sa dahon. Pinipigilan nito ang pagdami ng spore ng amag ayon sa DA-PhilRice standard.' : 'Apply 0.6–1.0 g/L (300–400 g/ha) as early preventive foliar spray. DA-PhilRice standard systemic protective fungicide.'
          },
          {
            name: isTagalog ? 'Kasugamycin 2% SL (Kasumin)' : 'Kasugamycin 2% SL (Kasumin)',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 ml / Litro ng tubig' : 'Dosage: 1.5–2.0 ml / L water',
            desc: isTagalog ? 'Bio-fungicide na mabilis sumuot sa dahon upang mapigilan ang impeksyon bago kumalat.' : 'Apply 1.5–2.0 ml/L. Systemic protective agricultural bio-fungicide preventing fungal spore penetration.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Bawasan ang Sobrang Urea (Sundin ang Leaf Color Chart)' : 'Balanced Nitrogen (Follow Leaf Color Chart - LCC)',
            tag: isTagalog ? 'Abono' : 'Fertilization',
            desc: isTagalog ? 'Hatiin sa 3–4 na yugto ang paglalagay ng abono upang hindi maging malambot ang dahon na pabor sa sakit.' : 'Avoid excess urea application during vegetative stage. Split nitrogen fertilizer into 3–4 applications based on LCC reading.'
          },
          {
            name: isTagalog ? 'Panatilihing may Tubig (3–5 cm)' : 'Maintain Continuous Shallow Water (3–5 cm)',
            tag: isTagalog ? 'Patubig' : 'Water Management',
            desc: isTagalog ? 'Huwag hayaang matuyo ang pinitak habang nagsusuwi dahil mas mabilis kumalat ang blast kapag tagtuyot ang lupa.' : 'Do not allow the paddy field to dry out during tillering. Water-stressed paddies significantly heighten blast vulnerability.'
          }
        ]
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Therapeutic Tricyclazole + Propiconazole Tank Mix' : 'Therapeutic Tricyclazole + Propiconazole / Mancozeb Tank Mix',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 g / Litro ng tubig' : 'Dosage: 1.5–2.0 g / L water',
            desc: isTagalog ? 'Agarang emergency tank spray sa itaas na dahon at punong-uhay upang iligtas ang natitirang suwi at maiwasan ang neck blast.' : 'Emergency therapeutic tank spray (1.5–2.0 g/L) directed at upper leaves and panicle boot to save productive tillers.'
          },
          {
            name: isTagalog ? 'Carbendazim 50% WP + Epoxiconazole' : 'Carbendazim 50% WP + Epoxiconazole',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 g / Litro ng tubig' : 'Dosage: 1.5–2.0 g / L water',
            desc: isTagalog ? 'Pamatay sa kumakalat na amag sa katawan at watawat na dahon ng palay.' : 'Apply 1.5–2.0 g/L for rapid curative eradication of active sporulating mycelial masses.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Ihiwalay at Sunugin ang Grabeng Apektadong Tanim' : 'Sanitation & Removal of Blasted Residues',
            tag: isTagalog ? 'Kalinisan' : 'Sanitation',
            desc: isTagalog ? 'Alisin at sunugin ang mga natuyong dahon at dayami malayo sa palayan upang mapatay ang mga naiwang spores.' : 'Carefully collect and burn heavily blasted crop stubbles away from paddies to eradicate spore reserves.'
          },
          {
            name: isTagalog ? 'Magtanim ng Resistant Varieties (NSIC Rc222, Rc160)' : 'Plant Blast-Resistant Varieties Next Season',
            tag: isTagalog ? 'Binhi' : 'Varietal Selection',
            desc: isTagalog ? 'Sa susunod na taniman, gumamit ng sertipikadong binhi na subok na panlaban sa blast tulad ng NSIC Rc222, Rc160, o Tubigan series.' : 'Shift strictly next cropping season to certified resistant varieties such as NSIC Rc222, NSIC Rc160, or Tubigan series.'
          }
        ]
      };
    } else {
      // Moderate
      return {
        chemical: [
          {
            name: isTagalog ? 'Isoprothiolane 40% EC (Fuji-One)' : 'Isoprothiolane 40% EC (Fuji-One)',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 ml / Litro ng tubig' : 'Dosage: 1.5–2.0 ml / L water',
            desc: isTagalog ? 'Systemic fungicide na mabilis kumalat sa buong halaman para pigilan ang paglaki ng sugat sa dahon.' : 'Apply 1.5–2.0 ml/L (750–1000 ml/ha) foliar spray. Systemic fungicide that arrests active lesion expansion.'
          },
          {
            name: isTagalog ? 'Azoxystrobin + Difenoconazole (Amistar Top 325 SC)' : 'Azoxystrobin + Difenoconazole (Amistar Top 325 SC)',
            dosage: isTagalog ? 'Dosis: 1.0 ml / Litro ng tubig' : 'Dosage: 1.0 ml / L water',
            desc: isTagalog ? 'Mabisang panggamot at pampatigil sa pamumulaklak ng amag sa mga dahon.' : 'Apply 1.0 ml/L spray. Dual systemic active ingredients providing curative and anti-sporulant action.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Itigil Muna ang Paglalagay ng Urea' : 'Complete Nitrogen (Urea) Suspension',
            tag: isTagalog ? 'Abono' : 'Fertilizer Control',
            desc: isTagalog ? 'Agad na ihinto ang paglalagay ng Urea hanggang sa ganap na matuyo ang mga sugat ng blast sa palay.' : 'Immediately halt all topdressing of nitrogenous fertilizers until blast spots dry up.'
          },
          {
            name: isTagalog ? 'Mag-abono ng Potash (0-0-60 @ 30–40 kg/ha)' : 'Potassium Boost (Muriate of Potash - 0-0-60)',
            tag: isTagalog ? 'Sustansya' : 'Nutrition',
            desc: isTagalog ? 'Maglagay ng Potassium upang mapakapal at mapatibay ang mga selula ng dahon laban sa fungus.' : 'Apply 30–40 kg/ha K₂O to strengthen cell walls and enhance physiological resistance against fungal enzymes.'
          }
        ]
      };
    }
  }

  if (key === 'blb') {
    if (severity === 'mild') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Copper Hydroxide 77% WP' : 'Copper Hydroxide 77% WP',
            dosage: isTagalog ? 'Dosis: 2.0 g / Litro ng tubig' : 'Dosage: 2.0 g / L water',
            desc: isTagalog ? 'Pamatay-bakterya sa ibabaw ng dahon upang mapigilan ang pagpasok ng Xanthomonas bacteria sa mga ugat ng dahon.' : 'Apply 2.0 g/L as preventive contact foliar spray to sanitize leaf surfaces and inhibit bacterial entry.'
          },
          {
            name: isTagalog ? 'Copper Oxychloride 50% WP' : 'Copper Oxychloride 50% WP',
            dosage: isTagalog ? 'Dosis: 2.5–3.0 g / Litro ng tubig' : 'Dosage: 2.5–3.0 g / L water',
            desc: isTagalog ? 'Nagsisilbing panangga laban sa pagdami ng bacterial leaf blight.' : 'Use 2.5–3.0 g/L spray during early vegetative stage as protective barrier against Xanthomonas.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Patuyuin ang Pinitak nang 2–3 Araw' : 'Field Drainage & Humidity Control',
            tag: isTagalog ? 'Patubig' : 'Water Management',
            desc: isTagalog ? 'Alisin ang tubig sa bukid para bumaba ang humidity na paboritong tirahan ng bakterya.' : 'Drain standing water from the paddy for 2–3 days to reduce canopy relative humidity.'
          },
          {
            name: isTagalog ? 'Maglagay ng Potash at Sunog na Ipa (CRH)' : 'Potassium & Silica Fertilization',
            tag: isTagalog ? 'Lupa' : 'Soil Amendment',
            desc: isTagalog ? 'Patibayin ang kutikula ng dahon gamit ang Muriate of Potash at silica mula sa sunog na ipa.' : 'Apply Muriate of Potash (30–40 kg/ha) and silica/rice hull ash to strengthen leaf epidermal walls.'
          }
        ]
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Streptomycin-Tetracycline (200 ppm) Therapeutic Spray' : 'Therapeutic Streptomycin-Tetracycline (200 ppm)',
            dosage: isTagalog ? 'Dosis: 2.0–2.5 g / Litro ng tubig' : 'Dosage: 2.0–2.5 g / L water',
            desc: isTagalog ? 'Emergency pamatay-bakterya na nakatutok sa itaas na dahon upang maisalba ang mga suwi.' : 'Emergency therapeutic application (2.0–2.5 g/L) directed at upper foliage and flag leaves.'
          },
          {
            name: isTagalog ? 'Zinc Thiazole 20% SC + Copper Hydroxide' : 'Zinc Thiazole 20% SC + Copper Hydroxide Tank Mix',
            dosage: isTagalog ? 'Dosis: 1.5 ml + 2.0 g / Litro ng tubig' : 'Dosage: 1.5 ml + 2.0 g / L water',
            desc: isTagalog ? 'Pinagsamang systemic at contact bactericide para pigilan ang bacterial ooze.' : 'Dual-action systemic + contact application to rapidly arrest active bacterial streaming.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Patuyuin ang Lupa Hanggang Magbitak' : 'Deep Field Aeration & Sun Drying',
            tag: isTagalog ? 'Aksyong Bukid' : 'Field Action',
            desc: isTagalog ? 'Ganap na alisin ang tubig upang maaarawan ang lupa at mamatay ang bakterya.' : 'Completely drain water from the field and allow the soil surface to crack and sun-dry.'
          },
          {
            name: isTagalog ? 'Magtanim ng BLB-Resistant Varieties (Xa4/Xa7 Genes)' : 'Switch to Resistant Varieties Next Season',
            tag: isTagalog ? 'Binhi' : 'Varietal Selection',
            desc: isTagalog ? 'Magtanim ng NSIC Rc152, PSB Rc82, o IRBB varieties sa susunod na cropping.' : 'Plant certified varieties with proven multi-gene resistance (NSIC Rc152, PSB Rc82, or IRBB varieties).'
          }
        ]
      };
    } else {
      // Moderate
      return {
        chemical: [
          {
            name: isTagalog ? 'Streptomycin Sulfate + Oxytetracycline (Plantomycin)' : 'Streptomycin Sulfate + Oxytetracycline (Plantomycin)',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 g / Litro ng tubig' : 'Dosage: 1.5–2.0 g / L water',
            desc: isTagalog ? 'Systemic agricultural antibiotic na sumusuot sa ugat ng dahon upang mapatay ang bakterya. Ulitin makalipas ang 7–10 araw.' : 'Apply 1.5–2.0 g/L foliar spray. Systemic antibiotic that penetrates vascular bundles to arrest replication.'
          },
          {
            name: isTagalog ? 'Zinc Thiazole / Bismerthiazol 20% SC' : 'Zinc Thiazole / Bismerthiazol 20% SC',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 ml / Litro ng tubig' : 'Dosage: 1.5–2.0 ml / L water',
            desc: isTagalog ? 'Bactericide na direktang pumupuksa sa Xanthomonas bacteria.' : 'Apply 1.5–2.0 ml/L. Highly effective systemic bactericide specifically targeting Xanthomonas.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Iwasang Maglakad sa Bukid Habang may Hamog' : 'Avoid Field Operations During Morning Dew',
            tag: isTagalog ? 'Pag-iingat' : 'Precaution',
            desc: isTagalog ? 'Huwag hawakan o damuhan ang palay sa umaga dahil kumakapit ang bakterya sa tubig ng hamog at lumilipat sa ibang tanim.' : 'Do not walk through or weed the crop while morning dew is on the leaves to prevent bacterial transmission.'
          },
          {
            name: isTagalog ? 'Ihiwalay ang Daloy ng Tubig-Patubig' : 'Irrigation Water Isolation',
            tag: isTagalog ? 'Patubig' : 'Water Control',
            desc: isTagalog ? 'Huwag hayaang dumaloy ang tubig galing sa may sakit na pinitak papunta sa malulusog na katabing palayan.' : 'Ensure irrigation water does not flow from infected fields into healthy neighboring rice plots.'
          }
        ]
      };
    }
  }

  if (key === 'brown_spot') {
    if (severity === 'mild') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Mancozeb 80% WP (Dithane M-45)' : 'Mancozeb 80% WP (Dithane M-45)',
            dosage: isTagalog ? 'Dosis: 2.0–2.5 g / Litro ng tubig' : 'Dosage: 2.0–2.5 g / L water',
            desc: isTagalog ? 'Proteksiyon sa dahon upang mapigilan ang pagtubo ng mga batik at fungal spores.' : 'Apply 2.0–2.5 g/L protective contact foliar spray to halt spore germination and shield young leaves.'
          },
          {
            name: isTagalog ? 'Propiconazole 25% EC (Tilt)' : 'Propiconazole 25% EC (Tilt)',
            dosage: isTagalog ? 'Dosis: 1.0 ml / Litro ng tubig' : 'Dosage: 1.0 ml / L water',
            desc: isTagalog ? 'Systemic protection laban sa Bipolaris oryzae fungus.' : 'Apply 1.0 ml/L spray at first emergence of pinpoint brown specks.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Mag-abono ng Potash (0-0-60 @ 30–40 kg/ha) at Zinc' : 'Potassium & Zinc Soil Amendment',
            tag: isTagalog ? 'Abono' : 'Fertilization',
            desc: isTagalog ? 'Kulang sa sustansya ang lupa kaya madalas magka-brown spot; agad maglagay ng Muriate of Potash at Zinc Sulfate.' : 'Apply Muriate of Potash (30–40 kg/ha) and Zinc Sulfate (25 kg/ha) to rectify nutrient deficiencies.'
          },
          {
            name: isTagalog ? 'Maglagay ng Organikong Compost' : 'Well-Decomposed Organic Compost',
            tag: isTagalog ? 'Lupa' : 'Soil Health',
            desc: isTagalog ? 'Maghalo ng 2–3 toneladang compost sa bawat ektarya upang mapaganda ang biological health ng lupa.' : 'Incorporate 2–3 tons/ha compost or decomposed rice straw to enrich soil biological activity.'
          }
        ]
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Propiconazole 25% EC + Mancozeb Tank Mix' : 'Propiconazole 25% EC + Mancozeb 80% WP Tank Mix',
            dosage: isTagalog ? 'Dosis: 1.0 ml + 2.0 g / Litro ng tubig' : 'Dosage: 1.0 ml + 2.0 g / L water',
            desc: isTagalog ? 'Emergency tank spray para pigilan ang pagkasunog ng dahon at impeksyon sa butil (pecky rice).' : 'Therapeutic emergency spray (1.0 ml + 2.0 g/L). Combines systemic curative eradication with protective contact.'
          },
          {
            name: isTagalog ? 'Carbendazim 50% WP + Tebuconazole 250 EC' : 'Carbendazim 50% WP + Tebuconazole 250 EC',
            dosage: isTagalog ? 'Dosis: 1.0–1.5 g / Litro ng tubig' : 'Dosage: 1.0–1.5 g / L water',
            desc: isTagalog ? 'Pang-spray sa watawat na dahon at lumalabas na uhay upang iligtas ang kalidad ng butil ng palay.' : 'Apply 1.0–1.5 g/L spray targeted at flag leaves and emerging panicles to protect grain quality.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Ibabad ang Binhi sa Maligamgam na Tubig (52–54°C)' : 'Hot Water Seed Disinfection',
            tag: isTagalog ? 'Binhi' : 'Seed Care',
            desc: isTagalog ? 'Ibabad ang binhi nang 15 minuto sa 52–54°C bago ikulob para mapatay ang amag na nakakapit sa butil.' : 'Soak seeds in 52–54°C warm water for 15 minutes before pre-germination.'
          },
          {
            name: isTagalog ? 'Malalim na Pag-aararo at Pagbabaon ng Dayami' : 'Deep Plowing & Crop Residue Incorporation',
            tag: isTagalog ? 'Kalinisan' : 'Sanitation',
            desc: isTagalog ? 'Ibaon nang malalim ang mga dayami at pinag-anihan upang mabulok at mamatay ang natitirang amag.' : 'Plow down and decompose all infected stubbles immediately after harvest.'
          }
        ]
      };
    } else {
      // Moderate
      return {
        chemical: [
          {
            name: isTagalog ? 'Tebuconazole 250 EC (Folicur)' : 'Tebuconazole 250 EC (Folicur)',
            dosage: isTagalog ? 'Dosis: 1.0 ml / Litro ng tubig' : 'Dosage: 1.0 ml / L water',
            desc: isTagalog ? 'Systemic triazole fungicide na pumipigil sa paglaki ng mga bilog na kayumangging mantsa.' : 'Apply 1.0 ml/L foliar spray. Strong systemic triazole fungicide that halts mycelial elongation.'
          },
          {
            name: isTagalog ? 'Azoxystrobin + Difenoconazole (Amistar Top)' : 'Azoxystrobin + Difenoconazole (Amistar Top 325 SC)',
            dosage: isTagalog ? 'Dosis: 1.0 ml / Litro ng tubig' : 'Dosage: 1.0 ml / L water',
            desc: isTagalog ? 'Mabisang gamot na nagbibigay ng matagalang proteksyon sa gitna at itaas na dahon.' : 'Apply 1.0 ml/L spray. Dual systemic strobilurin + triazole with powerful curative action.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Hatiin ang Paglalagay ng Potash (Basal + Panicle)' : 'Split Potassium Topdressing (MOP 0-0-60)',
            tag: isTagalog ? 'Abono' : 'Fertilization',
            desc: isTagalog ? 'Maglagay ng kalahating dosis ng Potash sa simula at kalahati bago magbuntis ang palay para lumakas ang resistensya.' : 'Apply 50% potash at basal and 50% at panicle initiation stage (15–20 kg/ha K₂O).'
          },
          {
            name: isTagalog ? 'AWD Patubig (Alternate Wetting & Drying)' : 'Alternate Wetting and Drying (AWD)',
            tag: isTagalog ? 'Patubig' : 'Water Control',
            desc: isTagalog ? 'Pasingawin ang lupa tuwing 3–5 araw para makahinga ang ugat at makasipsip ng micronutrients.' : 'Practice controlled AWD irrigation to improve soil aeration and enhance root vigor.'
          }
        ]
      };
    }
  }

  if (key === 'tungro') {
    if (severity === 'mild') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Imidacloprid 17.8% SL' : 'Imidacloprid 17.8% SL',
            dosage: isTagalog ? 'Dosis: 0.5–0.75 ml / Litro ng tubig' : 'Dosage: 0.5–0.75 ml / L water',
            desc: isTagalog ? 'Mabilisang pamatay sa Green Leafhopper (ngusong damo) bago makapaglipat ng virus sa palay.' : 'Apply 0.5–0.75 ml/L foliar spray. Rapid knockdown of Green Leafhopper (GLH) vectors.'
          },
          {
            name: isTagalog ? 'Thiamethoxam 25% WG' : 'Thiamethoxam 25% WG',
            dosage: isTagalog ? 'Dosis: 0.2–0.3 g / Litro ng tubig' : 'Dosage: 0.2–0.3 g / L water',
            desc: isTagalog ? 'Systemic protective barrier sa paligid ng pilapil at taniman.' : 'Apply 0.2–0.3 g/L as systemic protective vector barrier across field borders.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Sabayang Pagtatanim sa Komunidad (Synchronous Planting)' : 'Synchronous Community Planting',
            tag: isTagalog ? 'Pamamahala' : 'Cultural',
            desc: isTagalog ? 'Magtanim sa loob ng 2 linggong sabayang iskedyul ng mga katabing magsasaka upang maputol ang pamumugad ng ngusong damo.' : 'Coordinate community planting within a 2-week window to break continuous insect vector breeding.'
          },
          {
            name: isTagalog ? 'Magkabit ng Yellow Sticky Traps (20–25 bawat ektarya)' : 'Yellow Sticky Vector Traps',
            tag: isTagalog ? 'Bitag' : 'Trapping',
            desc: isTagalog ? 'Mabisang humuhuli at sumusubaybay sa dami ng berdeng ngusong damo.' : 'Install 20–25 yellow sticky insect traps per hectare to monitor and trap green leafhoppers.'
          }
        ]
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Etofenprox 10% EC' : 'Etofenprox 10% EC',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 ml / Litro ng tubig' : 'Dosage: 1.5–2.0 ml / L water',
            desc: isTagalog ? 'Emergency pamatay-insekto para sa makakapal na populasyon ng ngusong damo.' : 'Apply 1.5–2.0 ml/L pyrethroid ether for rapid emergency knockdown of high-density leafhopper populations.'
          },
          {
            name: isTagalog ? 'Fipronil 5% SC / Clothianidin 50% WDG' : 'Fipronil 5% SC / Clothianidin 50% WDG',
            dosage: isTagalog ? 'Dosis: 1.0 ml / Litro ng tubig' : 'Dosage: 1.0 ml / L water',
            desc: isTagalog ? 'I-spray sa puno at dahon ng palay upang maputol ang transmisyon ng virus.' : 'Emergency vector eradication directed at the base and foliage of the crop.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Bunutin at Sunugin ang mga Bansot na Tanim (Rogueing)' : 'Systemic Rogueing & Field Sanitation',
            tag: isTagalog ? 'Aksyon' : 'Field Action',
            desc: isTagalog ? 'Agad bunutin at sunugin ang mga grabeng nanilaw at bansot na tumpok upang hindi mahawa ang buong bukid.' : 'Pull out completely stunted, unheading hills and burn away from the field.'
          },
          {
            name: isTagalog ? 'Magtanim ng Matatag/Tungro-Resistant Varieties (NSIC Rc160)' : 'Switch to Resistant Varieties Next Season',
            tag: isTagalog ? 'Binhi' : 'Varietal Selection',
            desc: isTagalog ? 'Magtanim ng NSIC Rc160, NSIC Rc120, o Matatag lines sa susunod na taniman.' : 'Plant certified Tungro-resistant rice varieties (NSIC Rc160, NSIC Rc120, or Matatag lines).'
          }
        ]
      };
    } else {
      // Moderate
      return {
        chemical: [
          {
            name: isTagalog ? 'Dinotefuran 20% SG' : 'Dinotefuran 20% SG',
            dosage: isTagalog ? 'Dosis: 0.5–1.0 g / Litro ng tubig' : 'Dosage: 0.5–1.0 g / L water',
            desc: isTagalog ? 'Mabilis na pamatay sa parehong bata at matandang ngusong damo.' : 'Apply 0.5–1.0 g/L. Fast-acting neonicotinoid with systemic activity against leafhoppers.'
          },
          {
            name: isTagalog ? 'Clothianidin + Pymetrozine' : 'Clothianidin + Pymetrozine',
            dosage: isTagalog ? 'Dosis: 1.0 g / Litro ng tubig' : 'Dosage: 1.0 g / L water',
            desc: isTagalog ? 'Pinaparalisa ang bibig ng insekto upang agad itong huminto sa pagsipsip ng katas ng dahon.' : 'Apply 1.0 g/L. Paralyzes insect feeding mouthparts and arrests vector transmission.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Pumili at Magbunot ng mga Apektadong Tanim' : 'Selective Rogueing',
            tag: isTagalog ? 'Kalinisan' : 'Sanitation',
            desc: isTagalog ? 'Bunutin at ibaon sa lupa ang mga kapansin-pansing naninilaw na puno upang mabawasan ang source ng virus.' : 'Uproot and bury individual severely yellowed hills displaying distinct stunting.'
          },
          {
            name: isTagalog ? 'Spray ng Neem Extract (NSKE 5%)' : 'Neem Seed Kernel Extract (NSKE 5%)',
            tag: isTagalog ? 'Organiko' : 'Botanical',
            desc: isTagalog ? 'Likas na panaboy sa mga insektong sumisipsip ng dahon.' : 'Spray 5% neem extract to act as natural antifeedant and repellent against vectors.'
          }
        ]
      };
    }
  }

  if (key === 'sheath_blight') {
    if (severity === 'mild') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Validamycin 3% L (Sheathmar / Validacin)' : 'Validamycin 3% L (Sheathmar / Validacin)',
            dosage: isTagalog ? 'Dosis: 2.0–2.5 ml / Litro ng tubig' : 'Dosage: 2.0–2.5 ml / L water',
            desc: isTagalog ? 'I-spray sa ibabang bahagi ng puno ng palay malapit sa tubig. Mabisang pampatigil sa paghaba ng amag.' : 'Apply 2.0–2.5 ml/L foliar spray targeted at the lower canopy/culm base. Halts Rhizoctonia hyphal elongation.'
          },
          {
            name: isTagalog ? 'Hexaconazole 5% SC (Contaf)' : 'Hexaconazole 5% SC (Contaf)',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 ml / Litro ng tubig' : 'Dosage: 1.5–2.0 ml / L water',
            desc: isTagalog ? 'Panggamot sa mga basang sugat sa saha ng palay.' : 'Apply 1.5–2.0 ml/L spray to arrest mycelial growth on lower leaf sheaths.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Panatilihin ang 20x20 cm na Distansya ng Tanim' : 'Canopy Aeration & Proper Spacing',
            tag: isTagalog ? 'Taniman' : 'Spacing',
            desc: isTagalog ? 'Wastong agwat upang makapasok ang sikat ng araw at sariwang hangin sa ibaba ng puno.' : 'Maintain 20x20 cm plant spacing to improve sunlight penetration and air circulation.'
          },
          {
            name: isTagalog ? 'Mag-spray ng Trichoderma harzianum' : 'Trichoderma viride / harzianum',
            tag: isTagalog ? 'Biolohikal' : 'Bio-Control',
            desc: isTagalog ? 'Mag-spray ng 5–10 g/L Trichoderma sa puno ng palay upang likas na labanan ang Rhizoctonia amag.' : 'Apply antagonistic bio-agent foliar/soil drench at 5–10 g/L to biologically suppress sclerotia.'
          }
        ]
      };
    } else if (severity === 'severe') {
      return {
        chemical: [
          {
            name: isTagalog ? 'Therapeutic Thifluzamide + Tebuconazole Tank Mix' : 'Therapeutic Thifluzamide + Tebuconazole Tank Mix',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 g / Litro ng tubig' : 'Dosage: 1.5–2.0 g / L water',
            desc: isTagalog ? 'Emergency spray upang iligtas ang watawat na dahon at booting panicle mula sa paghiga (lodging) at pagkabulok.' : 'Emergency therapeutic spray (1.5–2.0 g/L) to salvage flag leaves and booting panicles.'
          },
          {
            name: isTagalog ? 'Carbendazim 50% WP + Difenoconazole' : 'Carbendazim 50% WP + Difenoconazole',
            dosage: isTagalog ? 'Dosis: 1.5–2.0 g / Litro ng tubig' : 'Dosage: 1.5–2.0 g / L water',
            desc: isTagalog ? 'Mabilisang pamatay sa amag na umaakyat sa itaas ng puno ng palay.' : 'Apply 1.5–2.0 g/L for rapid curative eradication of active ascending fungal colonies.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'Salain ang mga Lutang na Amag (Sclerotia) sa Tubig' : 'Destroy Stricken Stubbles & Floating Sclerotia',
            tag: isTagalog ? 'Kalinisan' : 'Sanitation',
            desc: isTagalog ? 'Salain ang mga lumulutang na itim/kayumangging butil ng amag kapag nagpapatag ng bukid at sunugin ang mga tuyong dayami.' : 'Skim floating sclerotia during final land leveling and burn severely infected residues.'
          },
          {
            name: isTagalog ? 'Magtanim ng Tolerant Varieties (NSIC Rc222, Rc216)' : 'Plant Tolerant Varieties Next Cropping',
            tag: isTagalog ? 'Binhi' : 'Varietal Selection',
            desc: isTagalog ? 'Gumamit ng binhi na may tuwid na dahon at matibay na puno laban sa paghiga sa susunod na taniman.' : 'Shift to certified erect-leaf, moderate-tillering tolerant varieties (NSIC Rc222, NSIC Rc216).'
          }
        ]
      };
    } else {
      // Moderate
      return {
        chemical: [
          {
            name: isTagalog ? 'Azoxystrobin + Difenoconazole (Amistar Top 325 SC)' : 'Azoxystrobin + Difenoconazole (Amistar Top 325 SC)',
            dosage: isTagalog ? 'Dosis: 1.0 ml / Litro ng tubig' : 'Dosage: 1.0 ml / L water',
            desc: isTagalog ? 'I-spray sa gitnang bahagi ng puno. Mabisang pumipigil sa pag-akyat ng sakit sa itaas na dahon.' : 'Apply 1.0 ml/L spray directed at mid-canopy. Dual systemic translaminar curative action.'
          },
          {
            name: isTagalog ? 'Thifluzamide 24% SC (Pulsor)' : 'Thifluzamide 24% SC (Pulsor)',
            dosage: isTagalog ? 'Dosis: 0.75–1.0 ml / Litro ng tubig' : 'Dosage: 0.75–1.0 ml / L water',
            desc: isTagalog ? 'Espesyal na gamot laban sa Rhizoctonia sheath blight sa palay.' : 'Apply 0.75–1.0 ml/L. Highly potent fungicide specifically active against Rhizoctonia sheath blight.'
          }
        ],
        organic: [
          {
            name: isTagalog ? 'AWD Patubig (Patuyuin ang Bukid nang 2–3 Araw)' : 'Alternate Wetting and Drying (AWD)',
            tag: isTagalog ? 'Patubig' : 'Water Control',
            desc: isTagalog ? 'Patuyuin ang tubig upang bumaba ang halumigmig at hindi umakyat ang amag sa saha.' : 'Drain field water intermittently for 2–3 days to reduce relative humidity inside crop canopy.'
          },
          {
            name: isTagalog ? 'Ganap na Itigil ang Pag-aabono ng Urea' : 'Complete Urea Suspension',
            tag: isTagalog ? 'Abono' : 'Fertilizer Control',
            desc: isTagalog ? 'Itigil muna ang nitrogenous fertilizer para hindi maging malambot ang saha ng palay.' : 'Halt all topdress nitrogen applications immediately to prevent succulent tissue expansion.'
          }
        ]
      };
    }
  }

  return {
    chemical: [
      {
        name: isTagalog ? 'Protektibong Spray' : 'Preventive Mild Fungicide',
        dosage: isTagalog ? 'Dosis: 1.0–2.0 g/L' : 'Dosage: 1.0–2.0 g/L',
        desc: isTagalog ? 'Mag-spray lamang kung tag-ulan o may senyales ng pagkalat ng sakit.' : 'Apply mild protective spray only during prolonged wet periods.'
      }
    ],
    organic: [
      {
        name: isTagalog ? 'Good Agricultural Practices (GAP)' : 'Good Agricultural Practices',
        tag: isTagalog ? 'Alaga' : 'Cultural',
        desc: isTagalog ? 'Panatilihin ang 20x20 cm na distansya, balanseng NPK, at malinis na patubig.' : 'Maintain 20x20 cm plant spacing, balanced NPK fertilization, and clean irrigation.'
      }
    ]
  };
}

function speakResultSymptoms(btn) {
  const symptomsText = document.getElementById('resultSymptomsText');
  const dname = document.getElementById('resultDiseaseName');
  if (!symptomsText || !dname) return;
  const textToRead = dname.textContent + '. ' + symptomsText.textContent;
  const lang = currentResultLang || 'english';
  speakText(textToRead, lang, btn);
}

/* ═══════════ TREATMENT GUIDE & DOSAGE CALCULATOR ═══════════ */
function switchTreatmentDisease(diseaseKey, severity = 'unassessed') {
  const d = ALL_DISEASES[diseaseKey] || ALL_DISEASES.blast;
  const isMultiSev = (diseaseKey === 'blb' || diseaseKey === 'tungro' || diseaseKey === 'blast' || diseaseKey === 'brown_spot' || diseaseKey === 'sheath_blight');
  const selectedSeverity = isMultiSev ? severity : d.severity;
  currentScanResult = {
    disease_key: diseaseKey,
    disease: d.name,
    scientific: d.scientific,
    severity: selectedSeverity,
    severity_status: selectedSeverity === 'healthy' ? 'not_applicable' : (selectedSeverity === 'unassessed' ? 'unassessed' : 'user_selected'),
    treatment_source: 'manual_guide',
    treatments: selectedSeverity === 'unassessed'
      ? { chemical: [], organic: [] }
      : getDefaultTreatments(diseaseKey, selectedSeverity),
  };

  // Update disease pills
  document.querySelectorAll('#treatmentDiseasePills .disease-pill').forEach(btn => {
    const fn = btn.getAttribute('onclick') || '';
    btn.classList.toggle('active', fn.includes("'" + diseaseKey + "'"));
  });

  loadCurrentTreatment();
}

function switchDiseaseSeverity(sevLevel) {
  document.querySelectorAll('.blb-sev-pill').forEach(b => b.classList.remove('active'));
  const activeBtn = document.getElementById('blbSev' + sevLevel.charAt(0).toUpperCase() + sevLevel.slice(1) + 'Btn');
  if (activeBtn) activeBtn.classList.add('active');

  const curKey = (currentScanResult && currentScanResult.disease_key) ? currentScanResult.disease_key : 'blast';
  const targetKey = (curKey === 'tungro' || curKey === 'blb' || curKey === 'blast' || curKey === 'brown_spot' || curKey === 'sheath_blight') ? curKey : 'blast';
  const d = ALL_DISEASES[targetKey] || ALL_DISEASES.blast;

  currentScanResult = {
    disease_key: targetKey,
    disease: d.name,
    scientific: d.scientific,
    severity: sevLevel,
    severity_status: 'user_selected',
    treatment_source: 'manual_guide',
    treatments: getDefaultTreatments(targetKey, sevLevel),
  };

  loadCurrentTreatment();
}

function switchBlbSeverity(sevLevel) {
  switchDiseaseSeverity(sevLevel);
}

function selectAndShowTreatment(diseaseKey) {
  switchTreatmentDisease(diseaseKey);
  navigateTo('treatment');
  setActiveSidebar('treatment');
}

function loadCurrentTreatment() {
  if (!currentScanResult) {
    // The guide can be opened before any scan exists. Initialize its default
    // disease as a manual, unassessed guide so severity controls render on the
    // first visit instead of trying to use a missing scan fallback.
    switchTreatmentDisease('blast');
    return;
  }
  const s = currentScanResult;
  const key = s.disease_key || 'blast';
  const manualGuide = s.treatment_source === 'manual_guide';
  const healthy = isHealthyScanResult(s);
  const severityNeedsAssessment = !healthy && !canUseSeverityForGuidance(s);
  const curSeverity = resolvedSeverityLevel(s) || 'unassessed';
  const isMultiSev = (key === 'blb' || key === 'tungro' || key === 'blast' || key === 'brown_spot' || key === 'sheath_blight');

  const name = document.getElementById('treatDiseaseName');
  if (name) name.textContent = s.disease;
  const sub = document.getElementById('treatDiseaseSub');
  if (sub) {
    if (healthy) {
      sub.textContent = 'Healthy Leaf';
    } else if (severitySource(s) === 'model_estimated') {
      sub.textContent = (s.scientific || s.disease) + ' · ' + scanSeverityLabel(s);
    } else if (severityNeedsAssessment && !manualGuide) {
      sub.textContent = (s.scientific || s.disease) + ' · Status: Not Healthy Leaf';
    } else {
      const severityText = severityNeedsAssessment ? 'Not assessed' : curSeverity.charAt(0).toUpperCase() + curSeverity.slice(1);
      sub.textContent = (s.scientific || s.disease) + ' · Severity: ' + severityText;
    }
  }

  const severityNotice = document.getElementById('treatSeverityNotice');
  if (severityNotice) {
    severityNotice.style.display = severityNeedsAssessment || (manualGuide && s.severity_status === 'user_selected') ? 'block' : 'none';
    if (manualGuide) {
      severityNotice.textContent = severityNeedsAssessment
        ? 'Choose a level only after visually assessing the leaf. The scanner has not assessed severity.'
        : 'These guide suggestions use the level you selected manually; the scanner has not verified it.';
    } else {
      severityNotice.textContent = 'Ask an agriculturist to confirm the severity before choosing a treatment or dose.';
    }
  }

  // Show or hide severity selector pills for BLB, Tungro, Blast, and Brown Spot
  const blbPillsBar = document.getElementById('blbSeverityPillsBar');
  if (blbPillsBar) {
    if (isMultiSev && (manualGuide || !severityNeedsAssessment || severitySource(s) === 'model_estimated')) {
      blbPillsBar.style.display = 'flex';
      document.querySelectorAll('.blb-sev-pill').forEach(b => b.classList.remove('active'));
      if (!severityNeedsAssessment) {
        const activeBtn = document.getElementById('blbSev' + curSeverity.charAt(0).toUpperCase() + curSeverity.slice(1) + 'Btn');
        if (activeBtn) activeBtn.classList.add('active');
      }
    } else {
      blbPillsBar.style.display = 'none';
    }
  }

  const treatIcon = document.getElementById('treatDiseaseIcon');
  if (treatIcon) {
    const illustration = getDiseaseCartoonName(key);
    treatIcon.replaceChildren();
    if (illustration) {
      const image = document.createElement('img');
      image.src = treatIcon.dataset.imageBase + '/' + illustration + '-cartoon.png';
      image.alt = (s.disease || 'Rice leaf') + ' illustration';
      image.width = 50;
      image.height = 50;
      treatIcon.appendChild(image);
    }
  }

  const suppliedTreatments = s.treatments || {};
  const hasSuppliedTreatments = (suppliedTreatments.chemical || []).length > 0 || (suppliedTreatments.organic || []).length > 0;
  const treat = severityNeedsAssessment ? { chemical: [], organic: [] }
    : hasSuppliedTreatments ? suppliedTreatments : getDefaultTreatments(key, curSeverity);
  const chemList = document.getElementById('chemicalList');
  const orgList = document.getElementById('organicList');
  if (chemList) chemList.innerHTML = renderTreatmentItems(treat.chemical || []);
  if (orgList) orgList.innerHTML = renderTreatmentItems(treat.organic || []);

  calculateDosage();
}

function renderTreatmentItems(items) {
  if (!items || !items.length) {
    return '<div style="padding:16px; text-align:center; color:var(--neutral-500); font-size:13px;">No treatment items listed.</div>';
  }
  return items.map(it => {
    const tagClass = (it.tag_class || 'cultural').toLowerCase();
    return '<div class="treatment-item fade-in">' +
      '<h4>' + escapeHtml(it.name) + '</h4>' +
      '<p>' + escapeHtml(it.desc) + '</p>' +
      '<span class="treat-tag ' + tagClass + '">' + escapeHtml(it.tag || 'Recommendation') + '</span>' +
      '</div>';
  }).join('');
}

function switchTreatment(type) {
  const tabs = document.querySelectorAll('#treatmentTabs button');
  tabs.forEach(t => t.classList.remove('active'));

  const chemList = document.getElementById('chemicalList');
  const orgList = document.getElementById('organicList');
  if (type === 'chemical') {
    if (tabs[1]) tabs[1].classList.add('active');
    if (chemList) chemList.style.display = 'block';
    if (orgList) orgList.style.display = 'none';
  } else {
    if (tabs[0]) tabs[0].classList.add('active');
    if (chemList) chemList.style.display = 'none';
    if (orgList) orgList.style.display = 'block';
  }
}

function calculateDosage() {
  const areaInput = document.getElementById('calcFieldArea');
  const unitSelect = document.getElementById('calcAreaUnit');
  const resultBox = document.getElementById('dosageResultText');
  if (!areaInput || !unitSelect || !resultBox) return;
  if (!currentScanResult || !canUseSeverityForGuidance(currentScanResult)) {
    resultBox.textContent = 'Choose a treatment and check its product label before calculating a dose.';
    return;
  }

  const rawVal = parseFloat(areaInput.value) || 1;
  const isHectare = unitSelect.value === 'hectare';
  const hectares = isHectare ? rawVal : rawVal / 10000;

  const litersWater = Math.round(hectares * 200);
  const sprayers = (litersWater / 16).toFixed(1);
  const mlChemicalMin = Math.round(litersWater * 1.0);
  const mlChemicalMax = Math.round(litersWater * 2.0);

  resultBox.innerHTML =
    'Water volume needed: <strong>' + litersWater + ' Liters</strong> (~' + sprayers + ' knapsack loads at 16L each)<br>' +
    'Active fungicide / bactericide: <strong>' + mlChemicalMin + ' - ' + mlChemicalMax + ' ml (or grams)</strong> total spray mixture.';
}

function consultAboutCurrentDisease() {
  const d = currentScanResult ? currentScanResult.disease : 'Leaf Blast';
  navigateTo('consultation');
  setActiveSidebar('consultation');
  sendQuickQuestion('Ano ang mabisang gamot sa ' + d + '?');
}

/* ═══════════ SCAN HISTORY ═══════════ */
let historyCurrentPage = 1;
const historyPageSize = 10;
let currentFilteredHistory = [];
let currentVisibleHistoryPage = [];
const selectedHistoryScanIds = new Set();
let historyLoadPromise = null;
let historyStatusTimer = null;

function setHistoryLoadStatus(message, type = 'info') {
  const status = document.getElementById('historyLoadStatus');
  if (!status) return;

  window.clearTimeout(historyStatusTimer);
  status.textContent = message || '';
  status.dataset.state = type;
  status.style.display = message ? 'block' : 'none';
  if (message && type === 'success') {
    historyStatusTimer = window.setTimeout(() => {
      if (status.dataset.state === 'success') status.style.display = 'none';
    }, 2500);
  }
}

async function loadHistory() {
  if (historyLoadPromise) return historyLoadPromise;

  const button = document.getElementById('historyRefreshButton');
  const buttonLabel = button ? button.querySelector('span') : null;
  if (button) {
    button.disabled = true;
    button.classList.add('is-loading');
    button.setAttribute('aria-busy', 'true');
  }
  if (buttonLabel) buttonLabel.textContent = 'Refreshing…';
  setHistoryLoadStatus('', 'loading');
  const tableWrapper = document.getElementById('historyTableWrapper');
  const emptyMessage = document.getElementById('historyEmptyMessage');
  const historyBody = document.getElementById('historyTableBody');
  ['statAll', 'statHealthy', 'statMild', 'statModerate', 'statSevere'].forEach(id => setTextSkeleton(document.getElementById(id), '36px', 'Loading scan totals...'));
  if (tableWrapper) tableWrapper.style.display = 'block';
  if (emptyMessage) emptyMessage.style.display = 'none';
  setDataSkeleton(historyBody, tableSkeletonMarkup(6, 5, 'Loading scan records...'));

  historyLoadPromise = (async () => {
    if (isGuestMode()) {
      const localScans = await readGuestScanRecords();
      allHistoryScans = localScans;
      pruneHistorySelection();
      const setStat = (id, value) => {
        const element = document.getElementById(id);
      setLoadedText(element, value);
      };
      setStat('statHealthy', localScans.filter(isHealthyScanResult).length);
      setStat('statMild', localScans.filter(scan => resolvedSeverityLevel(scan) === 'mild').length);
      setStat('statModerate', localScans.filter(scan => resolvedSeverityLevel(scan) === 'moderate').length);
      setStat('statSevere', localScans.filter(scan => resolvedSeverityLevel(scan) === 'severe').length);
      filterHistoryList();
      setHistoryLoadStatus('Guest scan records are stored on this device.', 'success');
      return true;
    }

    await ensureCsrfCookie();
    const response = await fetch(apiUrl('/rice-detector/history'), {
      credentials: 'include',
      headers: authHeaders(),
    });
    let data;
    try {
      data = await response.json();
    } catch (_) {
      throw new Error('The server returned an unreadable response.');
    }
    if (!response.ok || !data || data.success !== true) {
      throw new Error(data?.message || 'Could not load scan records. Please try again.');
    }

    const stats = data.stats || {};
    const h = document.getElementById('statHealthy');
    const mild = document.getElementById('statMild');
    const m = document.getElementById('statModerate');
    const s = document.getElementById('statSevere');
    setLoadedText(h, stats.healthy || 0);
    setLoadedText(mild, stats.mild || 0);
    setLoadedText(m, stats.moderate || 0);
    setLoadedText(s, stats.severe || 0);

    const loadedScans = [];
    const groups = data.scans || {};
    if (Array.isArray(groups)) {
      groups.forEach(scan => loadedScans.push({ ...scan, dateLabel: scan.date || '' }));
    } else if (typeof groups === 'object') {
      Object.keys(groups).forEach(dateLabel => {
        const scans = Array.isArray(groups[dateLabel]) ? groups[dateLabel] : [];
        scans.forEach(scan => loadedScans.push({ ...scan, dateLabel }));
      });
    }

    let localScans = [];
    try {
      localScans = await readGuestScanRecords();
    } catch (_) {}
    loadedScans.push(...localScans);
    if (localScans.length) {
      const localCount = key => localScans.filter(scan => key === 'healthy'
        ? isHealthyScanResult(scan) : resolvedSeverityLevel(scan) === key).length;
      setLoadedText(h, (Number(stats.healthy) || 0) + localCount('healthy'));
      setLoadedText(mild, (Number(stats.mild) || 0) + localCount('mild'));
      setLoadedText(m, (Number(stats.moderate) || 0) + localCount('moderate'));
      setLoadedText(s, (Number(stats.severe) || 0) + localCount('severe'));
    }
    loadedScans.sort((a, b) => {
      const timestamp = scan => Date.parse(scan.created_at || `${scan.date || ''} ${scan.time || ''}`) || 0;
      return timestamp(b) - timestamp(a);
    });

    allHistoryScans = loadedScans;
    pruneHistorySelection();
    filterHistoryList();
    setHistoryLoadStatus(localScans.length ? 'Scan records updated. Device-only guest scans are included.' : 'Scan records updated.', 'success');
    return true;
  })();

  try {
    return await historyLoadPromise;
  } catch (error) {
    try {
      const localScans = await readGuestScanRecords();
      if (localScans.length) {
        const accountScans = allHistoryScans.filter(scan => Number(scan.id) > 0);
        allHistoryScans = [...localScans, ...accountScans];
        pruneHistorySelection();
        setLoadedText(document.getElementById('statHealthy'), allHistoryScans.filter(isHealthyScanResult).length);
        setLoadedText(document.getElementById('statMild'), allHistoryScans.filter(scan => resolvedSeverityLevel(scan) === 'mild').length);
        setLoadedText(document.getElementById('statModerate'), allHistoryScans.filter(scan => resolvedSeverityLevel(scan) === 'moderate').length);
        setLoadedText(document.getElementById('statSevere'), allHistoryScans.filter(scan => resolvedSeverityLevel(scan) === 'severe').length);
        filterHistoryList();
        setHistoryLoadStatus('Showing device-only guest scans. Online records need an internet connection.', 'info');
        return true;
      }
    } catch (_) {}
    ['statAll', 'statHealthy', 'statMild', 'statModerate', 'statSevere'].forEach(id => setLoadedText(document.getElementById(id), '—'));
    setHistoryLoadStatus(error?.message || 'Could not load scan records. Please try again.', 'error');
    renderHistoryList(allHistoryScans);
    return false;
  } finally {
    historyLoadPromise = null;
    if (button) {
      button.disabled = false;
      button.classList.remove('is-loading');
      button.removeAttribute('aria-busy');
    }
    if (buttonLabel) buttonLabel.textContent = 'Refresh';
  }
}

function renderHistoryList(scans) {
  currentFilteredHistory = scans || [];
  const tableWrapper = document.getElementById('historyTableWrapper');
  const emptyMsg = document.getElementById('historyEmptyMessage');
  const tbody = document.getElementById('historyTableBody');
  const paginationInfo = document.getElementById('historyPaginationInfo');
  const paginationControls = document.getElementById('historyPaginationControls');

  if (!tbody) return;
  clearDataSkeleton(tbody);

  if (!scans || !scans.length) {
    if (tableWrapper) tableWrapper.style.display = 'none';
    if (emptyMsg) emptyMsg.style.display = 'block';
    return;
  }

  if (tableWrapper) tableWrapper.style.display = 'block';
  if (emptyMsg) emptyMsg.style.display = 'none';

  const totalItems = scans.length;
  const totalPages = Math.ceil(totalItems / historyPageSize) || 1;
  if (historyCurrentPage > totalPages) historyCurrentPage = totalPages;
  if (historyCurrentPage < 1) historyCurrentPage = 1;

  const startIndex = (historyCurrentPage - 1) * historyPageSize;
  const endIndex = Math.min(startIndex + historyPageSize, totalItems);
  const pageItems = scans.slice(startIndex, endIndex);
  currentVisibleHistoryPage = pageItems;
  updateHistoryBulkControls();

  // Same row as Detection Records: photo, user, disease, confidence, severity, date, actions.
  const owner = escapeHtml((currentUser && currentUser.name) || 'You');
  const place = escapeHtml((currentUser && currentUser.location) || '');
  tbody.innerHTML = pageItems.map(scan => {
    const id = Number(scan.id) || 0;
    const idKey = String(scan.id ?? '');
    const selected = idKey && selectedHistoryScanIds.has(idKey);
    const photo = resolveClientImageUrl(scan.image_url);
    const thumb = photo
      ? `<img src="${escapeHtml(photo)}" alt="Uploaded scan photo" onerror="markScanPhotoUnavailable(this);" style="width:42px; height:42px; border-radius:8px; object-fit:cover; border:1px solid var(--neutral-200); cursor:pointer;" onclick="viewHistoryScanDetail(${id})">`
      : `<div aria-label="Uploaded photo unavailable" title="Uploaded photo unavailable" style="width:42px; height:42px; border-radius:8px; background:var(--neutral-100); display:flex; align-items:center; justify-content:center; color:var(--neutral-400);">📷</div>`;
    const checkbox = idKey
      ? `<input type="checkbox" class="history-row-checkbox" ${selected ? 'checked' : ''} onchange="toggleHistoryScanSelection('${escapeHtml(idKey)}')" aria-label="Select ${escapeHtml(scan.disease || 'scan')} scan">`
      : '';
    return `
      <tr>
        <td style="width: 65px;"><div class="history-photo">${checkbox}${thumb}</div></td>
        <td>
          <div style="font-weight:700; color:var(--neutral-900); font-size:13.5px;">${scan.local_only ? 'This device' : owner}</div>
          <div style="font-size:11.5px; color:var(--neutral-500); margin-top:1px;">${scan.local_only ? 'Not in an online account' : place}</div>
        </td>
        <td>
          <div style="font-weight:700; color:var(--brand-green); font-size:13.5px;">${escapeHtml(scan.disease)}</div>
          <div style="font-size:11px; font-style:italic; color:var(--neutral-500);">${escapeHtml(scan.scientific || '')}</div>
          ${scan.advisory ? `<div style="font-size:11.5px; margin-top:4px;"><strong>Official Staff Advisory</strong><br>${escapeHtml(scan.advisory)}</div>` : ''}
        </td>
        <td><strong>${formatConfidencePercent(scan.confidence)}</strong></td>
        <td>${recordSeverityBadge({ severity: isHealthyScanResult(scan) ? 'healthy' : resolvedSeverityLevel(scan), disease_name: scan.disease })}</td>
        <td>
          <div style="font-size:12px; font-weight:600; color:var(--neutral-700);">${escapeHtml([scan.date || scan.dateLabel, scan.time].filter(Boolean).join(' '))}</div>
          <div style="font-size:11px; color:var(--neutral-400);">${escapeHtml(scan.time_ago || '')}</div>
        </td>
        <td style="text-align: right;">
          <div class="action-btns-group" style="justify-content: flex-end;">
            <button type="button" class="action-icon-btn records-view" onclick="viewHistoryScanDetail(${id})" aria-label="View scan ${id}">View</button>
            ${scan.id ? `<button type="button" class="action-icon-btn delete" onclick="deleteScan(${scan.id}); event.stopPropagation();" title="Delete scan" aria-label="Delete scan ${scan.id}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>` : ''}
          </div>
        </td>
      </tr>`;
  }).join('');

  if (paginationInfo) {
    paginationInfo.textContent = 'Showing ' + (startIndex + 1) + '–' + endIndex + ' of ' + totalItems + ' scan records';
  }

  if (paginationControls) {
    let phtml = '';
    phtml += '<button type="button" class="page-btn" onclick="goToHistoryPage(' + (historyCurrentPage - 1) + ')" ' + (historyCurrentPage <= 1 ? 'disabled' : '') + ' title="Previous Page">‹</button>';

    const maxVisible = 5;
    let startPage = Math.max(1, historyCurrentPage - 2);
    let endPage = Math.min(totalPages, startPage + maxVisible - 1);
    if (endPage - startPage < maxVisible - 1) {
      startPage = Math.max(1, endPage - maxVisible + 1);
    }

    if (startPage > 1) {
      phtml += '<button type="button" class="page-btn" onclick="goToHistoryPage(1)">1</button>';
      if (startPage > 2) phtml += '<span class="page-ellipsis">...</span>';
    }

    for (let p = startPage; p <= endPage; p++) {
      phtml += '<button type="button" class="page-btn ' + (p === historyCurrentPage ? 'active' : '') + '" onclick="goToHistoryPage(' + p + ')">' + p + '</button>';
    }

    if (endPage < totalPages) {
      if (endPage < totalPages - 1) phtml += '<span class="page-ellipsis">...</span>';
      phtml += '<button type="button" class="page-btn" onclick="goToHistoryPage(' + totalPages + ')">' + totalPages + '</button>';
    }

    phtml += '<button type="button" class="page-btn" onclick="goToHistoryPage(' + (historyCurrentPage + 1) + ')" ' + (historyCurrentPage >= totalPages ? 'disabled' : '') + ' title="Next Page">›</button>';

    paginationControls.innerHTML = phtml;
  }
}

function goToHistoryPage(page) {
  historyCurrentPage = page;
  renderHistoryList(currentFilteredHistory);
}

function setHistoryFilter(filter) {
  activeHistoryFilter = filter || 'all';
  historyCurrentPage = 1;
  const select = document.getElementById('historyFilterSelect');
  if (select && select.value !== activeHistoryFilter) {
    select.value = activeHistoryFilter;
  }
  // The severity tiles and the dropdown are the same filter; disease filters select no tile.
  document.querySelectorAll('[data-history-filter]').forEach(tile => {
    const on = tile.dataset.historyFilter === activeHistoryFilter;
    tile.classList.toggle('active', on);
    tile.setAttribute('aria-pressed', String(on));
  });
  filterHistoryList();
}

function toggleHistorySearch() {
  const input = document.getElementById('historySearchInput');
  if (input) {
    input.focus();
  }
}

function filterHistoryList() {
  setLoadedText(document.getElementById('statAll'), allHistoryScans.length);
  const query = ((document.getElementById('historySearchInput') || {}).value || '').toLowerCase().trim();
  let filtered = allHistoryScans;

  if (activeHistoryFilter !== 'all') {
    filtered = filtered.filter(s => {
      const sev = isHealthyScanResult(s) ? 'healthy' : (resolvedSeverityLevel(s) || 'unassessed');
      const dis = (s.disease || '').toLowerCase();
      if (activeHistoryFilter === 'severe') return sev === 'severe';
      if (activeHistoryFilter === 'unassessed') return sev === 'unassessed';
      if (activeHistoryFilter === 'moderate') return sev === 'moderate';
      if (activeHistoryFilter === 'mild') return sev === 'mild';
      if (activeHistoryFilter === 'healthy') return sev === 'healthy';
      if (activeHistoryFilter === 'blast') return dis.includes('blast');
      if (activeHistoryFilter === 'blb') return dis.includes('blight') || dis.includes('blb');
      if (activeHistoryFilter === 'brown_spot') return dis.includes('brown') || dis.includes('spot');
      if (activeHistoryFilter === 'tungro') return dis.includes('tungro');
      return true;
    });
  }

  if (query) {
    filtered = filtered.filter(s => {
      const name = (s.disease || '').toLowerCase();
      const sci = (s.scientific || '').toLowerCase();
      const date = (s.dateLabel || s.date || '').toLowerCase();
      const sev = scanSeverityLabel(s).toLowerCase();
      return name.includes(query) || sci.includes(query) || date.includes(query) || sev.includes(query);
    });
  }

  renderHistoryList(filtered);
}

function viewHistoryScanDetail(scanId) {
  const scan = allHistoryScans.find(s => s.id === scanId);
  if (scan) {
    applyScanResult(scan);
    navigateTo('results');
  }
}

async function deleteScan(id) {
  if (!confirm('Are you sure you want to delete this scan record?')) return;
  try {
    if (Number(id) < 0) {
      await deleteGuestScanRecord(id);
      await loadHistory();
      await loadHomeRecentScans();
      setHistoryLoadStatus('Device-only scan deleted.', 'success');
      return;
    }

    await ensureCsrfCookie();
    const response = await fetch(apiUrl('/rice-detector/scan/' + id), {
      method: 'DELETE',
      credentials: 'include',
      headers: authHeaders(),
    });
    const data = await response.json();
    if (!response.ok || !data || data.success !== true) {
      throw new Error(data?.message || 'Could not delete this scan record.');
    }
    selectedHistoryScanIds.delete(String(id));
    await loadHistory();
    await loadHomeRecentScans();
  } catch (error) {
    setHistoryLoadStatus(error?.message || 'Could not delete this scan record. Please try again.', 'error');
  }
}

function pruneHistorySelection() {
  const available = new Set(allHistoryScans.map(scan => String(scan.id)));
  for (const id of selectedHistoryScanIds) {
    if (!available.has(id)) selectedHistoryScanIds.delete(id);
  }
}

function updateHistoryBulkControls() {
  const selectedCount = document.getElementById('historySelectedCount');
  const deleteButton = document.getElementById('historyDeleteSelectedButton');
  const selectPage = document.getElementById('historySelectPage');
  const visibleIds = currentVisibleHistoryPage.map(scan => String(scan.id)).filter(Boolean);
  const selectedVisible = visibleIds.filter(id => selectedHistoryScanIds.has(id)).length;
  const selectedExistingCount = allHistoryScans.filter(scan => selectedHistoryScanIds.has(String(scan.id))).length;

  if (selectedCount) selectedCount.textContent = selectedExistingCount + ' selected';
  if (deleteButton) {
    deleteButton.disabled = selectedExistingCount === 0;
    deleteButton.textContent = selectedExistingCount ? 'Delete selected (' + selectedExistingCount + ')' : 'Delete selected';
  }
  if (selectPage) {
    selectPage.checked = visibleIds.length > 0 && selectedVisible === visibleIds.length;
    selectPage.indeterminate = selectedVisible > 0 && selectedVisible < visibleIds.length;
  }
}

function toggleHistoryScanSelection(id) {
  const key = String(id);
  if (selectedHistoryScanIds.has(key)) selectedHistoryScanIds.delete(key);
  else selectedHistoryScanIds.add(key);
  const error = document.getElementById('historyBulkDeleteError');
  if (error) { error.textContent = ''; error.style.display = 'none'; }
  renderHistoryList(currentFilteredHistory);
}

function toggleCurrentHistoryPage(checked) {
  currentVisibleHistoryPage.forEach(scan => {
    const key = String(scan.id);
    if (checked) selectedHistoryScanIds.add(key);
    else selectedHistoryScanIds.delete(key);
  });
  const error = document.getElementById('historyBulkDeleteError');
  if (error) { error.textContent = ''; error.style.display = 'none'; }
  renderHistoryList(currentFilteredHistory);
}

async function deleteSelectedHistoryScans() {
  const selectedScans = allHistoryScans.filter(scan => selectedHistoryScanIds.has(String(scan.id)));
  if (!selectedScans.length) return;
  if (!confirm('Delete ' + selectedScans.length + ' selected scan record' + (selectedScans.length === 1 ? '' : 's') + '? This cannot be undone.')) return;

  const button = document.getElementById('historyDeleteSelectedButton');
  const errorElement = document.getElementById('historyBulkDeleteError');
  if (button) { button.disabled = true; button.textContent = 'Deleting…'; }
  if (errorElement) { errorElement.textContent = ''; errorElement.style.display = 'none'; }

  const localScans = selectedScans.filter(scan => Number(scan.id) < 0 || scan.local_only);
  const serverIds = selectedScans.filter(scan => Number(scan.id) > 0 && !scan.local_only).map(scan => Number(scan.id));

  try {
    if (serverIds.length) {
      await ensureCsrfCookie();
      for (let offset = 0; offset < serverIds.length; offset += 100) {
        const response = await fetch(apiUrl('/rice-detector/scans'), {
          method: 'DELETE',
          credentials: 'include',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ ids: serverIds.slice(offset, offset + 100) }),
        });
        const data = await response.json();
        if (!response.ok || !data || data.success !== true) {
          throw new Error(data?.message || 'Could not delete the selected scan records.');
        }
      }
    }

    for (const scan of localScans) await deleteGuestScanRecord(scan.id);
    const removedIds = selectedScans.map(scan => String(scan.id));
    removedIds.forEach(id => selectedHistoryScanIds.delete(id));
    historyCurrentPage = 1;
    await loadHistory();
    await loadHomeRecentScans();
    setHistoryLoadStatus(selectedScans.length + ' scan record' + (selectedScans.length === 1 ? '' : 's') + ' deleted.', 'success');
  } catch (error) {
    await loadHistory();
    if (errorElement) {
      errorElement.textContent = error?.message || 'Could not delete the selected scan records. Please try again.';
      errorElement.style.display = 'block';
    }
    updateHistoryBulkControls();
  }
}

const dashboardOwners = new Map();

function needsDashboardPlaceholder(section) {
  const owner = currentUser?.id ?? currentUser?.email ?? 'guest';
  if (dashboardOwners.get(section) === owner) return false;
  dashboardOwners.set(section, owner);
  return true;
}

async function loadHomeRecentScans() {
  if (needsDashboardPlaceholder('home')) {
    ['homeStatTotal', 'homeStatDiseased', 'homeStatHealthy'].forEach(id => setTextSkeleton(document.getElementById(id), '48px', 'Loading scan totals...'));
    setDataSkeleton(document.getElementById('homeBoardLanes'), activitySkeletonMarkup(6, 'Loading your scans...'));
    setDataSkeleton(document.getElementById('homeBoardSpot'), activitySkeletonMarkup(1, 'Loading latest scan...'));
  }
  const all = [];
  if (!isGuestMode()) {
    try {
      await ensureCsrfCookie();
      const response = await fetch(apiUrl('/rice-detector/history'), {
        credentials: 'include',
        headers: authHeaders(),
      });
      const data = await response.json();
      if (response.ok && data && data.success) {
        const groups = data.scans || {};
        if (Array.isArray(groups)) {
          groups.forEach(scan => all.push(scan));
        } else {
          Object.values(groups).forEach(group => {
            if (Array.isArray(group)) group.forEach(scan => all.push(scan));
          });
        }
      }
    } catch (_) {}
  }

  try { all.push(...await readGuestScanRecords()); } catch (_) {}
  all.sort((a, b) => {
    const timestamp = scan => Date.parse(scan.created_at || `${scan.date || ''} ${scan.time || ''}`) || 0;
    return timestamp(b) - timestamp(a);
  });
  allHistoryScans = all;
  renderHomeBoard(all);
}

/* ═══════════ AI CONSULTATION ═══════════ */
function sendQuickQuestion(text) {
  if (!isConsultationOnline()) return;
  const input = document.getElementById('chatInput');
  if (input) {
    input.value = text;
    sendMessage();
  }
}

function confirmClearChat() {
  if (!isConsultationOnline()) return;
  if (!confirm('Clear all chat conversation history?')) return;
  ensureCsrfCookie().then(() => fetch(apiUrl('/consultation/clear'), {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders(),
  })).then(async (response) => {
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error('Unable to clear chat history.');
    const c = document.getElementById('chatMessages');
    if (c) c.innerHTML = '<div class="chat-time">Chat history cleared</div>';
  }).catch(() => {
    alert('Chat history could not be cleared. Please check your connection and try again.');
  });
}

let isAiVoiceMuted = typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem('oryzatix_ai_voice_muted') === 'true' : false;
let currentSpeakingBtn = null;
let isConsultationSending = false;
let speechPlaybackToken = 0;
let isSpeechPlaybackActive = false;
let currentNarrationAudio = null;
let currentNarrationObjectUrl = null;
let currentNarrationController = null;
let currentNarrationCancel = null;

function initAiVoiceMuteUI() {
  const btn = document.getElementById('aiMuteToggleBtn');
  const icon = document.getElementById('aiMuteIcon');
  const text = document.getElementById('aiMuteText');
  if (!btn) return;

  if (isAiVoiceMuted) {
    btn.classList.add('muted');
    if (text) text.textContent = 'Voice: Muted';
    if (icon) {
      icon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>';
    }
    btn.title = 'Unmute AI Voice';
  } else {
    btn.classList.remove('muted');
    if (text) text.textContent = 'Voice: On';
    if (icon) {
      icon.innerHTML = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/>';
    }
    btn.title = 'Mute AI Voice';
  }
}

function toggleAiVoiceMute() {
  if (!isConsultationOnline()) return;
  isAiVoiceMuted = !isAiVoiceMuted;
  if (window.localStorage) {
    window.localStorage.setItem('oryzatix_ai_voice_muted', isAiVoiceMuted ? 'true' : 'false');
  }
  if (isAiVoiceMuted) {
    stopAiSpeech();
  }
  initAiVoiceMuteUI();
}

function stopAiSpeech() {
  speechPlaybackToken += 1;
  if (currentNarrationCancel) {
    const cancelPlayback = currentNarrationCancel;
    currentNarrationCancel = null;
    cancelPlayback();
  }
  if (currentNarrationController) {
    currentNarrationController.abort();
    currentNarrationController = null;
  }
  if (currentNarrationAudio) {
    currentNarrationAudio.onended = null;
    currentNarrationAudio.onerror = null;
    currentNarrationAudio.pause();
    currentNarrationAudio.removeAttribute('src');
    currentNarrationAudio.load();
    currentNarrationAudio = null;
  }
  if (currentNarrationObjectUrl) {
    URL.revokeObjectURL(currentNarrationObjectUrl);
    currentNarrationObjectUrl = null;
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  isSpeechPlaybackActive = false;
  if (currentSpeakingBtn) {
    currentSpeakingBtn.classList.remove('speaking');
    const span = currentSpeakingBtn.querySelector('span');
    if (span) span.textContent = 'Read';
    currentSpeakingBtn.title = 'Read aloud / Stop';
    currentSpeakingBtn = null;
  }
}

function getCleanSpeechText(rawText) {
  if (!rawText) return '';
  const tmp = document.createElement('div');
  tmp.innerHTML = String(rawText);

  // Preserve natural pauses between formatted paragraphs, list items and headings.
  tmp.querySelectorAll('br').forEach((lineBreak) => {
    lineBreak.replaceWith(document.createTextNode('. '));
  });
  tmp.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, blockquote').forEach((block) => {
    block.insertAdjacentText('afterend', '. ');
  });

  return (tmp.textContent || tmp.innerText || '')
    .replace(/(^|\n)\s*#{1,6}\s*/g, '$1')
    .replace(/(^|\s)(?:[-*•]|\d+[.)])\s+/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\r?\n+/g, '. ')
    .replace(/([.!?])(?:\s*[.!?])+/g, '$1')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:]+|[\s.,;:]+$/g, '')
    .trim();
}

function getSpeechLanguageCode(language) {
  const normalized = String(language || '').trim().toLowerCase().replace(/_/g, '-');
  if (/^(en|english)(-|$)/.test(normalized)) return 'en-PH';
  if (/^(fil|tl|tagalog|filipino)(-|$)/.test(normalized)) return 'fil-PH';

  const uiLanguage = (document.getElementById('uiLanguage') || {}).value || 'english';
  return uiLanguage === 'tagalog' ? 'fil-PH' : 'en-PH';
}

function getPreferredSpeechVoice(languageCode) {
  if (!window.speechSynthesis || typeof window.speechSynthesis.getVoices !== 'function') return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const target = languageCode.toLowerCase();
  const isTagalog = target.startsWith('fil-');
  const targetFamily = isTagalog ? /^(fil|tl)(-|$)/i : /^en(-|$)/i;
  const candidates = voices.filter((voice) => targetFamily.test(String(voice.lang || '')));
  if (!candidates.length) return null;

  const scoreVoice = (voice) => {
    const voiceLang = String(voice.lang || '').toLowerCase();
    const voiceName = String(voice.name || '');
    let score = 0;
    if (voiceLang === target) score += 100;
    if (isTagalog && /tagalog|filipino/i.test(voiceName)) score += 30;
    if (/natural|neural|enhanced|premium/i.test(voiceName)) score += 25;
    if (/online|google|microsoft/i.test(voiceName)) score += 4;
    if (voice.localService) score += 1;
    return score;
  };

  return candidates.sort((a, b) => scoreVoice(b) - scoreVoice(a))[0] || null;
}

function speakText(rawText, lang, btnElement) {
  if (!isConsultationOnline()) return;
  // Toggle stop if already speaking this bubble
  if (btnElement && currentSpeakingBtn === btnElement && isSpeechPlaybackActive) {
    stopAiSpeech();
    return;
  }

  stopAiSpeech();

  // If globally muted and triggered automatically, do not speak
  if (isAiVoiceMuted && !btnElement) {
    return;
  }

  const clean = getCleanSpeechText(rawText);
  if (!clean) return;

  const playbackToken = speechPlaybackToken;
  isSpeechPlaybackActive = true;
  currentSpeakingBtn = btnElement || null;

  if (btnElement) {
    btnElement.classList.add('speaking');
    btnElement.title = 'Generating narrated audio…';
    const span = btnElement.querySelector('span');
    if (span) span.textContent = 'Preparing…';
  }

  playCloudNarration(clean, lang, btnElement, playbackToken);
}

function splitNarrationText(text, maxLength = 1800) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const chunks = [];
  let chunk = '';

  words.forEach((word) => {
    if (word.length > maxLength) {
      if (chunk) chunks.push(chunk);
      for (let index = 0; index < word.length; index += maxLength) {
        chunks.push(word.slice(index, index + maxLength));
      }
      chunk = '';
      return;
    }

    const next = chunk ? `${chunk} ${word}` : word;
    if (next.length > maxLength) {
      chunks.push(chunk);
      chunk = word;
    } else {
      chunk = next;
    }
  });

  if (chunk) chunks.push(chunk);
  return chunks;
}

function finishNarration(playbackToken, btnElement) {
  if (playbackToken !== speechPlaybackToken) return;
  isSpeechPlaybackActive = false;
  if (btnElement) {
    btnElement.classList.remove('speaking');
    btnElement.title = 'Read aloud / Stop';
    const span = btnElement.querySelector('span');
    if (span) span.textContent = 'Read';
  }
  if (currentSpeakingBtn === btnElement) currentSpeakingBtn = null;
}

function showNarrationUnavailable(playbackToken, btnElement) {
  finishNarration(playbackToken, btnElement);
  if (!btnElement || playbackToken !== speechPlaybackToken) return;

  const span = btnElement.querySelector('span');
  if (span) span.textContent = 'Audio unavailable';
  btnElement.title = 'Narration is unavailable. Check your connection and try again.';
  setTimeout(() => {
    if (playbackToken === speechPlaybackToken && span && span.textContent === 'Audio unavailable') {
      span.textContent = 'Read';
      btnElement.title = 'Read aloud / Stop';
    }
  }, 2500);
}

async function playNarrationClip(text, lang, btnElement, playbackToken) {
  const controller = new AbortController();
  currentNarrationController = controller;
  let objectUrl = null;
  let audio = null;
  let cancelPlayback = null;

  try {
    const response = await fetch(narrationUrl(), {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({
        'Accept': 'audio/mpeg',
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ text, language: /^(tl|fil|tagalog|filipino)/i.test(String(lang || '')) ? 'tagalog' : 'english' }),
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`Cloud narration failed (${response.status}).`);
    const blob = await response.blob();
    if (!blob.size || (blob.type && !blob.type.toLowerCase().includes('audio'))) {
      throw new Error('Narration returned an invalid audio response.');
    }
    if (playbackToken !== speechPlaybackToken) return;

    objectUrl = URL.createObjectURL(blob);
    audio = new Audio(objectUrl);
    currentNarrationAudio = audio;
    currentNarrationObjectUrl = objectUrl;
    audio.volume = 1;

    await new Promise((resolve, reject) => {
      cancelPlayback = () => {
        const error = new Error('Narration playback stopped.');
        error.name = 'AbortError';
        reject(error);
      };
      currentNarrationCancel = cancelPlayback;
      audio.onplay = () => {
        if (playbackToken !== speechPlaybackToken) return;
        if (btnElement) {
          btnElement.title = 'Stop reading';
          const span = btnElement.querySelector('span');
          if (span) span.textContent = 'Stop';
        }
      };
      audio.onended = () => {
        if (currentNarrationCancel === cancelPlayback) currentNarrationCancel = null;
        resolve();
      };
      audio.onerror = () => {
        if (currentNarrationCancel === cancelPlayback) currentNarrationCancel = null;
        reject(new Error('Narration audio playback failed.'));
      };
      audio.play().catch(reject);
    });
  } finally {
    if (audio) {
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      if (currentNarrationAudio === audio) {
        currentNarrationAudio = null;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
    }
    if (objectUrl && currentNarrationObjectUrl === objectUrl) {
      currentNarrationObjectUrl = null;
      URL.revokeObjectURL(objectUrl);
    }
    if (currentNarrationController === controller) currentNarrationController = null;
    if (currentNarrationCancel === cancelPlayback) currentNarrationCancel = null;
  }
}

function playDeviceSpeechFallback(text, lang, btnElement, playbackToken) {
  if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
    return Promise.reject(new Error('Device speech is unavailable.'));
  }

  const languageCode = getSpeechLanguageCode(lang);
  const voice = getPreferredSpeechVoice(languageCode);
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = voice && voice.lang ? voice.lang : languageCode;
  if (voice) utterance.voice = voice;
  utterance.rate = languageCode.startsWith('fil-') ? 0.95 : 0.97;
  utterance.pitch = 1;
  utterance.volume = 1;

  return new Promise((resolve, reject) => {
    utterance.onstart = () => {
      if (playbackToken !== speechPlaybackToken) return;
      if (btnElement) {
        btnElement.title = 'Stop reading';
        const span = btnElement.querySelector('span');
        if (span) span.textContent = 'Stop';
      }
    };
    utterance.onend = () => {
      finishNarration(playbackToken, btnElement);
      resolve();
    };
    utterance.onerror = () => {
      finishNarration(playbackToken, btnElement);
      reject(new Error('Device speech playback failed.'));
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch (error) {
      reject(error);
    }
  });
}

// Read aloud with the phone's or computer's own voice. Set to true to use the online narrator again.
const USE_ONLINE_NARRATOR = false;
// Browsers load their voice list on first request, so ask early.
if (window.speechSynthesis && window.speechSynthesis.getVoices) window.speechSynthesis.getVoices();

async function playCloudNarration(text, lang, btnElement, playbackToken) {
  if (!USE_ONLINE_NARRATOR) {
    try {
      await playDeviceSpeechFallback(text, lang, btnElement, playbackToken);
    } catch (_) {
      showNarrationUnavailable(playbackToken, btnElement);
    }
    return;
  }

  const chunks = splitNarrationText(text);
  let nextChunk = 0;

  try {
    for (; nextChunk < chunks.length; nextChunk += 1) {
      if (playbackToken !== speechPlaybackToken) return;
      await playNarrationClip(chunks[nextChunk], lang, btnElement, playbackToken);
    }
    finishNarration(playbackToken, btnElement);
  } catch (error) {
    if (playbackToken !== speechPlaybackToken || error?.name === 'AbortError') return;

    console.warn('Online narration failed; trying the device voice.', error);
    const remainingText = chunks.slice(nextChunk).join(' ');
    try {
      await playDeviceSpeechFallback(remainingText || text, lang, btnElement, playbackToken);
    } catch (_) {
      showNarrationUnavailable(playbackToken, btnElement);
    }
  }
}

function toggleSpeechBubble(btn) {
  if (!isConsultationOnline()) return;
  const bubble = btn.closest('.chat-bubble');
  const contentEl = bubble ? bubble.querySelector('.chat-text-content') : btn.previousElementSibling;
  const text = contentEl ? (contentEl.innerHTML || contentEl.textContent) : '';
  const lang = (bubble && bubble.getAttribute('data-lang')) || 'tagalog';
  speakText(text, lang, btn);
}

function formatAiMessage(rawText) {
  if (!rawText) return '';
  let text = String(rawText).trim();

  // Escape basic HTML safe characters
  text = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Bold formatting: **bold** or __bold__
  text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__(.+?)__/g, '<strong>$1</strong>');

  // Italic formatting: *italic*
  text = text.replace(/(^|[^\*])\*([^\*]+)\*([^\*]|$)/g, '$1<em>$2</em>$3');

  // Headers
  text = text.replace(/^###\s+(.+)$/gm, '<h4>$1</h4>');
  text = text.replace(/^##\s+(.+)$/gm, '<h4>$1</h4>');
  text = text.replace(/^#\s+(.+)$/gm, '<h3>$1</h3>');

  // Break into lines to parse paragraphs, bullet lists, and numbered lists
  const lines = text.split(/\r?\n/);
  let html = '';
  let inUl = false;
  let inOl = false;
  let currentP = [];

  const flushP = () => {
    if (currentP.length > 0) {
      const pJoined = currentP.join('<br>');
      if (pJoined.trim()) {
        html += '<p>' + pJoined + '</p>';
      }
      currentP = [];
    }
  };

  const closeLists = () => {
    if (inUl) { html += '</ul>'; inUl = false; }
    if (inOl) { html += '</ol>'; inOl = false; }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    if (!line) {
      flushP();
      closeLists();
      continue;
    }

    if (line.startsWith('<h4>') || line.startsWith('<h3>')) {
      flushP();
      closeLists();
      html += line;
      continue;
    }

    // Bullet points: *, -, •
    const bulletMatch = line.match(/^[\*\-•]\s+(.*)$/);
    if (bulletMatch) {
      flushP();
      if (inOl) { html += '</ol>'; inOl = false; }
      if (!inUl) { html += '<ul>'; inUl = true; }
      html += '<li>' + bulletMatch[1] + '</li>';
      continue;
    }

    // Numbered lists: 1. or 1)
    const numberMatch = line.match(/^(\d+)[\.\)]\s+(.*)$/);
    if (numberMatch) {
      flushP();
      if (inUl) { html += '</ul>'; inUl = false; }
      if (!inOl) { html += '<ol>'; inOl = true; }
      html += '<li>' + numberMatch[2] + '</li>';
      continue;
    }

    // Normal paragraph line
    closeLists();
    currentP.push(line);
  }

  flushP();
  closeLists();

  return html || ('<p>' + text + '</p>');
}

async function sendMessage() {
  if (!isConsultationOnline()) return;
  const input = document.getElementById('chatInput');
  if (!input || isConsultationSending) return;
  const typedMessage = input.value.trim();
  if (!typedMessage) return;

  const container = document.getElementById('chatMessages');
  if (!container) return;

  const uiLang = (document.getElementById('uiLanguage') || {}).value || 'tagalog';
  const language = detectLanguage(typedMessage, uiLang);
  const msg = withOryScanContext(typedMessage, language);

  const userBubble = document.createElement('div');
  userBubble.className = 'chat-bubble user fade-in';
  userBubble.setAttribute('data-lang', language);
  userBubble.innerHTML = '<p>' + escapeHtml(msg).replace(/\n/g, '<br>') + '</p>';
  container.appendChild(userBubble);
  input.value = '';
  container.scrollTop = container.scrollHeight;

  isConsultationSending = true;
  input.disabled = true;
  const sendButton = document.querySelector('#consultation .send-btn');
  if (sendButton) sendButton.disabled = true;

  const pendingBubble = document.createElement('div');
  pendingBubble.className = 'chat-bubble ai chat-pending';
  pendingBubble.setAttribute('role', 'status');
  pendingBubble.innerHTML = '<p>' + (language === 'tagalog' ? 'Sandali, naghahanda ng sagot…' : 'Preparing an answer…') + '</p>';
  container.appendChild(pendingBubble);
  container.scrollTop = container.scrollHeight;

  try {
    await ensureCsrfCookie();
    const response = await fetch(apiUrl('/consultation/send'), {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ message: msg, language: language }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success || typeof data.ai_response !== 'string' || !data.ai_response.trim()) {
      const error = new Error(data.message || 'The consultation request failed.');
      error.status = response.status;
      error.code = data.code || null;
      throw error;
    }

    pendingBubble.remove();
    const reply = data.ai_response.trim();
    const replyLang = data.language || language;
    appendAIBubble(reply, replyLang, container);
    const voiceSetting = (document.getElementById('voiceSetting') || {}).value;
    if (voiceSetting !== 'manual' && !isAiVoiceMuted) speakText(reply, replyLang);
  } catch (error) {
    pendingBubble.remove();
    userBubble.remove();
    input.value = typedMessage;

    let failureMessage;
    if (error.code === 'ai_not_configured') {
      failureMessage = language === 'tagalog'
        ? 'Hindi pa naka-configure ang AI Consultant. Nasa input pa rin ang tanong mo; ipaalam ito sa system administrator.'
        : 'The AI Consultant is not configured yet. Your question is still in the input; please notify the system administrator.';
    } else if (error.status === 503) {
      failureMessage = language === 'tagalog'
        ? 'Hindi makakonekta ngayon sa AI Consultant. Nasa input pa rin ang tanong mo; pakisubukang muli mamaya.'
        : 'The AI Consultant is temporarily unavailable. Your question is still in the input; please try again later.';
    } else if (error.status === 401 || error.status === 419) {
      failureMessage = language === 'tagalog'
        ? 'Nag-expire ang iyong session. Mag-sign in muli bago magpadala ng tanong.'
        : 'Your session has expired. Please sign in again before sending your question.';
    } else if (error.status >= 500) {
      failureMessage = language === 'tagalog'
        ? 'Nagkaroon ng problema sa server. Nasa input pa rin ang tanong mo; pakisubukan muli mamaya.'
        : 'The server encountered a problem. Your question is still in the input; please try again later.';
    } else {
      failureMessage = language === 'tagalog'
        ? 'Hindi naipadala ang tanong. Suriin ang iyong koneksyon at subukang muli.'
        : 'Your question could not be sent. Check your connection and try again.';
    }
    appendAIBubble(failureMessage, language, container);
  } finally {
    isConsultationSending = false;
    updateConsultationAvailability();
  }
}

function appendAIBubble(content, language, container) {
  const currentLang = language || 'tagalog';
  const targetLang = (currentLang.toLowerCase() === 'tagalog') ? 'english' : 'tagalog';
  const targetLabel = (targetLang === 'english') ? 'Translate to English' : 'Translate to Tagalog';

  const aiBubble = document.createElement('div');
  aiBubble.className = 'chat-bubble ai fade-in';
  aiBubble.setAttribute('data-lang', currentLang);
  aiBubble.setAttribute('data-raw-content', String(content));
  aiBubble.setAttribute('data-text-' + currentLang, String(content));
  aiBubble.innerHTML =
    '<div class="chat-text-content">' + formatAiMessage(content) + '</div>' +
    '<div class="chat-bubble-footer">' +
    '<button type="button" class="translate-bubble-btn" onclick="translateAiBubble(this)" title="Translate message">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M5 8l6 6"/><path d="M4 14l6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="M22 22l-5-10-5 10"/><path d="M14 18h6"/></svg>' +
    '<span>' + targetLabel + '</span>' +
    '</button>' +
    '<button type="button" class="audio-speaker-btn" onclick="toggleSpeechBubble(this)" title="Read aloud / Stop">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>' +
    '<span>Read</span>' +
    '</button>' +
    '</div>';
  container.appendChild(aiBubble);
  container.scrollTop = container.scrollHeight;
}

async function translateAiBubble(btn) {
  if (!isConsultationOnline()) return;
  const bubble = btn.closest('.chat-bubble.ai');
  if (!bubble) return;
  const contentEl = bubble.querySelector('.chat-text-content');
  if (!contentEl) return;

  const currentLang = (bubble.getAttribute('data-lang') || 'tagalog').toLowerCase();
  const targetLang = (currentLang === 'tagalog') ? 'english' : 'tagalog';

  // Ensure current text is saved for current language
  if (!bubble.getAttribute('data-text-' + currentLang)) {
    const existing = bubble.getAttribute('data-raw-content') || contentEl.innerText || contentEl.textContent;
    bubble.setAttribute('data-text-' + currentLang, (existing || '').trim());
  }

  const labelSpan = btn.querySelector('span');
  const originalLabel = labelSpan ? labelSpan.textContent : '';

  // 1. Instant swap if translation was already loaded before
  const cachedTranslation = bubble.getAttribute('data-text-' + targetLang);
  if (cachedTranslation && cachedTranslation.trim()) {
    if (typeof stopAiSpeech === 'function') stopAiSpeech();
    contentEl.innerHTML = formatAiMessage(cachedTranslation);
    bubble.setAttribute('data-lang', targetLang);
    bubble.setAttribute('data-raw-content', cachedTranslation);
    if (labelSpan) {
      labelSpan.textContent = (targetLang === 'english') ? 'Translate to Tagalog' : 'Translate to English';
    }
    return;
  }

  const rawContent = bubble.getAttribute('data-text-' + currentLang) || bubble.getAttribute('data-raw-content') || contentEl.innerText || contentEl.textContent;
  if (!rawContent || !rawContent.trim()) return;

  // Set loading state on button
  btn.disabled = true;
  btn.classList.add('translating');
  if (labelSpan) labelSpan.textContent = 'Translating...';

  try {
    const res = await fetch(apiUrl('/consultation/translate'), {
      method: 'POST',
      credentials: 'include',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        text: rawContent,
        target_language: targetLang
      })
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data && data.success && data.translated_text) {
      const translated = data.translated_text.trim();
      if (typeof stopAiSpeech === 'function') stopAiSpeech();
      bubble.setAttribute('data-text-' + targetLang, translated);
      contentEl.innerHTML = formatAiMessage(translated);
      bubble.setAttribute('data-lang', targetLang);
      bubble.setAttribute('data-raw-content', translated);

      const nextLang = (targetLang === 'english') ? 'tagalog' : 'english';
      const nextLabel = (nextLang === 'english') ? 'Translate to English' : 'Translate to Tagalog';
      if (labelSpan) labelSpan.textContent = nextLabel;
    } else {
      if (labelSpan) {
        labelSpan.textContent = (targetLang === 'english') ? 'Translation unavailable' : 'Hindi maisalin';
        setTimeout(() => { if (labelSpan) labelSpan.textContent = originalLabel; }, 2500);
      }
    }
  } catch (err) {
    console.error('Translation error:', err);
    if (labelSpan) {
      labelSpan.textContent = (targetLang === 'english') ? 'Network error' : 'May problema sa koneksyon';
      setTimeout(() => { if (labelSpan) labelSpan.textContent = originalLabel; }, 2500);
    }
  } finally {
    btn.disabled = false;
    btn.classList.remove('translating');
    updateConsultationAvailability();
  }
}

function detectLanguage(text, defaultLang) {
  const t = String(text || '').toLowerCase();
  const tagalogWords = /\b(?:ako|ikaw|siya|kami|tayo|kayo|sila|ko|mo|ang|ng|mga|sa|na|po|opo|naman|ba|ito|iyan|iyon|dahil|kasi|paano|bakit|ano|saan|kailan|alin|may|wala|gusto|pwede|maaari|hindi|huwag|sakit|dahon|palay|tanim|gamot|lupa|pataba|tubig|ulan|bukid|peste)\b/u;
  const englishWords = /\b(?:hello|hi|what|how|why|when|where|please|thank(?:s| you)?|yes|no|rice|disease|treatment|fungicide|dosage|can|could|should|would|is|are|the|my|your)\b/u;

  // Prefer clear Filipino cues in mixed Taglish messages. Use word boundaries
  // so short fragments such as "hi" inside another word cannot change language.
  if (tagalogWords.test(t)) return 'tagalog';
  if (englishWords.test(t)) return 'english';
  return defaultLang === 'tagalog' ? 'tagalog' : 'english';
}

function languageLabel(lang) {
  if (lang === 'english') return 'English';
  return 'Tagalog';
}

async function loadChatMessages() {
  if (!isConsultationOnline()) return;
  await ensureCsrfCookie();
  if (!isConsultationOnline()) return;
  fetch(apiUrl('/consultation/messages'), {
    credentials: 'include',
    headers: authHeaders(),
  })
    .then(r => r.json())
    .then(data => {
      if (!data || !data.success || !data.messages || !data.messages.length) return;
      const container = document.getElementById('chatMessages');
      if (!container) return;
      const keep = container.querySelector('.chat-time');
      container.innerHTML = '';
      if (keep) container.appendChild(keep.cloneNode(true));

      data.messages.forEach(m => {
        if (m.role === 'user') {
          const u = document.createElement('div');
          u.className = 'chat-bubble user fade-in';
          u.setAttribute('data-lang', m.language || 'tagalog');
          u.innerHTML = '<p>' + escapeHtml(m.content).replace(/\n/g, '<br>') + '</p>';
          container.appendChild(u);
        } else {
          appendAIBubble(m.content, m.language || 'tagalog', container);
        }
      });
      container.scrollTop = container.scrollHeight;
    })
    .catch(() => { });
}

function toggleVoiceRecognition() {
  if (!isConsultationOnline()) return;
  const btn = document.getElementById('voiceBtn');
  if (!btn) return;
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    alert('Voice recognition is not supported in this browser. Please use Chrome or Edge.');
    return;
  }

  if (!isRecording) {
    speechRecognition = new SpeechRec();
    const uiLang = (document.getElementById('uiLanguage') || {}).value || 'english';
    speechRecognition.lang = uiLang === 'tagalog' ? 'fil-PH' : 'en-US';
    speechRecognition.continuous = false;
    speechRecognition.interimResults = false;

    speechRecognition.onstart = () => {
      isRecording = true;
      btn.classList.add('recording');
      const ci = document.getElementById('chatInput');
      if (ci) ci.placeholder = 'Listening... Speak now';
    };

    speechRecognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      const ci = document.getElementById('chatInput');
      if (ci) ci.value = transcript;
      sendMessage();
    };

    speechRecognition.onerror = () => {
      isRecording = false;
      btn.classList.remove('recording');
    };

    speechRecognition.onend = () => {
      isRecording = false;
      btn.classList.remove('recording');
      const ci = document.getElementById('chatInput');
      if (ci) {
        ci.placeholder = isConsultationOnline()
          ? (ci.dataset.onlinePlaceholder || 'Ask about rice symptoms, crop care, irrigation...')
          : 'Internet required for AI Consultant';
      }
    };

    try { speechRecognition.start(); } catch (e) { }
  } else {
    if (speechRecognition) {
      try { speechRecognition.stop(); } catch (e) { }
    }
    isRecording = false;
    btn.classList.remove('recording');
  }
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/[&<>"']/g, function (c) {
    switch (c) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
    }
    return c;
  });
}

/* ═══════════ ADMIN EXECUTIVE DASHBOARD ═══════════ */
const ADMIN_DASHBOARD_VALUES = ['adminDashTotalUsers', 'adminDashTotalScans', 'adminDashDetectedDiseases', 'adminDashHealthyLeaves', 'adminDashUserBreakdown', 'adminDashTodayScans', 'adminDashOutbreakPercent', 'adminDashHealthyRatio'];

function showAdminDashboardError(message) {
  setAdminOverviewStatus(message);
  ADMIN_DASHBOARD_VALUES.forEach(id => setLoadedText(document.getElementById(id), '—'));
  renderBoardMessage('admin', 'The disease board is unavailable right now.');
}

async function loadAdminDashboard() {
  if (needsDashboardPlaceholder('admin')) {
    ADMIN_DASHBOARD_VALUES.forEach(id => setTextSkeleton(document.getElementById(id), '48px', 'Loading dashboard totals...'));
    setDataSkeleton(document.getElementById('adminBoardLanes'), activitySkeletonMarkup(6, 'Loading disease board...'));
    setDataSkeleton(document.getElementById('adminBoardSpot'), activitySkeletonMarkup(1, 'Loading latest scan...'));
  }

  try {
    await ensureCsrfCookie();
    const response = await fetch(apiUrl('/admin/overview'), { credentials: 'include', headers: authHeaders() });
    const data = await response.json();
    if (!data?.success || !data.data) {
      showAdminDashboardError('Dashboard data could not be loaded. Open the dashboard again to retry.');
      return;
    }
    const stats = data.data.stats || {};
    const total = Number(stats.total_scans) || 0;
    const healthy = Math.min(total, Number(stats.healthy_leaves) || 0);
    const share = value => total ? `${Math.round(value / total * 1000) / 10}% of scans` : 'No scans yet';
    const values = {
      adminDashTotalUsers: stats.total_users || 0,
      adminDashUserBreakdown: `${stats.total_farmers || 0} farmers, ${stats.total_staff || 0} staff, ${stats.total_admins || 0} admin`,
      adminDashTotalScans: total,
      adminDashTodayScans: stats.today_scans || 0,
      adminDashDetectedDiseases: total - healthy,
      adminDashOutbreakPercent: share(total - healthy),
      adminDashHealthyLeaves: healthy,
      adminDashHealthyRatio: share(healthy),
    };
    Object.entries(values).forEach(([id, value]) => setLoadedText(document.getElementById(id), value));
    setAdminOverviewStatus('');
    renderAdminBoard(data.data);
  } catch (_) {
    showAdminDashboardError('Unable to refresh the dashboard. Check your connection and try again.');
  }
}

function setAdminOverviewStatus(message) {
  const status = document.getElementById('adminOverviewStatus');
  if (!status) return;
  status.textContent = message;
  status.hidden = !message;
}

/* ═══════════ ADMIN USER MANAGEMENT ═══════════ */
/* ═══════════ ADMIN USER MANAGEMENT ═══════════ */
let adminAllUsersList = [];
let adminFarmersList = [];
let adminStaffList = [];
let activeAdminRoleFilter = 'all';
const ADMIN_USERS_PER_PAGE = 20;
let adminUsersCurrentPage = 1;
let adminFilteredUsersList = [];

async function loadAdminUsers() {
  const tbody = document.getElementById('adminUsersTableBody');
  ['adminTabAllUsersCount', 'adminTabFarmersCount', 'adminTabStaffCount', 'adminStatScans'].forEach(id => setTextSkeleton(document.getElementById(id), '44px', 'Loading account totals...'));
  setDataSkeleton(tbody, tableSkeletonMarkup(7, 5, 'Loading user accounts...'));
  try {
    await ensureCsrfCookie();
  } catch (_) {
    ['adminTabAllUsersCount', 'adminTabFarmersCount', 'adminTabStaffCount', 'adminStatScans'].forEach(id => setLoadedText(document.getElementById(id), '—'));
    renderAdminEmpty('adminUsersTableBody', 'Unable to connect to server.');
    renderAdminUsersPagination(0);
    return;
  }
  fetch(apiUrl('/admin/users'), {
    credentials: 'include',
    headers: authHeaders(),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success && data.data) {
        // Admin accounts are not managed here, so leave them out of the list and the totals.
        const isManagedAccount = user => user.role !== 'admin';
        adminAllUsersList = (data.data.users || []).filter(isManagedAccount);
        adminFarmersList = (data.data.farmers || []).filter(isManagedAccount);
        adminStaffList = (data.data.staff || []).filter(isManagedAccount);
        const stats = data.data.stats || {};

        setLoadedText(document.getElementById('adminTabAllUsersCount'), adminAllUsersList.length);
        setLoadedText(document.getElementById('adminTabFarmersCount'), adminAllUsersList.filter(user => user.role === 'farmer').length);
        setLoadedText(document.getElementById('adminTabStaffCount'), adminAllUsersList.filter(user => user.role === 'agri_worker').length);
        setLoadedText(document.getElementById('adminStatScans'), stats.total_scans || 0);

        filterAdminUsersList();
      } else {
        ['adminTabAllUsersCount', 'adminTabFarmersCount', 'adminTabStaffCount', 'adminStatScans'].forEach(id => setLoadedText(document.getElementById(id), '—'));
        renderAdminEmpty('adminUsersTableBody', data.message || 'Failed to load user accounts.');
        renderAdminUsersPagination(0);
      }
    })
    .catch(() => {
      ['adminTabAllUsersCount', 'adminTabFarmersCount', 'adminTabStaffCount', 'adminStatScans'].forEach(id => setLoadedText(document.getElementById(id), '—'));
      renderAdminEmpty('adminUsersTableBody', 'Unable to connect to server.');
      renderAdminUsersPagination(0);
    });
}

function switchAdminUsersTab(role) {
  activeAdminRoleFilter = role;
  adminUsersCurrentPage = 1;
  const tabs = ['all', 'farmer', 'agri_worker'];
  tabs.forEach(t => {
    const idMap = {
      all: 'adminTabAllUsersBtn',
      farmer: 'adminTabFarmersBtn',
      agri_worker: 'adminTabStaffBtn',
    };
    const btn = document.getElementById(idMap[t]);
    if (btn) {
      btn.classList.toggle('active', t === role);
      btn.setAttribute('aria-pressed', String(t === role));
    }
  });
  filterAdminUsersList();
}

function filterAdminUsersList(resetPage = false) {
  if (resetPage) adminUsersCurrentPage = 1;

  const query = (document.getElementById('adminSearchInput')?.value || '').toLowerCase().trim();
  let list = adminAllUsersList;
  if (activeAdminRoleFilter !== 'all') {
    list = list.filter(u => u.role === activeAdminRoleFilter);
  }
  if (query) {
    list = list.filter(u =>
      (u.name || '').toLowerCase().includes(query) ||
      (u.email || '').toLowerCase().includes(query) ||
      (u.location || '').toLowerCase().includes(query) ||
      (u.role_label || '').toLowerCase().includes(query)
    );
  }

  // Keep the small admin and staff groups on the first page.
  const roleOrder = { admin: 0, agri_worker: 1, farmer: 2 };
  list = [...list].sort((a, b) => (roleOrder[a.role] ?? 3) - (roleOrder[b.role] ?? 3));

  adminFilteredUsersList = list;
  const totalPages = Math.max(1, Math.ceil(list.length / ADMIN_USERS_PER_PAGE));
  adminUsersCurrentPage = Math.min(Math.max(1, adminUsersCurrentPage), totalPages);

  const startIndex = (adminUsersCurrentPage - 1) * ADMIN_USERS_PER_PAGE;
  const pageUsers = list.slice(startIndex, startIndex + ADMIN_USERS_PER_PAGE);

  renderAdminUsersTable(pageUsers);
  renderAdminUsersPagination(list.length);
}

function changeAdminUsersPage(page) {
  const totalPages = Math.max(1, Math.ceil(adminFilteredUsersList.length / ADMIN_USERS_PER_PAGE));
  const nextPage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  if (nextPage === adminUsersCurrentPage) return;

  adminUsersCurrentPage = nextPage;
  filterAdminUsersList();

  const tableCard = document.getElementById('adminUsersTableBody')?.closest('.admin-table-card');
  if (tableCard) {
    tableCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function renderAdminUsersPagination(totalUsers) {
  const paginationBar = document.getElementById('adminUsersPagination');
  const paginationInfo = document.getElementById('adminUsersPaginationInfo');
  const paginationControls = document.getElementById('adminUsersPaginationControls');
  if (!paginationBar || !paginationInfo || !paginationControls) return;

  if (!totalUsers) {
    paginationBar.hidden = true;
    paginationInfo.textContent = '';
    paginationControls.innerHTML = '';
    return;
  }

  const totalPages = Math.ceil(totalUsers / ADMIN_USERS_PER_PAGE);
  const firstUser = ((adminUsersCurrentPage - 1) * ADMIN_USERS_PER_PAGE) + 1;
  const lastUser = Math.min(adminUsersCurrentPage * ADMIN_USERS_PER_PAGE, totalUsers);
  paginationBar.hidden = false;
  paginationInfo.textContent = `Showing ${firstUser}–${lastUser} of ${totalUsers} users`;

  const visiblePages = totalPages <= 7
    ? Array.from({ length: totalPages }, (_, index) => index + 1)
    : [1, adminUsersCurrentPage - 1, adminUsersCurrentPage, adminUsersCurrentPage + 1, totalPages]
      .filter(page => page >= 1 && page <= totalPages)
      .filter((page, index, pages) => pages.indexOf(page) === index)
      .sort((a, b) => a - b);

  let pageButtons = '';
  let previousPage = 0;
  visiblePages.forEach(page => {
    if (previousPage && page - previousPage > 1) {
      pageButtons += '<span class="page-ellipsis" aria-hidden="true">…</span>';
    }
    pageButtons += `
      <button type="button" class="page-btn${page === adminUsersCurrentPage ? ' active' : ''}"
        onclick="changeAdminUsersPage(${page})" aria-label="Go to page ${page}"
        ${page === adminUsersCurrentPage ? 'aria-current="page"' : ''}>${page}</button>
    `;
    previousPage = page;
  });

  paginationControls.innerHTML = `
    <button type="button" class="page-btn" onclick="changeAdminUsersPage(${adminUsersCurrentPage - 1})"
      aria-label="Previous user page" ${adminUsersCurrentPage === 1 ? 'disabled' : ''}>‹</button>
    ${pageButtons}
    <button type="button" class="page-btn" onclick="changeAdminUsersPage(${adminUsersCurrentPage + 1})"
      aria-label="Next user page" ${adminUsersCurrentPage === totalPages ? 'disabled' : ''}>›</button>
  `;
}

function renderAdminUsersTable(users) {
  const tbody = document.getElementById('adminUsersTableBody');
  if (!tbody) return;
  clearDataSkeleton(tbody);

  if (!users || users.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-table-msg">No user accounts found matching current filter.</td></tr>';
    return;
  }

  tbody.innerHTML = users.map(u => {
    const initials = (u.name || 'U').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
    const roleBadgeClass = u.role === 'admin' ? 'admin' : (u.role === 'agri_worker' ? 'agri_worker' : 'farmer');
    const avatarContent = u.avatar_url
      ? `<img src="${u.avatar_url}" alt="${escapeHtml(u.name)}" style="width:100%; height:100%; object-fit:cover; border-radius:50%;">`
      : initials;

    return `
      <tr>
        <td style="width: 55px;">
          <div class="u-avatar" style="background: ${u.role === 'admin' ? '#d97706' : (u.role === 'agri_worker' ? '#0284c7' : '#166534')};">${avatarContent}</div>
        </td>
        <td>
          <div class="user-cell">
            <div class="u-info">
              <div class="u-name">${escapeHtml(u.name)}</div>
              <div class="u-email">${escapeHtml(u.email)}</div>
            </div>
          </div>
        </td>
        <td><span class="role-badge ${roleBadgeClass}">${escapeHtml(u.role_label)}</span></td>
        <td><strong>${escapeHtml(u.location)}</strong></td>
        <td>
          <button type="button" class="scan-count-badge" data-name="${escapeHtml(u.name)}" onclick="openAdminUserScansModal(${Number(u.id)}, this.dataset.name)" title="View scan history" style="cursor: pointer; border: none;">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            ${u.scans_count || 0} ${Number(u.scans_count) === 1 ? 'scan' : 'scans'}
          </button>
        </td>
        <td><span style="color: var(--neutral-500); font-size: 12px;">${escapeHtml(u.created_at)}</span></td>
        <td>
          <div class="action-btns-group" style="justify-content: flex-end;">
            <button class="action-icon-btn edit" onclick="openAdminEditModal(${JSON.stringify(u).replace(/"/g, '&quot;')})" title="Edit Account">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="action-icon-btn delete" onclick="handleAdminDeleteUser(${u.id}, '${escapeHtml(u.name)}')" title="Delete Account">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
  arrangeUsersByRole(tbody, users);
}

function renderAdminEmpty(tbodyId, msg) {
  const tbody = document.getElementById(tbodyId);
  if (tbody) {
    clearDataSkeleton(tbody);
    tbody.innerHTML = `<tr><td colspan="7" class="empty-table-msg">${escapeHtml(msg)}</td></tr>`;
  }
}

async function openAdminUserScansModal(userId, userName) {
  const titleEl = document.getElementById('adminUserScansModalTitle');
  const subEl = document.getElementById('adminUserScansModalSubtitle');
  const tbody = document.getElementById('adminUserScansTableBody');

  tbody.dataset.userId = String(userId);
  if (titleEl) titleEl.textContent = `${userName}'s Scan History`;
  if (subEl) subEl.textContent = 'Saved rice leaf scans, newest first';
  setDataSkeleton(tbody, tableSkeletonMarkup(5, 4, 'Loading user scan history...'));

  openModal('modalAdminUserScans');

  fetch(apiUrl(`/admin/users/${userId}/scans`), {
    credentials: 'include',
    headers: authHeaders(),
  })
    .then(r => r.json())
    .then(data => {
      if (tbody.dataset.userId !== String(userId)) return;
      clearDataSkeleton(tbody);
      if (data && data.success && Array.isArray(data.scans)) {
        const scans = data.scans;
        if (scans.length === 0) {
          tbody.innerHTML = '<tr><td colspan="5" class="empty-table-msg">This user has not submitted any leaf scans yet.</td></tr>';
          return;
        }
        tbody.innerHTML = scans.map(s => {
          const resolvedUserThumb = resolveClientImageUrl(s.image_url);
          const imgThumb = resolvedUserThumb
            ? `<img src="${resolvedUserThumb}" alt="Uploaded scan photo" onerror="markScanPhotoUnavailable(this);" style="width:38px; height:38px; border-radius:6px; object-fit:cover; border:1px solid var(--neutral-200);">`
            : `<div aria-label="Uploaded photo unavailable" title="Uploaded photo unavailable" style="width:38px; height:38px; border-radius:6px; background:var(--neutral-100); display:flex; align-items:center; justify-content:center; color:var(--neutral-400);">📷</div>`;
          const sevBadge = recordSeverityBadge(s);

          return `
            <tr>
              <td>${imgThumb}</td>
              <td><strong>${escapeHtml(s.disease_name)}</strong></td>
              <td><strong>${formatConfidencePercent(s.confidence)}</strong></td>
              <td>${sevBadge}</td>
              <td><span style="font-size:12px; color:var(--neutral-500);">${escapeHtml(s.created_at)}</span></td>
            </tr>
          `;
        }).join('');
      } else {
        if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="empty-table-msg">Unable to load scan records.</td></tr>';
      }
    })
    .catch(() => {
      if (tbody.dataset.userId !== String(userId)) return;
      if (tbody) tbody.innerHTML = '<tr><td colspan="5" class="empty-table-msg">Network error while fetching scans.</td></tr>';
      clearDataSkeleton(tbody);
    });
}

async function handleAdminAddUser(e) {
  e.preventDefault();
  const name = document.getElementById('adminNewName').value.trim();
  const email = document.getElementById('adminNewEmail').value.trim();
  const role = document.getElementById('adminNewRole').value;
  const location = document.getElementById('adminNewLocation').value.trim();
  const phone = (document.getElementById('adminNewPhone')?.value || '').trim();
  const password = document.getElementById('adminNewPassword').value;
  const btn = document.getElementById('adminAddUserBtn');
  const errBanner = document.getElementById('adminAddUserError');
  const okBanner = document.getElementById('adminAddUserSuccess');

  errBanner.classList.remove('show');
  okBanner.classList.remove('show');
  if (btn) { btn.disabled = true; btn.textContent = 'Creating...'; }

  await ensureCsrfCookie();
  fetch(apiUrl('/admin/users'), {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ name, email, role, location, phone, password }),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        okBanner.textContent = data.message || 'Account created successfully!';
        okBanner.classList.add('show');
        document.getElementById('adminAddUserForm').reset();
        loadAdminUsers();
        setTimeout(() => {
          closeModal('modalAdminAddUser');
          okBanner.classList.remove('show');
        }, 800);
      } else {
        errBanner.textContent = data.message || 'Failed to create account.';
        errBanner.classList.add('show');
      }
    })
    .catch(() => {
      errBanner.textContent = 'Network error. Please try again.';
      errBanner.classList.add('show');
    })
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Create Account'; }
    });
}

let pendingDeleteUserId = null;

function openAdminEditModal(user) {
  if (!user) return;
  document.getElementById('adminEditUserId').value = user.id;
  document.getElementById('adminEditName').value = user.name || '';
  document.getElementById('adminEditEmail').value = user.email || '';
  document.getElementById('adminEditRole').value = user.role || 'farmer';
  document.getElementById('adminEditLocation').value = user.location === 'Not specified' ? '' : (user.location || '');
  const adminEditPhone = document.getElementById('adminEditPhone');
  if (adminEditPhone) adminEditPhone.value = user.phone || '';
  document.getElementById('adminEditPassword').value = '';

  const initials = (user.name || 'U').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
  const avatarEl = document.getElementById('adminEditUserAvatar');
  if (avatarEl) {
    if (user.avatar_url) {
      avatarEl.innerHTML = `<img src="${user.avatar_url}" alt="${escapeHtml(user.name)}" style="width:100%; height:100%; object-fit:cover; border-radius:50%;">`;
    } else {
      avatarEl.textContent = initials;
      avatarEl.style.background = user.role === 'admin' ? '#d97706' : (user.role === 'agri_worker' ? '#0284c7' : '#166534');
    }
  }
  const nameEl = document.getElementById('adminEditUserPreviewName');
  if (nameEl) nameEl.textContent = user.name || 'User';
  const roleEl = document.getElementById('adminEditUserPreviewRole');
  if (roleEl) roleEl.textContent = `${user.role_label || user.role} · ${user.location || 'Not specified'}`;

  document.getElementById('adminEditUserError').classList.remove('show');
  document.getElementById('adminEditUserSuccess').classList.remove('show');
  openModal('modalAdminEditUser');
}

async function handleAdminEditUser(e) {
  e.preventDefault();
  const id = document.getElementById('adminEditUserId').value;
  const name = document.getElementById('adminEditName').value.trim();
  const email = document.getElementById('adminEditEmail').value.trim();
  const role = document.getElementById('adminEditRole').value;
  const location = document.getElementById('adminEditLocation').value.trim();
  const phone = (document.getElementById('adminEditPhone')?.value || '').trim();
  const password = document.getElementById('adminEditPassword').value;
  const btn = document.getElementById('adminEditUserBtn');
  const errBanner = document.getElementById('adminEditUserError');
  const okBanner = document.getElementById('adminEditUserSuccess');

  errBanner.classList.remove('show');
  okBanner.classList.remove('show');
  if (btn) { btn.disabled = true; btn.textContent = 'Updating...'; }

  const payload = { name, email, role, location, phone };
  if (password) payload.password = password;

  await ensureCsrfCookie();
  fetch(apiUrl(`/admin/users/${id}`), {
    method: 'PUT',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        okBanner.textContent = data.message || 'Account updated successfully!';
        okBanner.classList.add('show');
        loadAdminUsers();
        setTimeout(() => {
          closeModal('modalAdminEditUser');
          okBanner.classList.remove('show');
        }, 800);
      } else {
        errBanner.textContent = data.message || 'Failed to update account.';
        errBanner.classList.add('show');
      }
    })
    .catch(() => {
      errBanner.textContent = 'Network error. Please try again.';
      errBanner.classList.add('show');
    })
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Update Account'; }
    });
}

function handleAdminDeleteUser(id, name) {
  pendingDeleteUserId = id;
  const nameEl = document.getElementById('adminDeleteUserName');
  if (nameEl) nameEl.textContent = name || 'this user';
  const errBanner = document.getElementById('adminDeleteUserError');
  if (errBanner) errBanner.classList.remove('show');
  openModal('modalAdminDeleteUser');
}

async function confirmAdminDeleteUser() {
  if (!pendingDeleteUserId) return;
  const btn = document.getElementById('confirmDeleteUserBtn');
  const errBanner = document.getElementById('adminDeleteUserError');

  if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
  if (errBanner) errBanner.classList.remove('show');

  await ensureCsrfCookie();
  fetch(apiUrl(`/admin/users/${pendingDeleteUserId}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        closeModal('modalAdminDeleteUser');
        pendingDeleteUserId = null;
        loadAdminUsers();
      } else {
        if (errBanner) {
          errBanner.textContent = data.message || 'Failed to delete account.';
          errBanner.classList.add('show');
        }
      }
    })
    .catch(() => {
      if (errBanner) {
        errBanner.textContent = 'Network error. Please try again.';
        errBanner.classList.add('show');
      }
    })
    .finally(() => {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
          <span>Yes, Delete Account</span>
        `;
      }
    });
}

/* ═══════════ ADMIN DISEASE MANAGEMENT ═══════════ */
let adminDiseasesList = [];
let pendingDeleteDiseaseId = null;

function adminDiseaseSkeletonMarkup() {
  const card = `
    <div class="admin-disease-skeleton" aria-hidden="true">
      <div class="admin-disease-skeleton-image"></div>
      <div class="admin-disease-skeleton-body">
        <div class="admin-disease-skeleton-line title"></div>
        <div class="admin-disease-skeleton-line short"></div>
        <div class="admin-disease-skeleton-line"></div>
        <div class="admin-disease-skeleton-line medium"></div>
        <div class="admin-disease-skeleton-treatment"></div>
        <div class="admin-disease-skeleton-actions"><i></i><i></i></div>
      </div>
    </div>`;
  return `<span class="sr-only" role="status">Loading disease records...</span>${card.repeat(3)}`;
}

async function loadAdminDiseases() {
  const container = document.getElementById('adminDiseasesGrid');
  if (container) {
    container.setAttribute('aria-busy', 'true');
    container.innerHTML = adminDiseaseSkeletonMarkup();
  }

  try {
    await ensureCsrfCookie();
    const response = await fetch(apiUrl('/admin/diseases'), {
      credentials: 'include',
      headers: authHeaders(),
    });
    const data = await response.json();
    if (!response.ok || !data?.success || !data?.data) {
      throw new Error('Failed to load disease library.');
    }

    adminDiseasesList = data.data.diseases || [];
    renderAdminDiseasesGrid();
  } catch (error) {
    if (container) {
      container.innerHTML = `<div class="admin-disease-load-error" role="alert">${error instanceof TypeError ? 'Network error while fetching diseases.' : 'Failed to load disease library. Please try again.'}</div>`;
    }
  } finally {
    container?.removeAttribute('aria-busy');
  }
}

function renderAdminDiseasesGrid() {
  const container = document.getElementById('adminDiseasesGrid');
  if (!container) return;

  if (adminDiseasesList.length === 0) {
    container.innerHTML = '<div class="empty-table-msg" style="grid-column: 1 / -1; padding: 40px 20px; text-align: center; color: var(--neutral-500); background: #fff; border-radius: 12px; border: 1px dashed var(--neutral-300);">No disease records match this filter. Click <strong>"Add Disease Info"</strong> to add a new disease.</div>';
    return;
  }

  container.innerHTML = adminDiseasesList.map(d => {
    const isActive = d.status === 'active' || d.is_active;
    const imgHtml = d.image_url
      ? `<img src="${d.image_url}" alt="${escapeHtml(d.name)}" style="width:100%; height:160px; object-fit:cover; border-radius:10px 10px 0 0; cursor:pointer;" onclick="openAdminViewDiseaseModal(${d.id})">`
      : `<div style="width:100%; height:130px; background:var(--green-50); display:flex; align-items:center; justify-content:center; color:var(--brand-green); border-radius:10px 10px 0 0; cursor:pointer;" onclick="openAdminViewDiseaseModal(${d.id})" aria-label="View ${escapeHtml(d.name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" width="34" height="34" aria-hidden="true"><path d="M20 4c-8 0-14 3-14 10a6 6 0 0 0 6 6c7 0 8-8 8-16Z"/><path d="M4 21c3-5 7-8 12-11"/></svg></div>`;

    const treatmentPreview = d.recommended_treatment || d.treatment || 'N/A';

    return `
      <div class="admin-disease-card">
        ${imgHtml}
        <div style="padding:16px; flex:1; display:flex; flex-direction:column;">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:6px;">
            <div style="cursor:pointer;" onclick="openAdminViewDiseaseModal(${d.id})">
              <h3 style="margin:0; font-size:18px; font-weight:800; color:var(--neutral-900);">${escapeHtml(d.name)}</h3>
              <div style="font-size:13.5px; font-style:italic; color:var(--neutral-500); margin-top:3px;">${escapeHtml(d.scientific_name || '')}</div>
            </div>
          </div>

          <p style="font-size:14.5px; color:var(--neutral-600); line-height:1.55; margin:9px 0; display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden;">
            ${escapeHtml(d.description || 'No description provided.')}
          </p>

          <div style="background:var(--neutral-50); border:1px solid var(--neutral-200); border-radius:8px; padding:11px; margin-top:auto; font-size:14px; line-height:1.5;">
            <div style="margin-bottom:4px;"><strong style="color:var(--brand-green);">Treatment:</strong> <span style="color:var(--neutral-700);">${escapeHtml(treatmentPreview.length > 90 ? treatmentPreview.slice(0, 90) + '...' : treatmentPreview)}</span></div>
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; margin-top:14px; padding-top:12px; border-top:1px solid var(--neutral-100);">
            <div style="display:flex; gap:6px;">
              <button class="panel-action-btn" onclick="openAdminViewDiseaseModal(${d.id})" style="font-size:13.5px; padding:6px 10px; background:var(--neutral-100); color:var(--neutral-700);">
                View Details
              </button>
              ${isActive ? '' : `<button class="panel-action-btn" onclick="toggleAdminDiseaseStatus(${d.id})" style="font-size:13.5px; padding:6px 10px;">Activate</button>`}
            </div>
            <div style="display:flex; gap:6px;">
              <button class="action-icon-btn edit" onclick="openAdminEditDiseaseModalById(${d.id})" title="Edit Disease">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function openAdminViewDiseaseModal(id) {
  const d = adminDiseasesList.find(item => item.id == id);
  if (!d) return;

  const titleEl = document.getElementById('adminViewDiseaseTitle');
  const sciEl = document.getElementById('adminViewDiseaseSciTitle');
  const contentEl = document.getElementById('adminViewDiseaseContent');

  if (titleEl) titleEl.textContent = d.name;
  if (sciEl) sciEl.textContent = d.scientific_name ? `Scientific: ${d.scientific_name}` : 'Rice Pathogen';

  const imgHtml = d.image_url
    ? `<img src="${d.image_url}" alt="${escapeHtml(d.name)}" style="width:100%; max-height:220px; object-fit:cover; border-radius:10px; margin-bottom:14px; border:1px solid var(--neutral-200);">`
    : '';

  let chemHtml = '';
  if (Array.isArray(d.chemical_treatments) && d.chemical_treatments.length > 0) {
    chemHtml = `
      <div style="margin-top:10px;">
        <h5 style="margin:0 0 6px 0; font-size:13px; color:var(--blue-700); font-weight:700;">Chemical Fungicides / Bactericides</h5>
        <ul style="margin:0; padding-left:18px; font-size:12.5px; color:var(--neutral-700); line-height:1.6;">
          ${d.chemical_treatments.map(c => `<li><strong>${escapeHtml(c.title || c.name || '')}</strong>: ${escapeHtml(c.rate || c.dosage || '')} <em>(${escapeHtml(c.timing || '')})</em></li>`).join('')}
        </ul>
      </div>
    `;
  }

  let orgHtml = '';
  if (Array.isArray(d.organic_treatments) && d.organic_treatments.length > 0) {
    orgHtml = `
      <div style="margin-top:10px;">
        <h5 style="margin:0 0 6px 0; font-size:13px; color:var(--green-700); font-weight:700;">Organic & Cultural Measures</h5>
        <ul style="margin:0; padding-left:18px; font-size:12.5px; color:var(--neutral-700); line-height:1.6;">
          ${d.organic_treatments.map(o => `<li><strong>${escapeHtml(o.title || o.name || '')}</strong>: ${escapeHtml(o.rate || o.dosage || '')} <em>(${escapeHtml(o.timing || '')})</em></li>`).join('')}
        </ul>
      </div>
    `;
  }

  if (contentEl) {
    contentEl.innerHTML = `
      ${imgHtml}
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <span style="font-size:12px; color:var(--neutral-500);"><strong>Code:</strong> <code>${escapeHtml(d.code || 'N/A')}</code></span>
      </div>

      <div style="display:flex; flex-direction:column; gap:12px;">
        <div>
          <h4 style="margin:0 0 4px 0; font-size:13.5px; color:var(--neutral-900); font-weight:700;">Description</h4>
          <p style="margin:0; font-size:12.5px; color:var(--neutral-700); line-height:1.5;">${escapeHtml(d.description || 'No description provided.')}</p>
        </div>

        ${d.symptoms ? `
          <div>
            <h4 style="margin:0 0 4px 0; font-size:13.5px; color:var(--neutral-900); font-weight:700;">Symptoms & Diagnostic Visual Keys</h4>
            <p style="margin:0; font-size:12.5px; color:var(--neutral-700); line-height:1.5;">${escapeHtml(d.symptoms)}</p>
          </div>
        ` : ''}

        ${d.causes ? `
          <div>
            <h4 style="margin:0 0 4px 0; font-size:13.5px; color:var(--neutral-900); font-weight:700;">Causes & Favorable Conditions</h4>
            <p style="margin:0; font-size:12.5px; color:var(--neutral-700); line-height:1.5;">${escapeHtml(d.causes)}</p>
          </div>
        ` : ''}

        ${d.prevention ? `
          <div>
            <h4 style="margin:0 0 4px 0; font-size:13.5px; color:var(--neutral-900); font-weight:700;">Prevention Strategies</h4>
            <p style="margin:0; font-size:12.5px; color:var(--neutral-700); line-height:1.5;">${escapeHtml(d.prevention)}</p>
          </div>
        ` : ''}

        <div>
          <h4 style="margin:0 0 4px 0; font-size:13.5px; color:var(--brand-green); font-weight:700;">Recommended Treatment Protocol</h4>
          <p style="margin:0; font-size:12.5px; color:var(--neutral-700); line-height:1.5;">${escapeHtml(d.recommended_treatment || d.treatment || 'No treatment guidelines registered.')}</p>
          ${chemHtml}
          ${orgHtml}
        </div>
      </div>
    `;
  }

  openModal('modalAdminViewDisease');
}

async function handleAdminAddDisease(e) {
  e.preventDefault();
  const name = document.getElementById('adminAddDiseaseName').value.trim();
  const sciName = document.getElementById('adminAddDiseaseSciName').value.trim();
  const desc = document.getElementById('adminAddDiseaseDesc').value.trim();
  const symptoms = document.getElementById('adminAddDiseaseSymptoms').value.trim();
  const causes = document.getElementById('adminAddDiseaseCauses').value.trim();
  const prevention = document.getElementById('adminAddDiseasePrevention').value.trim();
  const treatment = document.getElementById('adminAddDiseaseTreatment').value.trim();
  const imgInput = document.getElementById('adminAddDiseaseImage');

  const btn = document.getElementById('adminAddDiseaseBtn');
  const err = document.getElementById('adminAddDiseaseError');
  const ok = document.getElementById('adminAddDiseaseSuccess');

  if (err) err.classList.remove('show');
  if (ok) ok.classList.remove('show');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving Disease...'; }

  const formData = new FormData();
  formData.append('name', name);
  formData.append('scientific_name', sciName);
  formData.append('description', desc);
  formData.append('symptoms', symptoms);
  formData.append('causes', causes);
  formData.append('prevention', prevention);
  formData.append('recommended_treatment', treatment);
  formData.append('treatment', treatment);
  formData.append('status', 'active');
  if (imgInput && imgInput.files[0]) {
    formData.append('image', imgInput.files[0]);
  }

  await ensureCsrfCookie();
  fetch(apiUrl('/admin/diseases'), {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: formData,
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        ok.textContent = data.message || 'Disease record created successfully!';
        ok.classList.add('show');
        document.getElementById('adminAddDiseaseForm').reset();
        loadAdminDiseases();
        setTimeout(() => {
          closeModal('modalAdminAddDisease');
          ok.classList.remove('show');
        }, 800);
      } else {
        err.textContent = data.message || 'Failed to save disease.';
        err.classList.add('show');
      }
    })
    .catch(() => {
      err.textContent = 'Network error while saving disease.';
      err.classList.add('show');
    })
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Save Disease Info'; }
    });
}

function openAdminEditDiseaseModalById(id) {
  const d = adminDiseasesList.find(item => item.id == id);
  if (!d) return;

  document.getElementById('adminEditDiseaseId').value = d.id;
  document.getElementById('adminEditDiseaseName').value = d.name || '';
  document.getElementById('adminEditDiseaseSciName').value = d.scientific_name || '';
  document.getElementById('adminEditDiseaseDesc').value = d.description || '';
  document.getElementById('adminEditDiseaseSymptoms').value = d.symptoms || '';
  document.getElementById('adminEditDiseaseCauses').value = d.causes || '';
  document.getElementById('adminEditDiseasePrevention').value = d.prevention || '';
  document.getElementById('adminEditDiseaseTreatment').value = d.recommended_treatment || d.treatment || '';

  const err = document.getElementById('adminEditDiseaseError');
  const ok = document.getElementById('adminEditDiseaseSuccess');
  if (err) err.classList.remove('show');
  if (ok) ok.classList.remove('show');

  openModal('modalAdminEditDisease');
}

async function handleAdminEditDisease(e) {
  e.preventDefault();
  const id = document.getElementById('adminEditDiseaseId').value;
  const name = document.getElementById('adminEditDiseaseName').value.trim();
  const sciName = document.getElementById('adminEditDiseaseSciName').value.trim();
  const desc = document.getElementById('adminEditDiseaseDesc').value.trim();
  const symptoms = document.getElementById('adminEditDiseaseSymptoms').value.trim();
  const causes = document.getElementById('adminEditDiseaseCauses').value.trim();
  const prevention = document.getElementById('adminEditDiseasePrevention').value.trim();
  const treatment = document.getElementById('adminEditDiseaseTreatment').value.trim();
  const imgInput = document.getElementById('adminEditDiseaseImage');

  const btn = document.getElementById('adminEditDiseaseBtn');
  const err = document.getElementById('adminEditDiseaseError');
  const ok = document.getElementById('adminEditDiseaseSuccess');

  if (err) err.classList.remove('show');
  if (ok) ok.classList.remove('show');
  if (btn) { btn.disabled = true; btn.textContent = 'Updating Disease...'; }

  const formData = new FormData();
  formData.append('name', name);
  formData.append('scientific_name', sciName);
  formData.append('description', desc);
  formData.append('symptoms', symptoms);
  formData.append('causes', causes);
  formData.append('prevention', prevention);
  formData.append('recommended_treatment', treatment);
  formData.append('treatment', treatment);
  if (imgInput && imgInput.files[0]) {
    formData.append('image', imgInput.files[0]);
  }

  await ensureCsrfCookie();
  fetch(apiUrl(`/admin/diseases/${id}`), {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders(),
    body: formData,
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        ok.textContent = data.message || 'Disease record updated successfully!';
        ok.classList.add('show');
        loadAdminDiseases();
        setTimeout(() => {
          closeModal('modalAdminEditDisease');
          ok.classList.remove('show');
        }, 800);
      } else {
        err.textContent = data.message || 'Failed to update disease.';
        err.classList.add('show');
      }
    })
    .catch(() => {
      err.textContent = 'Network error while updating disease.';
      err.classList.add('show');
    })
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Update Disease'; }
    });
}

function handleAdminDeleteDisease(id, name) {
  pendingDeleteDiseaseId = id;
  const nameEl = document.getElementById('adminDeleteDiseaseName');
  if (nameEl) nameEl.textContent = name || 'this disease';
  const errBanner = document.getElementById('adminDeleteDiseaseError');
  if (errBanner) errBanner.classList.remove('show');
  openModal('modalAdminDeleteDisease');
}

async function confirmAdminDeleteDisease() {
  if (!pendingDeleteDiseaseId) return;
  const btn = document.getElementById('confirmDeleteDiseaseBtn');
  const errBanner = document.getElementById('adminDeleteDiseaseError');

  if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
  if (errBanner) errBanner.classList.remove('show');

  await ensureCsrfCookie();
  fetch(apiUrl(`/admin/diseases/${pendingDeleteDiseaseId}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        closeModal('modalAdminDeleteDisease');
        pendingDeleteDiseaseId = null;
        loadAdminDiseases();
      } else {
        if (errBanner) {
          errBanner.textContent = data.message || 'Failed to delete disease.';
          errBanner.classList.add('show');
        }
      }
    })
    .catch(() => {
      if (errBanner) {
        errBanner.textContent = 'Network error. Please try again.';
        errBanner.classList.add('show');
      }
    })
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Yes, Delete Disease'; }
    });
}

async function toggleAdminDiseaseStatus(id) {
  await ensureCsrfCookie();
  fetch(apiUrl(`/admin/diseases/${id}/toggle-status`), {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        loadAdminDiseases();
      }
    })
    .catch(() => { });
}

/* ═══════════ ADMIN DETECTION RECORDS / LOGS ═══════════ */
let adminScansLogsList = [];
let adminActiveScanChip = 'all';
let adminScansPage = 1;
const ADMIN_SCANS_PER_PAGE = 10;
let pendingDeleteScanId = null;

async function loadAdminScansLogs() {
  const tbody = document.getElementById('adminScansLogsTableBody');
  setDataSkeleton(tbody, tableSkeletonMarkup(7, 5, 'Loading all detection records...'));
  renderAdminScansPagination(0);

  try {
    await ensureCsrfCookie();
  } catch (_) {
    clearDataSkeleton(tbody);
    if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="empty-table-msg">Unable to connect to server.</td></tr>';
    return;
  }
  fetch(apiUrl('/admin/scans'), {
    credentials: 'include',
    headers: authHeaders(),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success && data.data) {
        adminScansLogsList = data.data.scans || [];
        filterAdminScansLogs(adminScansPage);
      } else {
        clearDataSkeleton(tbody);
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="empty-table-msg">Failed to load detection logs.</td></tr>';
      }
    })
    .catch(() => {
      clearDataSkeleton(tbody);
      if (tbody) tbody.innerHTML = '<tr><td colspan="7" class="empty-table-msg">Network error while fetching logs.</td></tr>';
    });
}

function filterAdminScansByChip(chipKey, chipEl) {
  adminActiveScanChip = chipKey;
  document.querySelectorAll('#admin-scans-logs .staff-chip').forEach(c => {
    c.classList.toggle('active', c === chipEl);
    c.setAttribute('aria-pressed', String(c === chipEl));
  });
  filterAdminScansLogs();
}

function adminScanMatchesChip(scan, chipKey) {
  if (chipKey === 'all') return true;
  if (chipKey === 'healthy') return scan.severity === 'healthy';
  const lane = BOARD_LANES.find(([key]) => key === chipKey);
  return Boolean(lane && lane[2].test(scan.disease_name || ''));
}

function filterAdminScansLogs(page = 1) {
  const query = (document.getElementById('adminScansSearch')?.value || '').toLowerCase().trim();
  document.querySelectorAll('#admin-scans-logs .staff-chip[data-chip]').forEach(chip => {
    chip.querySelector('strong').textContent = adminScansLogsList.filter(s => adminScanMatchesChip(s, chip.dataset.chip)).length;
  });
  let list = adminScansLogsList.filter(s => adminScanMatchesChip(s, adminActiveScanChip));

  if (query) {
    list = list.filter(s =>
      (s.farmer_name || '').toLowerCase().includes(query) ||
      (s.farmer_email || '').toLowerCase().includes(query) ||
      (s.disease_name || '').toLowerCase().includes(query) ||
      (s.scientific_name || '').toLowerCase().includes(query) ||
      (s.location || '').toLowerCase().includes(query)
    );
  }

  const totalPages = Math.max(1, Math.ceil(list.length / ADMIN_SCANS_PER_PAGE));
  adminScansPage = Math.min(Math.max(1, page), totalPages);
  const start = (adminScansPage - 1) * ADMIN_SCANS_PER_PAGE;
  renderAdminScansLogsTable(list.slice(start, start + ADMIN_SCANS_PER_PAGE));
  renderAdminScansPagination(list.length);
}

function changeAdminScansPage(page) {
  filterAdminScansLogs(page);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelector('#admin-scans-logs .admin-table-card')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  document.querySelector('#adminScansPaginationControls [aria-current="page"]')?.focus({ preventScroll: true });
}

function renderAdminScansPagination(total) {
  const bar = document.getElementById('adminScansPagination');
  const info = document.getElementById('adminScansPaginationInfo');
  const controls = document.getElementById('adminScansPaginationControls');
  if (!bar || !info || !controls) return;

  bar.hidden = !total;
  if (!total) {
    info.textContent = '';
    controls.innerHTML = '';
    return;
  }

  const totalPages = Math.ceil(total / ADMIN_SCANS_PER_PAGE);
  const first = (adminScansPage - 1) * ADMIN_SCANS_PER_PAGE + 1;
  info.textContent = `Showing ${first}–${Math.min(first + ADMIN_SCANS_PER_PAGE - 1, total)} of ${total} records`;
  controls.hidden = totalPages === 1;

  // First page, last page, and the pages around the current one.
  const near = Math.min(Math.max(adminScansPage, 2), totalPages - 1);
  const pages = [...new Set([1, near - 1, near, near + 1, totalPages])].filter(page => page >= 1 && page <= totalPages).sort((a, b) => a - b);
  const button = (page, label, text) => `<button type="button" class="page-btn${label ? '' : page === adminScansPage ? ' active' : ''}" onclick="changeAdminScansPage(${page})"
      aria-label="${label || 'Go to page ' + page}" ${!label && page === adminScansPage ? 'aria-current="page"' : ''} ${page < 1 || page > totalPages ? 'disabled' : ''}>${text}</button>`;
  controls.innerHTML = button(adminScansPage - 1, 'Previous page', '‹')
    + pages.map((page, i) => (i && page - pages[i - 1] > 1 ? '<span class="page-ellipsis" aria-hidden="true">…</span>' : '') + button(page, '', page)).join('')
    + button(adminScansPage + 1, 'Next page', '›');
}

function recordSeverity(scan) {
  const level = String(scan.severity || '').toLowerCase();
  if (level === 'healthy' || /healthy/i.test(scan.disease_name || '')) return { key: 'healthy', label: 'Healthy Leaf' };
  if (['mild', 'moderate', 'severe'].includes(level)) return { key: level, label: level.charAt(0).toUpperCase() + level.slice(1) };
  return { key: 'unassessed', label: 'Not assessed' };
}

function recordSeverityBadge(scan) {
  const { key, label } = recordSeverity(scan);
  return `<span class="sev-badge ${key}">${label}</span>`;
}

function renderAdminScansLogsTable(scans) {
  const tbody = document.getElementById('adminScansLogsTableBody');
  if (!tbody) return;
  clearDataSkeleton(tbody);

  if (!scans || scans.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-table-msg">No records match your search or filter.</td></tr>';
    return;
  }

  tbody.innerHTML = scans.map(s => {
    const sevBadge = recordSeverityBadge(s);

    const resolvedScanThumb = resolveClientImageUrl(s.image_url);
    const thumbHtml = resolvedScanThumb
      ? `<img src="${resolvedScanThumb}" alt="Uploaded scan photo" onerror="markScanPhotoUnavailable(this);" style="width:42px; height:42px; border-radius:8px; object-fit:cover; border:1px solid var(--neutral-200); cursor:pointer;" onclick="openAdminScanPreview(${s.id})">`
      : `<div aria-label="Uploaded photo unavailable" title="Uploaded photo unavailable" style="width:42px; height:42px; border-radius:8px; background:var(--neutral-100); display:flex; align-items:center; justify-content:center; color:var(--neutral-400);">📷</div>`;

    return `
      <tr>
        <td style="width: 65px;">${thumbHtml}</td>
        <td>
          <div style="font-weight:700; color:var(--neutral-900); font-size:13.5px;">${escapeHtml(s.farmer_name)}</div>
          <div style="font-size:11.5px; color:var(--neutral-500); margin-top:1px;">${escapeHtml(s.location)}</div>
        </td>
        <td>
          <div style="font-weight:700; color:var(--brand-green); font-size:13.5px;">${escapeHtml(s.disease_name)}</div>
          <div style="font-size:11px; font-style:italic; color:var(--neutral-500);">${escapeHtml(s.scientific_name)}</div>
        </td>
        <td><strong>${formatConfidencePercent(s.confidence)}</strong></td>
        <td>${sevBadge}</td>
        <td>
          <div style="font-size:12px; font-weight:600; color:var(--neutral-700);">${escapeHtml(s.created_at)}</div>
          <div style="font-size:11px; color:var(--neutral-400);">${escapeHtml(s.time_ago || '')}</div>
        </td>
        <td style="text-align: right;">
          <div class="action-btns-group" style="justify-content: flex-end;">
            <button type="button" class="action-icon-btn records-view" onclick="openAdminScanPreview(${s.id})" aria-label="View record ${s.id}">
              View
            </button>
            <button type="button" class="action-icon-btn delete" onclick="handleAdminDeleteScan(${s.id})" title="Delete record" aria-label="Delete record ${s.id}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function openAdminScanPreview(scanId) {
  const scan = adminScansLogsList.find(s => s.id === scanId) || boardScans.find(s => s.id === scanId);
  if (!scan) return;

  const content = document.getElementById('adminScanPreviewContent');
  if (content) {
    const sevDisplay = recordSeverity(scan).label;

    const resolvedScanPreview = resolveClientImageUrl(scan.image_url);

    content.innerHTML = `
      <div style="text-align:center; margin-bottom:14px;">
        ${resolvedScanPreview ? `<img src="${resolvedScanPreview}" alt="Uploaded scan photo" onerror="markScanPhotoUnavailable(this);" style="max-width:100%; max-height:260px; border-radius:10px; object-fit:contain; border:1px solid var(--neutral-200);">` : '<p>Uploaded scan photo unavailable.</p>'}
      </div>
      <div style="background:var(--neutral-50); border-radius:8px; padding:12px; font-size:13px; line-height:1.6;">
        <div><strong>User:</strong> ${escapeHtml(scan.farmer_name)} (${escapeHtml(scan.farmer_email || 'No email')})</div>
        <div><strong>Location:</strong> ${escapeHtml(scan.location)}</div>
        <div><strong>Predicted Result:</strong> <span style="color:var(--brand-green); font-weight:700;">${escapeHtml(scan.disease_name)}</span></div>
        <div><strong>Confidence / Accuracy:</strong> ${formatConfidencePercent(scan.confidence)}</div>
        <div><strong>Severity Level:</strong> <span style="font-weight:700;">${sevDisplay}</span></div>
        <div><strong>Scan Date:</strong> ${escapeHtml(scan.created_at)}</div>
        ${scan.notes ? `<div style="margin-top:8px; padding-top:8px; border-top:1px solid var(--neutral-200);"><strong>Staff Advisory:</strong> ${escapeHtml(scan.notes)}</div>` : ''}
      </div>
    `;
  }
  openModal('modalAdminScanPreview');
}

function handleAdminDeleteScan(scanId) {
  pendingDeleteScanId = scanId;
  const idEl = document.getElementById('adminDeleteScanId');
  if (idEl) idEl.textContent = `#${scanId}`;
  const errBanner = document.getElementById('adminDeleteScanError');
  if (errBanner) errBanner.classList.remove('show');
  openModal('modalAdminDeleteScan');
}

async function confirmAdminDeleteScan() {
  if (!pendingDeleteScanId) return;
  const btn = document.getElementById('confirmDeleteScanBtn');
  const errBanner = document.getElementById('adminDeleteScanError');

  if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }
  if (errBanner) errBanner.classList.remove('show');

  await ensureCsrfCookie();
  fetch(apiUrl(`/admin/scans/${pendingDeleteScanId}`), {
    method: 'DELETE',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        closeModal('modalAdminDeleteScan');
        pendingDeleteScanId = null;
        loadAdminScansLogs();
      } else {
        if (errBanner) {
          errBanner.textContent = data.message || 'Failed to delete record.';
          errBanner.classList.add('show');
        }
      }
    })
    .catch(() => {
      if (errBanner) {
        errBanner.textContent = 'Network error. Please try again.';
        errBanner.classList.add('show');
      }
    })
    .finally(() => {
      if (btn) { btn.disabled = false; btn.textContent = 'Yes, Delete Record'; }
    });
}

function exportAdminScansCsv() {
  const token = window.localStorage ? window.localStorage.getItem('oryzatix_token') : null;
  const url = apiUrl('/admin/reports/export') + (token ? `?api_token=${encodeURIComponent(token)}` : '');
  window.open(url, '_blank');
}

/* ═══════════ ADMIN REPORTS & ANALYTICS ═══════════ */
let activeAdminReportPeriod = 'daily';

async function loadAdminReports(period = 'daily') {
  activeAdminReportPeriod = period;
  const meterContainer = document.getElementById('adminReportsDiseaseList');
  const chartContainer = document.getElementById('adminReportTrendChart');

  setDataSkeleton(meterContainer, meterSkeletonMarkup(5, 'Loading disease metrics...'));
  setDataSkeleton(chartContainer, chartSkeletonMarkup('Loading trends...'));

  try {
    await ensureCsrfCookie();
  } catch (_) {
    clearDataSkeleton(meterContainer);
    clearDataSkeleton(chartContainer);
    if (meterContainer) meterContainer.innerHTML = '<div class="empty-table-msg">Unable to load disease metrics.</div>';
    if (chartContainer) chartContainer.innerHTML = '<div class="empty-table-msg">Unable to load trends.</div>';
    return;
  }
  fetch(apiUrl(`/admin/reports?period=${period}`), {
    credentials: 'include',
    headers: authHeaders(),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success && data.data) {
        const d = data.data;
        renderAdminReportsBreakdown(d.disease_breakdown || []);
        renderAdminReportTimelineChart(d.timeline || []);
      } else {
        clearDataSkeleton(meterContainer);
        clearDataSkeleton(chartContainer);
        if (meterContainer) meterContainer.innerHTML = '<div class="empty-table-msg">Disease metrics are unavailable.</div>';
        if (chartContainer) chartContainer.innerHTML = '<div class="empty-table-msg">Trends are unavailable.</div>';
      }
    })
    .catch(() => {
      clearDataSkeleton(meterContainer);
      clearDataSkeleton(chartContainer);
      if (meterContainer) meterContainer.innerHTML = '<div class="empty-table-msg">Unable to load disease metrics.</div>';
      if (chartContainer) chartContainer.innerHTML = '<div class="empty-table-msg">Unable to load trends.</div>';
    });
}

function switchAdminReportPeriod(period) {
  const periods = ['daily', 'weekly', 'monthly'];
  periods.forEach(p => {
    const btn = document.getElementById(`adminReport${p.charAt(0).toUpperCase() + p.slice(1)}Btn`);
    if (!btn) return;
    btn.classList.toggle('active', p === period);
    btn.setAttribute('aria-pressed', String(p === period));
  });
  loadAdminReports(period);
}

function renderAdminReportsBreakdown(breakdown) {
  const container = document.getElementById('adminReportsDiseaseList');
  if (!container) return;
  clearDataSkeleton(container);

  if (!breakdown || breakdown.length === 0) {
    container.innerHTML = '<div class="empty-table-msg">No detection data in this period.</div>';
    return;
  }

  container.innerHTML = breakdown.map(item => {
    const isHealthy = item.name.toLowerCase().includes('healthy');
    const color = isHealthy ? 'var(--brand-green)' : 'var(--amber-600)';
    return `
      <div class="disease-meter-item" style="margin-bottom: 14px;">
        <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:700; margin-bottom:4px;">
          <span>${escapeHtml(item.name)}</span>
          <span>${item.count} scans (${item.percent}%)</span>
        </div>
        <div style="height:8px; background:var(--neutral-100); border-radius:4px; overflow:hidden;">
          <div style="height:100%; width:${Math.min(100, item.percent)}%; background:${color}; border-radius:4px; transition:width 0.5s ease;"></div>
        </div>
      </div>
    `;
  }).join('');
}

function renderAdminReportTimelineChart(timeline) {
  const container = document.getElementById('adminReportTrendChart');
  if (!container) return;
  clearDataSkeleton(container);

  if (!timeline || timeline.length === 0) {
    container.innerHTML = '<div class="empty-table-msg">No timeline trend data logged yet.</div>';
    return;
  }

  const values = timeline.map(t => Math.max(0, Number(t.total) || 0));
  const maxVal = Math.max(...values, 1);
  const totalScans = values.reduce((sum, v) => sum + v, 0);
  const peakIndex = values.indexOf(Math.max(...values));
  const peakItem = timeline[peakIndex];
  const peakVal = values[peakIndex] || 0;
  const tickTop = Math.max(3, Math.ceil(maxVal / 3) * 3);
  const ticks = [tickTop, Math.round((tickTop * 2) / 3), Math.round(tickTop / 3), 0];

  container.innerHTML = `
    <div class="ory-report-chart">
      <div class="ory-report-chart-head">
        ${peakVal > 0 && peakItem
          ? `<span class="ory-report-peak-pill">Peak: ${escapeHtml(peakItem.label || '')} (${peakVal} ${peakVal === 1 ? 'scan' : 'scans'})</span>`
          : `<span class="ory-report-peak-pill">No activity yet</span>`}
        <span class="ory-report-chart-sub">${totalScans} total ${totalScans === 1 ? 'scan' : 'scans'} in period</span>
      </div>
      <div class="ory-report-chart-body">
        <div class="ory-report-yaxis" aria-hidden="true">
          ${ticks.map(v => `<span>${v}</span>`).join('')}
        </div>
        <div class="ory-report-plot">
          <div class="ory-report-gridlines" aria-hidden="true">
            <span></span><span></span><span></span><span></span>
          </div>
          <div class="ory-report-bars">
            ${timeline.map((t, index) => {
              const count = values[index];
              const heightPct = count > 0 ? Math.max(6, Math.round((count / tickTop) * 100)) : 2;
              const isPeak = peakVal > 0 && count === peakVal;
              const colClass = `ory-report-col${isPeak ? ' is-peak' : ''}${count === 0 ? ' is-zero' : ''}`;
              return `
                <div class="${colClass}" title="${escapeHtml(t.label || '')}: ${count} ${count === 1 ? 'scan' : 'scans'}">
                  <div class="ory-report-bar-area">
                    <div class="ory-report-bar" style="height:${heightPct}%;">
                      <span class="ory-report-val">${count}</span>
                    </div>
                  </div>
                  <div class="ory-report-lbl">${escapeHtml(t.label || '')}</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

/* ═══════════ STAFF EXTENSION WORKER DASHBOARD ═══════════ */
let staffScansList = [];
let staffBarangayList = [];
let staffActiveDiseaseFilter = 'all';
let staffScansPage = 1;
const STAFF_SCANS_PER_PAGE = 10;

async function loadStaffDashboard() {
  updateBoardDates();
  const tableBody = document.getElementById('staffScansTableBody');
  const cardsContainer = document.getElementById('staffBarangayCardsContainer');
  if (needsDashboardPlaceholder('staff')) {
    ['staffStatTotalScans', 'staffStatActiveOutbreaks', 'staffStatTotalFarmers', 'staffStatHealthyRatio'].forEach(id => setTextSkeleton(document.getElementById(id), '48px', 'Loading field totals...'));
    setDataSkeleton(document.getElementById('staffBoardLanes'), activitySkeletonMarkup(6, 'Loading field scans...'));
    setDataSkeleton(document.getElementById('staffBoardSpot'), activitySkeletonMarkup(1, 'Loading latest scan...'));
    setDataSkeleton(tableBody, tableSkeletonMarkup(7, 5, 'Loading field surveillance records...', false));
    setDataSkeleton(cardsContainer, barangaySkeletonMarkup(3, 'Loading barangay surveillance data...'));
  }

  fetch(apiUrl('/staff/overview'), {
    credentials: 'include',
    headers: authHeaders(),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success && data.data) {
        const d = data.data;
        const stats = d.stats || {};

        // Populate Stat Cards
        const elScans = document.getElementById('staffStatTotalScans');
        setLoadedText(elScans, stats.total_field_scans || 0);

        const elOutbreaks = document.getElementById('staffStatActiveOutbreaks');
        setLoadedText(elOutbreaks, stats.severity_reviews_needed || 0);

        const elFarmers = document.getElementById('staffStatTotalFarmers');
        setLoadedText(elFarmers, stats.total_farmers || 0);

        const elHealthy = document.getElementById('staffStatHealthyRatio');
        setLoadedText(elHealthy, (stats.healthy_ratio !== undefined ? stats.healthy_ratio : 100) + '%');

        staffScansList = d.recent_scans || [];
        staffBarangayList = d.location_surveillance || [];

        const badgeScans = document.getElementById('staffScansCountBadge');
        if (badgeScans) badgeScans.textContent = staffScansList.length;

        const badgeLoc = document.getElementById('staffLocationCountBadge');
        if (badgeLoc) badgeLoc.textContent = staffBarangayList.length;

        renderStaffBoard(d);
        filterStaffScans(staffScansPage);
        renderBarangayCards(staffBarangayList);
      } else {
        ['staffStatTotalScans', 'staffStatActiveOutbreaks', 'staffStatTotalFarmers', 'staffStatHealthyRatio'].forEach(id => setLoadedText(document.getElementById(id), '—'));
        renderBoardMessage('staff', 'Field scans are unavailable right now.');
        clearDataSkeleton(tableBody);
        clearDataSkeleton(cardsContainer);
        if (tableBody) tableBody.innerHTML = '<tr><td colspan="7" class="empty-table-msg">Unable to load staff data. Extension access required.</td></tr>';
        renderStaffScansPagination(0);
        if (cardsContainer) cardsContainer.innerHTML = '<div class="empty-table-msg">Unable to load barangay surveillance data.</div>';
      }
    })
    .catch(() => {
      ['staffStatTotalScans', 'staffStatActiveOutbreaks', 'staffStatTotalFarmers', 'staffStatHealthyRatio'].forEach(id => setLoadedText(document.getElementById(id), '—'));
      renderBoardMessage('staff', 'Field scans are unavailable right now. Check your connection and try again.');
      clearDataSkeleton(tableBody);
      clearDataSkeleton(cardsContainer);
      if (tableBody) tableBody.innerHTML = '<tr><td colspan="7" class="empty-table-msg">Network error while fetching extension data.</td></tr>';
      renderStaffScansPagination(0);
      if (cardsContainer) cardsContainer.innerHTML = '<div class="empty-table-msg">Network error while loading barangay surveillance data.</div>';
    });
}

function switchStaffTab(tab) {
  const tabs = ['scans', 'outbreak', 'protocols'];
  tabs.forEach(t => {
    const btn = document.getElementById(`staffTab${t.charAt(0).toUpperCase() + t.slice(1)}Btn`);
    const view = document.getElementById(`staff${t.charAt(0).toUpperCase() + t.slice(1)}View`);
    if (btn) btn.classList.toggle('active', t === tab);
    if (view) view.style.display = (t === tab) ? 'block' : 'none';
  });
}

function renderStaffScansTable(scans) {
  const tbody = document.getElementById('staffScansTableBody');
  if (!tbody) return;
  clearDataSkeleton(tbody);

  if (!scans || scans.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-table-msg">No farmer scans match the current filter.</td></tr>';
    return;
  }

  // Same row as the admin Detection Records, with the staff advice action.
  tbody.innerHTML = scans.map(s => {
    const hasNote = Boolean(s.notes && s.notes.trim());
    const photo = resolveClientImageUrl(s.image_url);
    const thumb = photo
      ? `<img src="${escapeHtml(photo)}" alt="Uploaded scan photo" onerror="markScanPhotoUnavailable(this);" style="width:42px; height:42px; border-radius:8px; object-fit:cover; border:1px solid var(--neutral-200);">`
      : `<div aria-label="Uploaded photo unavailable" title="Uploaded photo unavailable" style="width:42px; height:42px; border-radius:8px; background:var(--neutral-100); display:flex; align-items:center; justify-content:center; color:var(--neutral-400);">📷</div>`;
    return `
      <tr>
        <td style="width: 65px;">${thumb}</td>
        <td>
          <div style="font-weight:700; color:var(--neutral-900); font-size:13.5px;">${escapeHtml(s.farmer_name)}</div>
          <div style="font-size:11.5px; color:var(--neutral-500); margin-top:1px;">${escapeHtml(s.location)}</div>
        </td>
        <td>
          <div style="font-weight:700; color:var(--brand-green); font-size:13.5px;">${escapeHtml(s.disease_name)}</div>
          <div style="font-size:11px; font-style:italic; color:var(--neutral-500);">${escapeHtml(s.scientific_name)}</div>
          ${hasNote ? '<div class="staff-note-flag">Staff advice added</div>' : ''}
        </td>
        <td><strong>${formatConfidencePercent(s.confidence)}</strong></td>
        <td>${recordSeverityBadge(s)}</td>
        <td>
          <div style="font-size:12px; font-weight:600; color:var(--neutral-700);">${escapeHtml(s.created_at)}</div>
          <div style="font-size:11px; color:var(--neutral-400);">${escapeHtml(s.time_ago || '')}</div>
        </td>
        <td style="text-align: right;">
          <div class="action-btns-group" style="justify-content: flex-end;">
            <button type="button" class="action-icon-btn records-view" onclick="openStaffAdvisoryModal(${s.id})" aria-label="${hasNote ? 'Edit' : 'Add'} advice for scan ${s.id}">${hasNote ? 'Edit advice' : 'Add advice'}</button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

function changeStaffScansPage(page) {
  filterStaffScans(page);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelector('#staffScansView .staff-table-card')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  document.querySelector('#staffScansPaginationControls [aria-current="page"]')?.focus({ preventScroll: true });
}

function renderStaffScansPagination(total) {
  const bar = document.getElementById('staffScansPagination');
  const info = document.getElementById('staffScansPaginationInfo');
  const controls = document.getElementById('staffScansPaginationControls');
  if (!bar || !info || !controls) return;

  bar.hidden = !total;
  if (!total) {
    info.textContent = '';
    controls.innerHTML = '';
    return;
  }

  // The server sends at most 50 scans, so every page number fits.
  const totalPages = Math.ceil(total / STAFF_SCANS_PER_PAGE);
  const first = (staffScansPage - 1) * STAFF_SCANS_PER_PAGE + 1;
  const last = Math.min(staffScansPage * STAFF_SCANS_PER_PAGE, total);
  info.textContent = `Showing ${first}–${last} of ${total} scans`;
  controls.hidden = totalPages === 1;

  const pages = Array.from({ length: totalPages }, (_, i) => i + 1).map(page => `
    <button type="button" class="page-btn${page === staffScansPage ? ' active' : ''}" onclick="changeStaffScansPage(${page})"
      aria-label="Go to page ${page}" ${page === staffScansPage ? 'aria-current="page"' : ''}>${page}</button>`).join('');
  controls.innerHTML = `
    <button type="button" class="page-btn" onclick="changeStaffScansPage(${staffScansPage - 1})"
      aria-label="Previous page" ${staffScansPage === 1 ? 'disabled' : ''}>‹</button>
    ${pages}
    <button type="button" class="page-btn" onclick="changeStaffScansPage(${staffScansPage + 1})"
      aria-label="Next page" ${staffScansPage === totalPages ? 'disabled' : ''}>›</button>`;
}

function staffScanMatchesChip(scan, key) {
  if (key === 'all') return true;
  if (key === 'urgent') return scan.severity === 'unassessed' && !(scan.disease_name || '').toLowerCase().includes('healthy');
  if (key === 'healthy') return scan.severity === 'healthy';
  const lane = BOARD_LANES.find(([laneKey]) => laneKey === key);
  return !lane || lane[2].test(scan.disease_name || '');
}

function filterStaffScans(page = 1) {
  const q = ((document.getElementById('staffScansSearch') || {}).value || '').toLowerCase().trim();
  document.querySelectorAll('#staffScansView .staff-chip[data-chip]').forEach(chip => {
    const count = chip.querySelector('strong');
    if (count) count.textContent = staffScansList.filter(s => staffScanMatchesChip(s, chip.dataset.chip)).length;
  });

  const filtered = staffScansList.filter(s => {
    const matchQuery = !q ||
      (s.farmer_name && s.farmer_name.toLowerCase().includes(q)) ||
      (s.location && s.location.toLowerCase().includes(q)) ||
      (s.disease_name && s.disease_name.toLowerCase().includes(q));
    return matchQuery && staffScanMatchesChip(s, staffActiveDiseaseFilter);
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / STAFF_SCANS_PER_PAGE));
  staffScansPage = Math.min(Math.max(1, page), totalPages);
  const start = (staffScansPage - 1) * STAFF_SCANS_PER_PAGE;
  renderStaffScansTable(filtered.slice(start, start + STAFF_SCANS_PER_PAGE));
  renderStaffScansPagination(filtered.length);
}

function filterStaffScansByDisease(diseaseKey, chipEl) {
  staffActiveDiseaseFilter = diseaseKey;
  document.querySelectorAll('#staffScansView .staff-chip').forEach(c => {
    c.classList.toggle('active', c === chipEl);
    c.setAttribute('aria-pressed', String(c === chipEl));
  });
  filterStaffScans();
}

function renderBarangayCards(barangays) {
  const container = document.getElementById('staffBarangayCardsContainer');
  if (!container) return;
  clearDataSkeleton(container);

  if (!barangays || barangays.length === 0) {
    container.innerHTML = '<div class="empty-table-msg">No location surveillance data currently logged.</div>';
    return;
  }

  container.innerHTML = barangays.map(b => {
    const statusMap = {
      outbreak: { label: 'OUTBREAK ALERT', class: 'outbreak' },
      watch: { label: 'UNDER SURVEILLANCE', class: 'watch' },
      review_required: { label: 'SEVERITY NEEDS REVIEW', class: 'watch' },
      normal: { label: 'NORMAL / STABLE', class: 'normal' },
    };
    const st = statusMap[b.status] || statusMap.normal;

    return `
      <div class="barangay-card ${st.class}">
        <div class="b-card-header">
          <div>
            <h4 class="b-name">📍 ${escapeHtml(b.location)}</h4>
            <div class="b-scans-count">${b.total_scans} Total Farm Reports</div>
          </div>
          <span class="b-status-badge ${st.class}">${st.label}</span>
        </div>

        <div class="b-stats-breakdown">
          <div class="b-stat-pill"><strong>${b.blb}</strong> BLB</div>
          <div class="b-stat-pill"><strong>${b.blast}</strong> Blast</div>
          <div class="b-stat-pill"><strong>${b.brown_spot}</strong> Brown Spot</div>
          <div class="b-stat-pill"><strong>${b.tungro}</strong> Tungro</div>
          <div class="b-stat-pill green"><strong>${b.healthy}</strong> Healthy</div>
        </div>

        <div class="b-severity-bar">
          <div style="font-size:11.5px; font-weight:700; color:var(--neutral-600); margin-bottom:4px; display:flex; justify-content:space-between;">
            <span>Severe: ${b.severe}</span>
            <span>Moderate: ${b.moderate}</span>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function openStaffAdvisoryModal(scanId) {
  const scan = staffScansList.find(s => s.id === scanId);
  if (!scan) return;

  const idInput = document.getElementById('staffAdvisoryScanId');
  if (idInput) idInput.value = scan.id;

  const preview = document.getElementById('staffAdvisoryPreview');
  if (preview) {
    const sevDisplay = recordSeverity(scan).label;

    const resolvedStaffPreview = resolveClientImageUrl(scan.image_url);

    preview.innerHTML = `
      <div style="display:flex; align-items:center; gap:12px;">
        ${resolvedStaffPreview ? `<img src="${resolvedStaffPreview}" alt="Uploaded scan photo" onerror="markScanPhotoUnavailable(this);" style="width:50px; height:50px; border-radius:6px; object-fit:cover;">` : '<span>Uploaded scan photo unavailable.</span>'}
        <div>
          <div style="font-weight:700; font-size:14px; color:var(--neutral-900);">${escapeHtml(scan.farmer_name)} · <span style="font-weight:500; font-size:12px; color:var(--neutral-500);">${escapeHtml(scan.location)}</span></div>
          <div style="font-size:13px; font-weight:700; color:var(--brand-green); margin-top:2px;">${escapeHtml(scan.disease_name)} (${sevDisplay})</div>
        </div>
      </div>
    `;
  }

  const txt = document.getElementById('staffAdvisoryText');
  if (txt) {
    txt.value = scan.notes ? scan.notes.replace(/^\[DA Extension Note by [^\]]+\]:\s*/, '') : '';
  }

  const err = document.getElementById('staffAdvisoryError');
  const ok = document.getElementById('staffAdvisorySuccess');
  if (err) err.classList.remove('show');
  if (ok) ok.classList.remove('show');

  openModal('modalStaffAdvisory');
}

async function handleStaffAdvisorySubmit(e) {
  if (e) e.preventDefault();

  const idInput = document.getElementById('staffAdvisoryScanId');
  const scanId = idInput ? idInput.value : null;
  const txtInput = document.getElementById('staffAdvisoryText');
  const advisory = txtInput ? txtInput.value.trim() : '';

  const errBanner = document.getElementById('staffAdvisoryError');
  const okBanner = document.getElementById('staffAdvisorySuccess');
  const submitBtn = document.getElementById('staffAdvisorySubmitBtn');

  if (!scanId || !advisory) return;

  if (errBanner) errBanner.classList.remove('show');
  if (okBanner) okBanner.classList.remove('show');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Saving Advisory...'; }

  await ensureCsrfCookie();
  fetch(apiUrl(`/staff/scan/${scanId}/advisory`), {
    method: 'POST',
    credentials: 'include',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ advisory: advisory }),
  })
    .then(r => r.json())
    .then(data => {
      if (data && data.success) {
        if (okBanner) {
          okBanner.textContent = data.message || 'Advisory note successfully saved!';
          okBanner.classList.add('show');
        }
        loadStaffDashboard();
        setTimeout(() => {
          closeModal('modalStaffAdvisory');
          if (okBanner) okBanner.classList.remove('show');
        }, 800);
      } else {
        if (errBanner) {
          errBanner.textContent = data.message || 'Failed to save advisory.';
          errBanner.classList.add('show');
        }
      }
    })
    .catch(() => {
      if (errBanner) {
        errBanner.textContent = 'Network error. Please try again.';
        errBanner.classList.add('show');
      }
    })
    .finally(() => {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Submit Official Advisory'; }
    });
}

/* ═══════════ LIVE REAL-TIME CLOCK WIDGET ═══════════ */
function initLiveClock() {
  const dateEl = document.getElementById('topbarLiveDate');
  const timeEl = document.getElementById('topbarLiveTime');
  if (!dateEl && !timeEl) return;

  function updateClock() {
    const now = new Date();

    // Format Date: e.g. "Thu, Oct 1, 2026"
    const dateOptions = { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' };
    const dateStr = now.toLocaleDateString('en-US', dateOptions);

    // Format Time: e.g. "08:38:52 AM"
    const timeOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true };
    const timeStr = now.toLocaleTimeString('en-US', timeOptions);

    if (dateEl) dateEl.textContent = dateStr;
    if (timeEl) timeEl.textContent = timeStr;
  }

  updateClock();
  setInterval(updateClock, 1000);
}

/* ═══════════ 11F: ADMIN LOGIN SECURITY & LOCKOUT SETTINGS ═══════════ */
let adminCurrentSecurity = { max_login_attempts: 3, lockout_duration_seconds: 30 };

async function loadAdminSecuritySettings() {
  const successBanner = document.getElementById('adminSecuritySuccessBanner');
  const errBanner = document.getElementById('adminSecurityErrorBanner');
  if (successBanner) { successBanner.classList.remove('show'); successBanner.textContent = ''; }
  if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }

  try {
    const res = await fetch(apiUrl('/admin/security-settings'), {
      headers: authHeaders(),
    });
    const data = await res.json();
    if (res.ok && data && data.success && data.settings) {
      adminCurrentSecurity = data.settings;
      renderAdminSecurityUI(adminCurrentSecurity);
    }
  } catch (e) {
    console.error('Failed to load admin security settings:', e);
  }
}

function renderAdminSecurityUI(settings) {
  const maxAtt = settings.max_login_attempts || 3;
  const lockSec = settings.lockout_duration_seconds || 30;

  const dispMax = document.getElementById('dispActiveMaxAttempts');
  const dispLock = document.getElementById('dispActiveLockoutSeconds');
  const inputMax = document.getElementById('adminMaxAttemptsInput');
  const inputLock = document.getElementById('adminLockoutDurationInput');

  if (dispMax) dispMax.textContent = maxAtt + ' Attempts';
  if (dispLock) {
    let durStr = lockSec + ' Seconds';
    if (lockSec >= 60) {
      const mins = Math.round((lockSec / 60) * 10) / 10;
      durStr = mins + (mins === 1 ? ' Minute' : ' Minutes');
    }
    dispLock.textContent = durStr;
  }

  if (inputMax) inputMax.value = maxAtt;
  if (inputLock) inputLock.value = lockSec;

  syncAttemptPills(maxAtt);
  syncDurationPills(lockSec);
}

function selectAttemptPreset(num, btnEl) {
  const input = document.getElementById('adminMaxAttemptsInput');
  if (input) input.value = num;
  syncAttemptPills(num);
}

function selectDurationPreset(seconds, btnEl) {
  const input = document.getElementById('adminLockoutDurationInput');
  if (input) input.value = seconds;
  syncDurationPills(seconds);
}

function onCustomAttemptChange() {
  const input = document.getElementById('adminMaxAttemptsInput');
  const val = parseInt(input ? input.value : '0', 10);
  syncAttemptPills(val);
}

function onCustomDurationChange() {
  const input = document.getElementById('adminLockoutDurationInput');
  const val = parseInt(input ? input.value : '0', 10);
  syncDurationPills(val);
}

function syncAttemptPills(val) {
  document.querySelectorAll('#attemptPillsContainer .sec-preset-pill').forEach(btn => {
    const txt = (btn.textContent || '').trim();
    const match = txt.startsWith(val + ' ');
    btn.classList.toggle('active', match);
  });
}

function syncDurationPills(val) {
  document.querySelectorAll('#durationPillsContainer .sec-preset-pill').forEach(btn => {
    const txt = (btn.textContent || '').trim();
    let match = false;
    if (val === 30 && txt.startsWith('30')) match = true;
    else if (val === 60 && txt.startsWith('1 Minute')) match = true;
    else if (val === 120 && txt.startsWith('2 Minutes')) match = true;
    else if (val === 300 && txt.startsWith('5 Minutes')) match = true;
    btn.classList.toggle('active', match);
  });
}

let adminSecuritySuccessTimeout = null;
let adminSecurityErrorTimeout = null;

function showAdminSecuritySuccess(msg, autoHideMs = 3000) {
  const successBanner = document.getElementById('adminSecuritySuccessBanner');
  if (adminSecuritySuccessTimeout) {
    clearTimeout(adminSecuritySuccessTimeout);
    adminSecuritySuccessTimeout = null;
  }
  if (successBanner) {
    successBanner.textContent = msg;
    successBanner.classList.add('show');
  }
  if (autoHideMs && autoHideMs > 0) {
    adminSecuritySuccessTimeout = setTimeout(() => {
      if (successBanner) {
        successBanner.classList.remove('show');
        successBanner.textContent = '';
      }
    }, autoHideMs);
  }
}

function showAdminSecurityError(msg, autoHideMs = 3000) {
  const errBanner = document.getElementById('adminSecurityErrorBanner');
  if (adminSecurityErrorTimeout) {
    clearTimeout(adminSecurityErrorTimeout);
    adminSecurityErrorTimeout = null;
  }
  if (errBanner) {
    errBanner.textContent = msg;
    errBanner.classList.add('show');
  }
  if (autoHideMs && autoHideMs > 0) {
    adminSecurityErrorTimeout = setTimeout(() => {
      if (errBanner) {
        errBanner.classList.remove('show');
        errBanner.textContent = '';
      }
    }, autoHideMs);
  }
}

async function saveAdminSecuritySettings() {
  const inputMax = document.getElementById('adminMaxAttemptsInput');
  const inputLock = document.getElementById('adminLockoutDurationInput');
  const btn = document.getElementById('btnSaveSecuritySettings');
  const successBanner = document.getElementById('adminSecuritySuccessBanner');
  const errBanner = document.getElementById('adminSecurityErrorBanner');

  if (adminSecuritySuccessTimeout) {
    clearTimeout(adminSecuritySuccessTimeout);
    adminSecuritySuccessTimeout = null;
  }
  if (adminSecurityErrorTimeout) {
    clearTimeout(adminSecurityErrorTimeout);
    adminSecurityErrorTimeout = null;
  }
  if (successBanner) { successBanner.classList.remove('show'); successBanner.textContent = ''; }
  if (errBanner) { errBanner.classList.remove('show'); errBanner.textContent = ''; }

  const maxAttempts = parseInt(inputMax ? inputMax.value : '3', 10);
  const lockoutSeconds = parseInt(inputLock ? inputLock.value : '30', 10);

  if (isNaN(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
    showAdminSecurityError('Maximum attempts must be between 1 and 20.', 3000);
    return;
  }

  if (isNaN(lockoutSeconds) || lockoutSeconds < 5 || lockoutSeconds > 3600) {
    showAdminSecurityError('Lockout penalty must be between 5 seconds and 3600 seconds.', 3000);
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

  try {
    const res = await fetch(apiUrl('/admin/security-settings'), {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        max_login_attempts: maxAttempts,
        lockout_duration_seconds: lockoutSeconds,
      }),
    });

    const data = await res.json();
    if (res.ok && data && data.success) {
      showAdminSecuritySuccess(data.message || 'Login Security Settings updated successfully!', 3000);
      if (data.settings) {
        adminCurrentSecurity = data.settings;
        renderAdminSecurityUI(adminCurrentSecurity);
      }
    } else {
      showAdminSecurityError((data && data.message) ? data.message : 'Failed to update security settings.', 3000);
    }
  } catch (e) {
    console.error('Failed to save security settings:', e);
    showAdminSecurityError('Could not connect to the server. Please check your connection.', 3000);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg><span>Save Security Settings</span>';
    }
  }
}

/* ═══════════ PWA & MOBILE ADAPTATION SYSTEM ═══════════ */
let deferredPwaPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPwaPrompt = e;

  const topbarBtn = document.getElementById('btnInstallAppTopbar');
  if (topbarBtn) topbarBtn.style.display = 'inline-flex';

  const drawerBtn = document.getElementById('drawerInstallBtn');
  if (drawerBtn) drawerBtn.style.display = 'flex';

  const dropdownItem = document.getElementById('dropdownInstallItem');
  if (dropdownItem) dropdownItem.style.display = 'flex';

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
  const dismissed = sessionStorage.getItem('oryzatix_pwa_dismissed');
  const banner = document.getElementById('pwaInstallBanner');
  if (banner && !dismissed && !isStandalone) {
    setTimeout(() => {
      banner.style.display = 'block';
    }, 2500);
  }
});

window.addEventListener('appinstalled', () => {
  deferredPwaPrompt = null;
  hideAllInstallPrompts();
  console.log('ORYZATIX Web App installed successfully!');
});

function hideAllInstallPrompts() {
  const topbarBtn = document.getElementById('btnInstallAppTopbar');
  if (topbarBtn) topbarBtn.style.display = 'none';
  const drawerBtn = document.getElementById('drawerInstallBtn');
  if (drawerBtn) drawerBtn.style.display = 'none';
  const dropdownItem = document.getElementById('dropdownInstallItem');
  if (dropdownItem) dropdownItem.style.display = 'none';
  const banner = document.getElementById('pwaInstallBanner');
  if (banner) banner.style.display = 'none';
}

function dismissPwaBanner() {
  sessionStorage.setItem('oryzatix_pwa_dismissed', '1');
  const banner = document.getElementById('pwaInstallBanner');
  if (banner) banner.style.display = 'none';
}

async function triggerPwaInstall() {
  if (deferredPwaPrompt) {
    deferredPwaPrompt.prompt();
    const choice = await deferredPwaPrompt.userChoice;
    if (choice && choice.outcome === 'accepted') {
      hideAllInstallPrompts();
    }
    deferredPwaPrompt = null;
  } else if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
    openModal('modalIosInstall');
  } else {
    openModal('modalMobileConnect');
  }
}

function initNetworkStatusMonitoring() {
  const banner = document.getElementById('offlineIndicatorBanner');
  function updateStatus() {
    const isOnline = navigator.onLine !== false;
    if (!isOnline) {
      if (banner) banner.style.display = 'block';
    } else {
      if (banner) banner.style.display = 'none';
    }
    updateConsultationAvailability(isOnline);
  }
  window.addEventListener('online', updateStatus);
  window.addEventListener('offline', updateStatus);
  updateStatus();
}

function isConsultationOnline() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function updateConsultationAvailability(isOnline = isConsultationOnline()) {
  const notice = document.getElementById('consultationOfflineNotice');
  const status = document.getElementById('consultationStatusText');
  const input = document.getElementById('chatInput');
  const language = (document.getElementById('uiLanguage') || {}).value || 'english';

  if (notice) {
    notice.hidden = isOnline;
    notice.textContent = language === 'tagalog'
      ? 'Kailangan ng internet para magamit ang AI Consultant. Kailangan din ng internet para mag-scan. Magagamit pa rin ang mga record na naka-save sa device.'
      : 'AI Consultant requires an internet connection. Scanning also requires internet. Previously saved records remain available on this device.';
  }
  if (status) {
    const key = isOnline ? 'online' : 'offline';
    const languageKey = language === 'tagalog' ? 'tl' : 'en';
    status.textContent = status.getAttribute(`data-${key}-${languageKey}`) || status.textContent;
  }
  if (input) {
    if (!input.dataset.onlinePlaceholder) input.dataset.onlinePlaceholder = input.placeholder;
    input.disabled = !isOnline || isConsultationSending;
    input.placeholder = isOnline
      ? input.dataset.onlinePlaceholder
      : (language === 'tagalog' ? 'Kailangan ng internet para sa AI Consultant' : 'Internet required for AI Consultant');
  }

  const sendButton = document.querySelector('#consultation .send-btn');
  if (sendButton) sendButton.disabled = !isOnline || isConsultationSending;
  ['#voiceBtn', '#aiMuteToggleBtn', '#consultation .clear-chat-btn'].forEach(selector => {
    const button = document.querySelector(selector);
    if (button) button.disabled = !isOnline;
  });
  document.querySelectorAll('#consultation .translate-bubble-btn, #consultation .audio-speaker-btn').forEach(button => {
    button.disabled = !isOnline || button.classList.contains('translating');
  });

  if (!isOnline) {
    if (typeof stopAiSpeech === 'function') stopAiSpeech();
    if (isRecording && speechRecognition) {
      try { speechRecognition.stop(); } catch (_) {}
      isRecording = false;
      const voiceButton = document.getElementById('voiceBtn');
      if (voiceButton) voiceButton.classList.remove('recording');
    }
  }
}

function getBestLanUrl() {
  const port = window.location.port;
  const path = window.location.pathname;
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    if (port === '8000') {
      return 'http://192.168.1.34:8000';
    }
    const publicIndex = path.indexOf('/public');
    if (publicIndex !== -1) {
      return 'http://192.168.1.34' + path.substring(0, publicIndex + 7);
    }
    if (path.toLowerCase().includes('oryzatix')) {
      return 'http://192.168.1.34/Oryzatix/public';
    }
    return 'http://192.168.1.34:8000';
  }
  return window.location.origin + window.location.pathname;
}

function renderMobileConnectQr() {
  const url = getBestLanUrl();
  const input = document.getElementById('mobileLanUrlInput');
  if (input) input.value = url;

  const wrap = document.getElementById('mobileConnectQrCanvasWrap');
  if (wrap && typeof QRCode !== 'undefined') {
    wrap.innerHTML = '';
    try {
      new QRCode(wrap, {
        text: url,
        width: 190,
        height: 190,
        colorDark: '#0f2d12',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M,
      });
    } catch (e) {
      console.warn('QR Code generation notice:', e);
    }
  }
}

function copyMobileLanUrl() {
  const input = document.getElementById('mobileLanUrlInput');
  if (!input) return;
  const label = document.getElementById('copyUrlLabel');
  const text = input.value;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      if (label) {
        label.textContent = 'Copied!';
        setTimeout(() => { label.textContent = 'Copy Link'; }, 2000);
      }
    }).catch(() => fallbackCopy(input, label));
  } else {
    fallbackCopy(input, label);
  }
}

function fallbackCopy(input, label) {
  input.select();
  document.execCommand('copy');
  if (label) {
    label.textContent = 'Copied!';
    setTimeout(() => { label.textContent = 'Copy Link'; }, 2000);
  }
}

/* ═══════════ INITIALIZATION ═══════════ */
function finishInitialRender() {
  window.requestAnimationFrame(function () {
    document.documentElement.classList.remove('app-booting');
  });
}

let mobileConsultationViewportBaseline = null;

function syncMobileConsultationKeyboardLayout() {
  const shell = document.querySelector('.web-app-shell');
  if (!shell) return;

  const viewport = window.visualViewport;
  const viewportHeight = viewport ? viewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--mobile-visual-height', Math.round(viewportHeight) + 'px');
  document.documentElement.style.setProperty('--mobile-visual-offset', Math.round(viewport ? viewport.offsetTop : 0) + 'px');

  const chatInputFocused = document.activeElement && document.activeElement.id === 'chatInput';
  if (!chatInputFocused) mobileConsultationViewportBaseline = viewportHeight;
  const heightChange = (mobileConsultationViewportBaseline || window.innerHeight) - viewportHeight;
  const keyboardOpen = window.matchMedia('(max-width: 768px)').matches && chatInputFocused && heightChange > 110;

  shell.classList.toggle('mobile-keyboard-open', keyboardOpen);
  if (keyboardOpen) {
    window.requestAnimationFrame(() => {
      const messages = document.getElementById('chatMessages');
      if (messages) messages.scrollTop = messages.scrollHeight;
    });
  }
}

function initMobileConsultationKeyboardLayout() {
  const input = document.getElementById('chatInput');
  if (!input) return;

  const viewport = window.visualViewport;
  if (viewport) {
    viewport.addEventListener('resize', syncMobileConsultationKeyboardLayout);
    viewport.addEventListener('scroll', syncMobileConsultationKeyboardLayout);
  }
  window.addEventListener('resize', syncMobileConsultationKeyboardLayout);
  input.addEventListener('focus', () => {
    mobileConsultationViewportBaseline = viewport ? viewport.height : window.innerHeight;
    window.setTimeout(syncMobileConsultationKeyboardLayout, 100);
  });
  input.addEventListener('blur', () => window.setTimeout(syncMobileConsultationKeyboardLayout, 250));
  syncMobileConsultationKeyboardLayout();
}

document.addEventListener('DOMContentLoaded', async function () {
  initLiveClock();
  initNetworkStatusMonitoring();
  startOryAssistantGreetingLoop();
  initMobileConsultationKeyboardLayout();

  const savedLang = window.localStorage ? window.localStorage.getItem('oryzatix_ui_lang') : null;
  if (savedLang) setUILanguage(savedLang);

  const fileInput = document.getElementById('fileInput');
  if (fileInput) {
    fileInput.addEventListener('change', handleFileUpload);
  }

  if (typeof initAiVoiceMuteUI === 'function') {
    initAiVoiceMuteUI();
  }

  try {
    await checkAuthAndProceed();
  } finally {
    finishInitialRender();
  }
});

/* ── Extension staff directory (farmers) ── */
let staffDirectoryList = null;

async function loadStaffDirectory() {
  const list = document.getElementById('staffDirectoryList');
  if (!list) return;
  if (!staffDirectoryList) list.innerHTML = '<p class="staff-dir-empty">Loading extension staff…</p>';
  try {
    await ensureCsrfCookie();
    const response = await fetch(apiUrl('/extension-staff'), { credentials: 'include', headers: authHeaders() });
    const data = await response.json();
    if (!response.ok || !data?.success) throw new Error(data?.message || 'unavailable');
    staffDirectoryList = data.data?.staff || [];
    renderStaffDirectory();
  } catch (_) {
    if (!staffDirectoryList) list.innerHTML = '<p class="staff-dir-empty">The staff list is unavailable right now. Check your connection and try again.</p>';
  }
}

const STAFF_DIR_ICONS = {
  phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
  email: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>',
  location: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>',
};

function staffDirectoryCard(person) {
  const initials = escapeHtml((person.name || 'S').split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase());
  const avatar = person.avatar_url
    ? `<img src="${escapeHtml(person.avatar_url)}" alt="" loading="lazy" onerror="this.parentNode.textContent=this.dataset.initials" data-initials="${initials}">`
    : initials;
  const dial = (person.phone || '').replace(/[^0-9+]/g, '');
  const row = (icon, label, value, href) => `
    <div class="staff-dir-row">
      <span class="staff-dir-row-icon" aria-hidden="true">${STAFF_DIR_ICONS[icon]}</span>
      <span class="staff-dir-row-label">${label}</span>
      ${value ? (href ? `<a href="${escapeHtml(href)}">${escapeHtml(value)}</a>` : `<span>${escapeHtml(value)}</span>`) : '<span class="staff-dir-missing">Not provided</span>'}
    </div>`;
  const actions = [
    dial && `<a class="staff-dir-action primary" href="tel:${escapeHtml(dial)}">Call</a>`,
    dial && `<a class="staff-dir-action" href="sms:${escapeHtml(dial)}">Text</a>`,
    person.email && `<a class="staff-dir-action" href="mailto:${escapeHtml(person.email)}">Email</a>`,
  ].filter(Boolean).join('');
  return `
    <article class="staff-dir-card">
      <header class="staff-dir-head">
        <span class="staff-dir-avatar">${avatar}</span>
        <div>
          <h3>${escapeHtml(person.name || 'Extension staff')}</h3>
          <p>Agricultural Extension Worker</p>
        </div>
      </header>
      ${row('phone', 'Phone', person.phone, dial ? `tel:${dial}` : '')}
      ${row('email', 'Email', person.email, person.email ? `mailto:${person.email}` : '')}
      ${row('location', 'Location', person.location, '')}
      ${actions ? `<div class="staff-dir-actions">${actions}</div>` : ''}
    </article>`;
}

function renderStaffDirectory() {
  const list = document.getElementById('staffDirectoryList');
  if (!list || !staffDirectoryList) return;
  const query = (document.getElementById('staffDirectorySearch')?.value || '').toLowerCase().trim();
  const matches = staffDirectoryList.filter(person => !query
    || [person.name, person.email, person.phone, person.location].some(value => (value || '').toLowerCase().includes(query)));
  list.innerHTML = matches.length
    ? matches.map(staffDirectoryCard).join('')
    : `<p class="staff-dir-empty">${staffDirectoryList.length ? 'No extension staff match your search.' : 'No extension staff accounts yet.'}</p>`;
}

/* Staff accounts need a phone number so farmers can call them. */
function syncAdminNewPhoneRequirement() {
  const isStaff = document.getElementById('adminNewRole')?.value === 'agri_worker';
  const input = document.getElementById('adminNewPhone');
  const label = document.getElementById('adminNewPhoneLabel');
  const hint = document.getElementById('adminNewPhoneHint');
  if (input) input.required = isStaff;
  if (label) label.innerHTML = isStaff ? 'Phone Number <small>(required for staff)</small>' : 'Phone Number <small>(optional)</small>';
  if (hint) hint.hidden = !isStaff;
}
document.getElementById('adminAddUserForm')?.addEventListener('reset', () => setTimeout(syncAdminNewPhoneRequirement));


function signoutInTagalog() {
  return (document.getElementById('uiLanguage')?.value || localStorage.getItem('oryzatix_ui_lang')) === 'tagalog';
}

/* ── Sign-out dialog: who is signing out, on which device, and what stays saved ── */
function signoutDeviceLabel() {
  const ua = navigator.userAgent || '';
  const platform = /Android/i.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua) ? 'iPhone / iPad'
    : /Windows/i.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/i.test(ua) ? 'Mac'
    : /Linux/i.test(ua) ? 'Linux' : '';
  const tl = signoutInTagalog();
  return (tl ? 'Ang browser na ito' : 'This browser') + (platform ? ` · ${platform}` : '');
}

async function prepareSignoutDialog() {
  const tl = signoutInTagalog();
  const user = currentUser || {};
  const guest = isGuestMode();
  const name = guest ? (tl ? 'Bisita' : 'Guest') : (user.name || '');
  const firstName = name.split(' ')[0];
  const initials = (name || 'O').split(' ').map(part => part[0]).join('').slice(0, 2).toUpperCase();
  const title = document.getElementById('signoutTitle');
  const email = document.getElementById('signoutEmail');
  const avatar = document.getElementById('signoutAvatar');
  const scans = document.getElementById('signoutScans');
  const device = document.getElementById('signoutDevice');
  if (title) title.textContent = tl ? `Mag-sign out${firstName ? ', ' + firstName : ''}?` : `Sign out${firstName ? ', ' + firstName : ''}?`;
  if (email) email.textContent = guest ? (tl ? 'Guest mode' : 'Guest mode') : (user.email || '');
  if (avatar) {
    if (!guest && user.avatar_url) setUserAvatarImage(avatar, user.avatar_url, initials);
    else avatar.textContent = initials;
  }
  if (device) device.textContent = signoutDeviceLabel();
  setTimeout(() => document.getElementById('signoutStayBtn')?.focus(), 50);

  if (!scans) return;
  scans.textContent = '…';
  const say = count => {
    if (guest) return tl ? `${count} sa device na ito lang` : `${count}, on this device only`;
    if (!count) return tl ? 'Wala pa' : 'None yet';
    return tl ? `${count}, naka-sync lahat` : `${count}, all synced`;
  };
  try {
    if (guest) {
      scans.textContent = say((await readGuestScanRecords()).length);
      return;
    }
    const response = await fetch(apiUrl('/dashboard/stats'), { credentials: 'include', headers: authHeaders() });
    const data = await response.json();
    if (!response.ok || !data?.success) throw new Error('unavailable');
    scans.textContent = say(Number(data.stats?.total_scans) || 0);
  } catch (_) {
    scans.textContent = tl ? 'Naka-save sa iyong account' : 'Saved to your account';
  }
}

// Enter confirms while the sign-out dialog is open (Escape already closes it).
window.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || !document.getElementById('modalLogoutConfirm')?.classList.contains('show')) return;
  if (document.activeElement?.id === 'signoutStayBtn') return;
  event.preventDefault();
  confirmLogoutAction();
});
