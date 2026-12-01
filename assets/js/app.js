const tg = window.Telegram?.WebApp;
const $ = (s) => document.querySelector(s);
const ALL = 'All';
const state = { apps: [], cat: ALL, ads: null, adCursor: 0 };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Only https URLs are allowed; anything else becomes '#'
const safeUrl = (u) => {
  try { return new URL(u).protocol === 'https:' ? new URL(u).href : '#'; }
  catch { return '#'; }
};

// Stable hue per name, used for fallback icons
const hueOf = (s) => {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

const svg = (d, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;

const I = {
  chev: svg('<path d="m9 6 6 6-6 6"/>', 'class="chev"'),
  dl: svg('<path d="M12 3v12m0 0-4-4m4 4 4-4M4 21h16"/>'),
  back: svg('<path d="m15 6-6 6 6 6"/>'),
  warn: svg('<path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
};

/* ---------- Theme ---------- */
// Telegram tells us whether the user is in light or dark mode.
// We switch the whole palette at once, so text and surfaces always match.
const THEME_BG = { dark: '#0a0c11', light: '#f3f4f8' };

function applyTheme() {
  const scheme = tg?.colorScheme === 'light' || tg?.colorScheme === 'dark'
    ? tg.colorScheme
    : (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  document.documentElement.dataset.theme = scheme;
  document.querySelector('meta[name="color-scheme"]').content = scheme;
  try {
    tg?.setHeaderColor?.(scheme === 'light' ? '#ffffff' : '#12151d');
    tg?.setBackgroundColor?.(THEME_BG[scheme]);
  } catch {}
}

/* ---------- Temp Mail: planned API (not implemented yet) ---------- */
// These functions are the integration points for the upcoming feature.
// Each one throws until the feature is enabled, so the UI can stay in "Coming soon" mode.
const TempMail = {
  enabled: false,
  async createAddress() { throw new Error('Temp Mail is not available yet.'); },
  async listMessages(_address) { throw new Error('Temp Mail is not available yet.'); },
  async deleteAddress(_address) { throw new Error('Temp Mail is not available yet.'); },
};

if (tg) {
  tg.ready();
  tg.expand();
  applyTheme();
  tg.onEvent?.('themeChanged', applyTheme);
  tg.BackButton.onClick(() => { location.hash = '#/'; });
} else {
  applyTheme();
}

/* ---------- Icons ---------- */
function icon(a, cls = 'ic') {
  const h = hueOf(a.name || 'A');
  if (a.icon && safeUrl(a.icon) !== '#') {
    return `<img class="${cls}" src="${esc(safeUrl(a.icon))}" alt="" loading="lazy" data-fb="${esc((a.name || 'A')[0])}" data-h="${h}">`;
  }
  return `<span class="${cls} fallback" style="--h:${h}">${esc((a.name || 'A')[0])}</span>`;
}

// If an image fails to load, show a coloured letter instead
function hookImages() {
  document.querySelectorAll('img.ic, img.ad-img, img.ad-banner-img').forEach((img) => {
    const fb = () => {
      const s = document.createElement('span');
      s.className = img.className + ' fallback';
      s.style.setProperty('--h', img.dataset.h || 220);
      s.textContent = img.dataset.fb || 'A';
      img.replaceWith(s);
    };
    if (img.complete && img.naturalWidth === 0) fb();
    img.addEventListener('error', fb, { once: true });
  });
}

/* ---------- Ads ---------- */
// Creatives come from data/ads.json. Each ad is shown in rotation.
function validCreatives() {
  if (!state.ads?.enabled) return [];
  return (state.ads.creatives || []).filter((c) => c && c.title && safeUrl(c.url) !== '#');
}

function nextAd() {
  const list = validCreatives();
  if (!list.length) return null;
  const ad = list[state.adCursor % list.length];
  state.adCursor++;
  return ad;
}

function adMedia(ad, cls) {
  return ad.image && safeUrl(ad.image) !== '#'
    ? `<img class="${cls}" src="${esc(safeUrl(ad.image))}" alt="" loading="lazy" data-fb="${esc(ad.title[0])}" data-h="${hueOf(ad.title)}">`
    : `<span class="${cls} fallback" style="--h:${hueOf(ad.title)}">${esc(ad.title[0])}</span>`;
}

// Native ad card, same shape as an app card so it blends into the list
function adRow(ad) {
  return `
    <a class="card ad" href="${esc(safeUrl(ad.url))}" data-ext rel="noopener sponsored">
      ${adMedia(ad, 'ic')}
      <div class="card-body">
        <span class="ad-label">বিজ্ঞাপন</span>
        <h3>${esc(ad.title)}</h3>
        <p>${esc(ad.body || '')}</p>
      </div>
      <span class="ad-cta">${esc(ad.cta || 'দেখুন')}</span>
    </a>`;
}

// Wide banner shown on the app detail page
function adBanner(ad) {
  const bg = ad.image && safeUrl(ad.image) !== '#'
    ? `<img class="ad-banner-img" src="${esc(safeUrl(ad.image))}" alt="" loading="lazy" data-fb="${esc(ad.title[0])}" data-h="${hueOf(ad.title)}">`
    : `<div class="ad-banner-fallback" style="--h:${hueOf(ad.title)}"></div>`;
  return `
    <a class="ad-banner" href="${esc(safeUrl(ad.url))}" data-ext rel="noopener sponsored">
      ${bg}
      <div class="ad-banner-text">
        <span class="ad-label">বিজ্ঞাপন</span>
        <strong>${esc(ad.title)}</strong>
        ${ad.body ? `<span>${esc(ad.body)}</span>` : ''}
      </div>
      <span class="ad-cta">${esc(ad.cta || 'দেখুন')}</span>
    </a>`;
}

// Opens an external link: inside Telegram via openLink, else a new tab
function openOut(url) {
  if (url === '#') return;
  if (tg?.openLink) tg.openLink(url);
  else window.open(url, '_blank', 'noopener');
}

/* ---------- Download interstitial ---------- */
let countdownTimer = null;

function openModal(html) {
  const m = $('#modal');
  m.querySelector('.sheet').innerHTML = html;
  m.hidden = false;
  requestAnimationFrame(() => m.classList.add('open'));
}

function closeModal() {
  clearInterval(countdownTimer);
  countdownTimer = null;
  const m = $('#modal');
  if (m.hidden) return;
  m.classList.remove('open');
  m.hidden = true;
  m.querySelector('.sheet').innerHTML = '';
}

// Shows an ad, then a short countdown, then starts the download.
// The user can always close it. If no ad is available, download starts immediately.
function downloadWithAd(url, name) {
  const ad = nextAd();
  if (!ad || safeUrl(url) === '#') return openOut(url);

  let left = Math.max(1, Number(state.ads?.interstitialSeconds ?? 5));
  openModal(`
    <div class="sheet-grip" aria-hidden="true"></div>
    <div class="sheet-head">
      <span class="sheet-title">${esc(name)}</span>
      <button class="icon-btn" data-close aria-label="বন্ধ করুন">${I.close}</button>
    </div>
    <a class="ad-card" href="${esc(safeUrl(ad.url))}" data-ext rel="noopener sponsored">
      ${adMedia(ad, 'ad-img')}
      <div class="ad-card-text">
        <span class="ad-label">বিজ্ঞাপন</span>
        <h3>${esc(ad.title)}</h3>
        ${ad.body ? `<p>${esc(ad.body)}</p>` : ''}
      </div>
      <span class="ad-cta">${esc(ad.cta || 'দেখুন')}</span>
    </a>
    <button class="btn" id="dl-go" disabled>
      <span>অপেক্ষা করুন · <span id="dl-sec">${left}</span></span>
    </button>
    <p class="fine">ডাউনলোড প্রস্তুত হলে বোতামটি সক্রিয় হবে।</p>`);

  const go = $('#dl-go');
  countdownTimer = setInterval(() => {
    left -= 1;
    if (left > 0) {
      $('#dl-sec').textContent = left;
      return;
    }
    clearInterval(countdownTimer);
    countdownTimer = null;
    go.disabled = false;
    go.innerHTML = `${I.dl} APK ডাউনলোড করুন`;
    go.onclick = () => { closeModal(); openOut(url); };
  }, 1000);
}

/* ---------- Views ---------- */
function categories() {
  const set = new Set(state.apps.map((a) => a.category).filter(Boolean));
  return [ALL, ...set];
}

function setTab(name) {
  document.querySelectorAll('.tab').forEach((t) =>
    t.classList.toggle('on', t.dataset.tab === name));
}

function appRow(a) {
  return `
    <a class="card" href="#/app/${encodeURIComponent(a.id)}">
      ${icon(a)}
      <div class="card-body">
        <h3>${esc(a.name)}</h3>
        <p>${esc(a.description)}</p>
        <div class="tags">
          <span class="tag v">v${esc(a.version)}</span>
          ${a.size ? `<span class="tag">${esc(a.size)}</span>` : ''}
          ${a.category ? `<span class="tag">${esc(a.category)}</span>` : ''}
        </div>
      </div>
      ${I.chev}
    </a>`;
}

function renderList() {
  setTab('apps');
  const items = state.apps.filter((a) => state.cat === ALL || a.category === state.cat);

  $('#count').textContent = `${state.apps.length} টি অ্যাপ`;
  $('#chips').innerHTML = categories().map((c) =>
    `<button class="chip ${c === state.cat ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');

  // An ad every N apps
  const every = Math.max(2, Number(state.ads?.listEvery ?? 6));
  let html = '';
  items.forEach((a, i) => {
    if (i > 0 && i % every === 0) {
      const ad = nextAd();
      if (ad) html += adRow(ad);
    }
    html += appRow(a);
  });

  $('#view').innerHTML = items.length
    ? `<div class="list">${html}</div>`
    : `<div class="empty"><div class="big">📦</div>এই ক্যাটাগরিতে কোনো অ্যাপ নেই।</div>`;
  hookImages();
}

function renderDetail(id) {
  setTab('apps');
  const a = state.apps.find((x) => x.id === id);
  $('#chips').innerHTML = '';
  $('#count').textContent = 'অ্যাপের বিবরণ';
  if (!a) {
    $('#view').innerHTML = `<div class="empty"><div class="big">🤷</div>অ্যাপটি পাওয়া যায়নি।</div>`;
    return;
  }

  const rows = [
    a.package && ['Package', a.package],
    a.updatedAt && ['আপডেট', a.updatedAt],
    a.minAndroid && ['Android', a.minAndroid + '+'],
    a.size && ['সাইজ', a.size],
    a.sha256 && ['SHA-256', a.sha256],
  ].filter(Boolean);

  const banner = nextAd();

  $('#view').innerHTML = `
    <a class="back" href="#/">${I.back}<span>সব অ্যাপ</span></a>

    <section class="hero">
      ${icon(a, 'ic xl')}
      <div class="hero-text">
        <h2>${esc(a.name)}</h2>
        ${a.category ? `<p class="meta">${esc(a.category)}</p>` : ''}
        <div class="pills">
          <span class="tag v">v${esc(a.version)}</span>
          ${a.size ? `<span class="tag">${esc(a.size)}</span>` : ''}
          ${a.minAndroid ? `<span class="tag">Android ${esc(a.minAndroid)}+</span>` : ''}
        </div>
      </div>
    </section>

    <a class="btn" data-dl data-name="${esc(a.name)}" href="${esc(safeUrl(a.downloadUrl))}" rel="noopener">${I.dl} APK ডাউনলোড</a>
    <p class="warn">${I.warn}<span>ইনস্টল করতে Android Settings-এ আপনার ব্রাউজার বা Telegram-এর জন্য "Install unknown apps" চালু করুন।</span></p>

    ${banner ? adBanner(banner) : ''}

    <section class="section">
      <h3>বিবরণ</h3>
      <p>${esc(a.description)}</p>
    </section>

    ${a.changelog ? `<section class="section"><h3>নতুন কী</h3><p>${esc(a.changelog)}</p></section>` : ''}

    ${rows.length ? `
    <section class="section">
      <h3>বিস্তারিত</h3>
      <dl class="info">
        ${rows.map(([k, v]) => `<div class="row"><dt>${esc(k)}</dt><dd class="${k === 'SHA-256' ? 'mono' : ''}">${esc(v)}</dd></div>`).join('')}
      </dl>
    </section>` : ''}`;
  hookImages();
}

function renderTempMail() {
  setTab('temp-mail');
  $('#chips').innerHTML = '';
  $('#count').textContent = 'শীঘ্রই আসছে';
  $('#view').innerHTML = `
    <section class="tm-hero">
      <div class="tm-icon">${I.mail}</div>
      <span class="badge">শীঘ্রই আসছে</span>
      <h2>টেম্পোরারি ইমেইল</h2>
      <p>এক ট্যাপে একটি অস্থায়ী ইনবক্স তৈরি করুন, গোপনে মেইল গ্রহণ করুন, এবং শেষ হলে মুছে ফেলুন।</p>
    </section>

    <div class="tm-address" aria-live="polite">
      <span>এখনো কোনো ঠিকানা নেই</span>
    </div>

    <div class="tm-actions">
      <button class="tm-btn" disabled data-action="create" aria-disabled="true">তৈরি</button>
      <button class="tm-btn" disabled data-action="refresh" aria-disabled="true">রিফ্রেশ</button>
      <button class="tm-btn" disabled data-action="delete" aria-disabled="true">মুছুন</button>
    </div>

    <section class="tm-inbox">
      <div class="icon">📭</div>
      এই ফিচারটি চালু হলে এখানে আপনার ইনবক্স দেখা যাবে।
    </section>`;
}

function render() {
  closeModal();
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (tg) parts[0] === 'app' ? tg.BackButton.show() : tg.BackButton.hide();
  if (parts[0] === 'temp-mail') renderTempMail();
  else if (parts[0] === 'app' && parts[1]) renderDetail(decodeURIComponent(parts[1]));
  else renderList();
  window.scrollTo(0, 0);
}

/* ---------- Events ---------- */
document.addEventListener('click', (e) => {
  // Backdrop or close button closes the sheet
  if (e.target.id === 'modal' || e.target.closest('[data-close]')) { closeModal(); return; }

  // External links (ads, sponsors) open outside the mini app
  const ext = e.target.closest('[data-ext]');
  if (ext) { e.preventDefault(); openOut(ext.href); return; }

  // APK download goes through the ad interstitial first
  const dl = e.target.closest('[data-dl]');
  if (dl) { e.preventDefault(); downloadWithAd(dl.href, dl.dataset.name || ''); return; }

  const chip = e.target.closest('[data-cat]');
  if (chip) { state.cat = chip.dataset.cat; renderList(); }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

window.addEventListener('hashchange', render);

async function getJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

async function init() {
  try {
    const [data, ads] = await Promise.all([
      getJSON('data/apps.json'),
      getJSON('data/ads.json').catch(() => null), // ads are optional
    ]);
    state.apps = Array.isArray(data.apps) ? data.apps : [];
    state.ads = ads;
    render();
  } catch (err) {
    $('#view').innerHTML = `<div class="empty"><div class="big">⚠️</div>ক্যাটালগ লোড করা যায়নি। পরে আবার চেষ্টা করুন।</div>`;
    console.error(err);
  }
}
init();
