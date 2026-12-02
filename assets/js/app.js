const tg = window.Telegram?.WebApp;
const $ = (s) => document.querySelector(s);
const ALL = 'All';
const FAV = '__fav__';

/* ---------- Local storage (safe wrapper) ---------- */
const store = {
  get(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
};

const state = {
  apps: [],
  cat: ALL,
  sort: store.get('anonbar:sort', 'name'),
  favs: new Set(store.get('anonbar:favs', [])),
  ads: null,
  adCursor: 0,
  tm: {
    expiry: store.get('anonbar:tm:expiry', 600),
    provider: 'mailtm',           // seconds
    history: store.get('anonbar:tm:history', []),          // [{address, createdAt, expiresAt}]
  },
};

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
  star: svg('<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>'),
  share: svg('<path d="M12 3v12m0-12-4 4m4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>'),
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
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

/* ---------- Temp Mail: mail.tm public API (browser-side, no backend) ---------- */
// Mailboxes are created on mail.tm and expire on the device after the chosen time.
const TM_API = 'https://api.mail.tm';
const tmTokens = new Map(); // address -> bearer token (kept in memory only)

const randomStr = (len, alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789') => {
  const b = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(b, (x) => alphabet[x % alphabet.length]).join('');
};

async function tmFetch(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(TM_API + path, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json['hydra:description'] || json.detail || `HTTP ${res.status}`);
  return json;
}

const getJson = async (url, opts = {}) => {
  const res = await fetch(url, opts);
  const json = await res.json().catch(() => null);
  if (!res.ok || json === null) throw new Error(`HTTP ${res.status}`);
  return json;
};

const PROVIDERS = {
  mailtm: {
    name: 'mail.tm',
    async token(entry) {
      if (tmTokens.has(entry.address)) return tmTokens.get(entry.address);
      const t = await tmFetch('/token', { method: 'POST', body: { address: entry.address, password: entry.password } });
      tmTokens.set(entry.address, t.token);
      return t.token;
    },
    async create(expirySeconds) {
      const domains = await tmFetch('/domains?page=1');
      const domain = (domains['hydra:member'] || []).find((d) => d.isActive)?.domain;
      if (!domain) throw new Error('No mail domain available right now.');
      const address = `${randomStr(10)}@${domain}`;
      const password = randomStr(16, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
      const acc = await tmFetch('/accounts', { method: 'POST', body: { address, password } });
      const now = Date.now();
      const entry = { provider: 'mailtm', id: acc.id, address, password, createdAt: now, expiresAt: now + expirySeconds * 1000 };
      await this.token(entry);
      return entry;
    },
    async list(entry) {
      const token = await this.token(entry);
      const res = await tmFetch('/messages?page=1', { token });
      return (res['hydra:member'] || []).map((m) => ({ id: m.id, from: m.from, subject: m.subject, intro: m.intro }));
    },
    async read(entry, msgId) {
      const token = await this.token(entry);
      return tmFetch(`/messages/${encodeURIComponent(msgId)}`, { token });
    },
    async remove(entry) {
      const token = await this.token(entry);
      await tmFetch(`/accounts/${encodeURIComponent(entry.id)}`, { method: 'DELETE', token });
      tmTokens.delete(entry.address);
    },
  }
};

const providerOf = (entry) => PROVIDERS[entry?.provider] || PROVIDERS.mailtm;

const TempMail = {
  enabled: false, // in-app creation blocked: mail.tm sends no CORS header to this origin
  providers: Object.keys(PROVIDERS),
  createAddress(expirySeconds) { return PROVIDERS.mailtm.create(expirySeconds); },
  listMessages(entry) { return providerOf(entry).list(entry); },
  readMessage(entry, msgId) { return providerOf(entry).read(entry, msgId); },
  deleteAddress(entry) { return providerOf(entry).remove(entry); },
};

if (tg) {
  tg.ready();
  tg.expand();
  applyTheme();
  tg.onEvent?.('themeChanged', applyTheme);
  tg.BackButton?.onClick?.(() => { location.hash = '#/'; });
} else {
  applyTheme();
}

/* ---------- Small UI helpers ---------- */
let toastTimer = null;
function toast(msg) {
  let t = $('#toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'toast';
    t.className = 'toast';
    t.setAttribute('role', 'status');
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

function copyText(text) {
  if (!navigator.clipboard) return toast('Copying is not supported');
  navigator.clipboard.writeText(text)
    .then(() => toast('Copied'))
    .catch(() => toast('Could not copy'));
}

function shareApp(a) {
  const url = `${location.href.split('#')[0]}#/app/${encodeURIComponent(a.id)}`;
  if (navigator.share) {
    navigator.share({ title: a.name, url }).catch(() => {});
  } else {
    copyText(url);
  }
}

function relDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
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
        <span class="ad-label">Ad</span>
        <h3>${esc(ad.title)}</h3>
        <p>${esc(ad.body || '')}</p>
      </div>
      <span class="ad-cta">${esc(ad.cta || 'View')}</span>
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
        <span class="ad-label">Ad</span>
        <strong>${esc(ad.title)}</strong>
        ${ad.body ? `<span>${esc(ad.body)}</span>` : ''}
      </div>
      <span class="ad-cta">${esc(ad.cta || 'View')}</span>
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
      <button class="icon-btn" data-close aria-label="Close">${I.close}</button>
    </div>
    <a class="ad-card" href="${esc(safeUrl(ad.url))}" data-ext rel="noopener sponsored">
      ${adMedia(ad, 'ad-img')}
      <div class="ad-card-text">
        <span class="ad-label">Ad</span>
        <h3>${esc(ad.title)}</h3>
        ${ad.body ? `<p>${esc(ad.body)}</p>` : ''}
      </div>
      <span class="ad-cta">${esc(ad.cta || 'View')}</span>
    </a>
    <button class="btn" id="dl-go" disabled>
      <span>Please wait · <span id="dl-sec">${left}</span></span>
    </button>
    <p class="fine">The download button will activate when ready.</p>`);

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
    go.innerHTML = `${I.dl} Download APK`;
    go.onclick = () => { closeModal(); openOut(url); };
  }, 1000);
}

/* ---------- Views: apps ---------- */
function categories() {
  const set = new Set(state.apps.map((a) => a.category).filter(Boolean));
  const list = [ALL];
  if (state.favs.size) list.push(FAV);
  return [...list, ...set];
}

const CHIP_LABEL = { [ALL]: 'All', [FAV]: '★ Favourites' };

function setTab(name) {
  document.querySelectorAll('.tab').forEach((t) =>
    t.classList.toggle('on', t.dataset.tab === name));
}

function appRow(a) {
  const on = state.favs.has(a.id);
  return `
    <div class="item">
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
      </a>
      <button class="fav ${on ? 'on' : ''}" data-fav="${esc(a.id)}" aria-pressed="${on}" aria-label="${on ? 'Remove from favourites' : 'Add to favourites'}">${I.star}</button>
    </div>`;
}

function sortItems(items) {
  const list = [...items];
  if (state.sort === 'updated') {
    list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  } else {
    list.sort((a, b) => String(a.name).localeCompare(String(b.name), 'bn'));
  }
  return list;
}

function renderList() {
  setTab('apps');
  let items = state.apps;
  if (state.cat === FAV) items = items.filter((a) => state.favs.has(a.id));
  else if (state.cat !== ALL) items = items.filter((a) => a.category === state.cat);
  items = sortItems(items);

  const chipsEl = $('#chips');
  if (chipsEl) chipsEl.innerHTML = categories().map((c) =>
    `<button class="chip ${c === state.cat ? 'on' : ''}" data-cat="${esc(c)}">${esc(CHIP_LABEL[c] || c)}</button>`).join('');

  const toolbar = `
    <div class="toolbar">
      <label class="sort">Sort
        <select id="sort" aria-label="Sort by">
          <option value="name" ${state.sort === 'name' ? 'selected' : ''}>Name</option>
          <option value="updated" ${state.sort === 'updated' ? 'selected' : ''}>Recently updated</option>
        </select>
      </label>
    </div>`;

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

  $('#view').innerHTML = toolbar + (items.length
    ? `<div class="list">${html}</div>`
    : `<div class="empty"><div class="big">${state.cat === FAV ? '☆' : '📦'}</div>${state.cat === FAV ? 'No favourites yet. Tap the star to add one.' : 'No apps in this category.'}</div>`);
  hookImages();
}

function renderDetail(id) {
  setTab('apps');
  const a = state.apps.find((x) => x.id === id);
  if ($('#chips')) $('#chips').innerHTML = '';
  if (!a) {
    $('#view').innerHTML = `<div class="empty"><div class="big">🤷</div>App not found.</div>`;
    return;
  }

  const on = state.favs.has(a.id);
  const rows = [
    a.package && ['Package', a.package],
    a.updatedAt && ['Updated', relDate(a.updatedAt) || a.updatedAt],
    a.minAndroid && ['Android', a.minAndroid + '+'],
    a.size && ['Size', a.size],
    a.sha256 && ['SHA-256', a.sha256],
  ].filter(Boolean);

  const banner = nextAd();

  $('#view').innerHTML = `
    <a class="back" href="#/">${I.back}<span>All apps</span></a>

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

    <a class="btn" data-dl data-name="${esc(a.name)}" href="${esc(safeUrl(a.downloadUrl))}" rel="noopener">${I.dl} Download APK</a>
    <div class="actions">
      <button class="btn-ghost" data-share="${esc(a.id)}">${I.share} Share</button>
      <button class="btn-ghost ${on ? 'on' : ''}" data-fav="${esc(a.id)}" aria-pressed="${on}">${I.star} ${on ? 'Favourited' : 'Add to favourites'}</button>
    </div>
    <p class="warn">${I.warn}<span>To install, allow "Install unknown apps" for your browser or Telegram in Android Settings.</span></p>

    ${banner ? adBanner(banner) : ''}

    <section class="section">
      <h3>Description</h3>
      <p>${esc(a.description)}</p>
    </section>

    ${a.changelog ? `<section class="section"><h3>What's new</h3><p>${esc(a.changelog)}</p></section>` : ''}

    ${rows.length ? `
    <section class="section">
      <h3>Details</h3>
      <dl class="info">
        ${rows.map(([k, v]) => `<div class="row"><dt>${esc(k)}</dt><dd class="${k === 'SHA-256' ? 'mono' : ''}">${esc(v)}</dd></div>`).join('')}
      </dl>
    </section>` : ''}`;
  hookImages();
}

/* ---------- Views: temp mail (UI ready, provider not connected) ---------- */
const EXPIRY_OPTIONS = [[600, '10 min'], [3600, '1 hour'], [86400, '24 hours']];
let tmTimer = null;

function currentAddress() {
  const top = state.tm.history[0];
  if (!top) return null;
  if (top.expiresAt && top.expiresAt <= Date.now()) return null;
  return top;
}

function formatLeft(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function startTmTimer() {
  clearInterval(tmTimer);
  const el = $('#tm-left');
  const cur = currentAddress();
  if (!el || !cur?.expiresAt) return;
  const tick = () => {
    const left = cur.expiresAt - Date.now();
    if (left <= 0) {
      el.textContent = 'Expired';
      clearInterval(tmTimer);
      return;
    }
    el.textContent = formatLeft(left);
  };
  tick();
  tmTimer = setInterval(tick, 1000);
}

function renderTempMail() {
  setTab('temp-mail');
  if ($('#chips')) $('#chips').innerHTML = '';
  const cur = currentAddress();
  const enabled = TempMail.enabled;
  const history = state.tm.history.filter((h) => h !== cur);

  $('#view').innerHTML = `
    <section class="tm-hero">
      <div class="tm-icon">${I.mail}</div>
      <span class="badge">${enabled ? 'Active' : 'Coming soon'}</span>
      <h2>Temporary Email</h2>
      <p>Disposable email addresses. Choose a service below to create one in your browser.</p>
    </section>

    ${enabled ? `
    <div class="tm-expiry">
      <span>Provider</span>
      <div class="seg" role="radiogroup" aria-label="Mail provider">
        \${Object.entries(PROVIDERS).map(([k, v]) => \`
          <button class="seg-btn \${state.tm.provider === k ? 'on' : ''}" data-provider="\${k}" role="radio" aria-checked="\${state.tm.provider === k}">\${esc(v.name)}</button>\`).join('')}
      </div>
    </div>

    ` : ''}
    <div class="tm-expiry">
      <span>Expires in</span>
      <div class="seg" role="radiogroup" aria-label="Address lifetime">
        ${EXPIRY_OPTIONS.map(([s, label]) => `
          <button class="seg-btn ${state.tm.expiry === s ? 'on' : ''}" data-expiry="${s}" role="radio" aria-checked="${state.tm.expiry === s}">${label}</button>`).join('')}
      </div>
    </div>

    <div class="tm-address">
      <span class="tm-addr-text">${cur ? esc(cur.address) : 'No address yet'}</span>
      ${cur ? `<button class="icon-btn" data-copy="${esc(cur.address)}" aria-label="Copy address">${I.copy}</button>` : ''}
    </div>
    ${cur?.expiresAt ? `<p class="tm-timer">Time left: <span id="tm-left"></span></p>` : ''}

    <div class="tm-actions">
      <button class="tm-btn" data-action="create" ${enabled ? '' : 'disabled'}>Create</button>
      <button class="tm-btn" data-action="refresh" ${enabled && cur ? '' : 'disabled'}>Refresh</button>
      <button class="tm-btn" data-action="delete" ${enabled && cur ? '' : 'disabled'}>Delete</button>
    </div>

    ${history.length ? `
    <section class="section">
      <h3>Previous addresses</h3>
      <ul class="tm-history">
        ${history.map((h, i) => `
          <li>
            <div class="h-main">
              <span class="h-addr">${esc(h.address)}</span>
              <span class="h-date">${esc(providerOf(h).name)} · ${esc(relDate(h.createdAt ? new Date(h.createdAt).toISOString() : ''))}</span>
            </div>
            <button class="icon-btn" data-copy="${esc(h.address)}" aria-label="Copy">${I.copy}</button>
            <button class="icon-btn" data-tm-remove="${i}" aria-label="Remove from history">${I.trash}</button>
          </li>`).join('')}
      </ul>
    </section>` : ''}

    <section class="tm-inbox" id="tm-inbox">
      ${cur ? '<p class="tm-empty">Loading inbox…</p>' : '<div class="icon">📭</div><p class="tm-empty">Create an address to see your inbox here.</p>'}
    </section>
    ${!enabled || state.tm.failed ? `
    <section class="section">
      <h3>Temporary email</h3>
      <p>Inside Telegram, the mail services cannot be reached from this app. Open any service below in your browser to create an address.</p>
    </section>` : ''}
    <section class="section">
      <h3>Open a service in your browser</h3>
      <div class="sites">${TM_SITES.map(([name, url]) =>
        `<a class="site" data-ext href="${esc(url)}" rel="noopener"><span>${esc(name)}</span><span class="site-go">Open</span></a>`).join('')}</div>
    </section>`;

  startTmTimer();
  if (cur) loadInbox(cur);
}

/* ---------- Temp Mail actions ---------- */
/* Browser-based temp mail services (opened outside the Mini App) */
const TM_SITES = [
  ['mail.tm', 'https://mail.tm/'],
  ['temp-mail.org', 'https://temp-mail.org/'],
  ['1secmail', 'https://www.1secmail.com/'],
  ['Guerrilla Mail', 'https://www.guerrillamail.com/'],
  ['Maildrop', 'https://maildrop.cc/'],
  ['YOPmail', 'https://yopmail.com/'],
  ['10 Minute Mail', 'https://10minutemail.com/'],
  ['Mailinator', 'https://www.mailinator.com/'],
  ['EmailOnDeck', 'https://www.emailondeck.com/'],
  ['TempMailo', 'https://tempmailo.com/'],
  ['DropMail', 'https://dropmail.me/'],
  ['FakeMailGenerator', 'https://www.fakemailgenerator.com/'],
  ['TempInbox', 'https://tempinbox.com/'],
  ['Tempail', 'https://tempail.com/'],
  ['EmailFake', 'https://emailfake.com/'],
  ['Temp-Mail.io', 'https://temp-mail.io/'],
  ['Moakt', 'https://www.moakt.com/'],
  ['Mohmal', 'https://mohmal.com/'],
  ['Inboxes', 'https://inboxes.com/'],
];

let tmBusy = false;
let tmInboxTimer = null;

async function loadInbox(entry) {
  const box = $('#tm-inbox');
  if (!box) return;
  try {
    const msgs = await TempMail.listMessages(entry);
    if (!$('#tm-inbox')) return; // user navigated away
    if (!msgs.length) {
      box.innerHTML = '<div class="icon">📭</div><p class="tm-empty">No messages yet. Refresh in a moment.</p>';
      return;
    }
    box.innerHTML = `<ul class="tm-msgs">${msgs.map((m) => `
      <li>
        <button class="tm-msg" data-msg="${esc(m.id)}">
          <span class="tm-from">${esc(m.from?.name || m.from?.address || 'Unknown')}</span>
          <span class="tm-subj">${esc(m.subject || '(no subject)')}</span>
          <span class="tm-intro">${esc(m.intro || '')}</span>
        </button>
      </li>`).join('')}</ul>`;
  } catch (err) {
    if ($('#tm-inbox')) box.innerHTML = `<p class="tm-empty">Could not load the inbox.</p>`;
    console.error(err);
  }
}

async function openMessage(msgId) {
  const cur = currentAddress();
  if (!cur) return;
  try {
    const m = await TempMail.readMessage(cur, msgId);
    const body = (m.text || '').trim() || '(No text in this message)';
    openModal(`
      <div class="sheet-grip"></div>
      <div class="sheet-head"><h3 class="sheet-title">${esc(m.subject || '(no subject)')}</h3></div>
      <p class="tm-from">${esc(m.from?.address || '')}</p>
      <pre class="tm-body">${esc(body)}</pre>
      <button class="btn" data-close>Close</button>`);
  } catch (err) {
    toast('Could not open the message');
    console.error(err);
  }
}

async function tmAction(action) {
  if (tmBusy) return;
  tmBusy = true;
  try {
    const cur = currentAddress();
    if (action === 'create') {
      toast('Creating address…');
      const entry = await TempMail.createAddress(state.tm.expiry, state.tm.provider);
      state.tm.failed = false;
      state.tm.history = [entry, ...state.tm.history].slice(0, 20);
      store.set('anonbar:tm:history', state.tm.history);
      toast('New address created');
    } else if (action === 'refresh') {
      if (cur) await loadInbox(cur);
      toast('Refreshed');
      return;
    } else if (action === 'delete' && cur) {
      await TempMail.deleteAddress(cur).catch(() => {});
      state.tm.history = state.tm.history.filter((h) => h !== cur);
      store.set('anonbar:tm:history', state.tm.history);
      toast('Address deleted');
    }
  } catch (err) {
    state.tm.failed = true;
    toast('Could not connect to the mail service');
    console.error(err);
  } finally {
    tmBusy = false;
    renderTempMail();
  }
}

/* ---------- Routing ---------- */
function route() {
  closeModal();
  clearInterval(tmTimer);
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (tg?.BackButton) parts[0] === 'app' ? tg.BackButton.show() : tg.BackButton.hide();
  if (parts[0] === 'temp-mail') renderTempMail();
  else if (parts[0] === 'app' && parts[1]) renderDetail(decodeURIComponent(parts[1]));
  else renderList();
}

function render() {
  route();
  window.scrollTo(0, 0);
}

function toggleFav(id) {
  if (state.favs.has(id)) state.favs.delete(id);
  else state.favs.add(id);
  store.set('anonbar:favs', [...state.favs]);
  if (state.cat === FAV && !state.favs.size) state.cat = ALL;
  route();
}

/* ---------- Events ---------- */
document.addEventListener('click', (e) => {
  // Backdrop or close button closes the sheet
  if (e.target.id === 'modal' || e.target.closest('[data-close]')) { closeModal(); return; }

  // Favourite toggle (list star or detail button)
  const fav = e.target.closest('[data-fav]');
  if (fav) { e.preventDefault(); toggleFav(fav.dataset.fav); return; }

  // Share an app
  const share = e.target.closest('[data-share]');
  if (share) {
    const a = state.apps.find((x) => x.id === share.dataset.share);
    if (a) shareApp(a);
    return;
  }

  // Copy a text value
  const copy = e.target.closest('[data-copy]');
  if (copy) { copyText(copy.dataset.copy); return; }

  // Temp mail: create / refresh / delete
  const act = e.target.closest('[data-action]');
  if (act && !act.disabled) { tmAction(act.dataset.action); return; }

  // Temp mail: open one message
  const msg = e.target.closest('[data-msg]');
  if (msg) { openMessage(msg.dataset.msg); return; }

  // Temp mail: provider choice
  const prov = e.target.closest('[data-provider]');
  if (prov) {
    state.tm.provider = prov.dataset.provider;
    store.set('anonbar:tm:provider', state.tm.provider);
    renderTempMail();
    return;
  }

  // Temp mail: expiry choice
  const expiry = e.target.closest('[data-expiry]');
  if (expiry) {
    state.tm.expiry = Number(expiry.dataset.expiry);
    store.set('anonbar:tm:expiry', state.tm.expiry);
    renderTempMail();
    return;
  }

  // Temp mail: remove an address from local history only
  const rm = e.target.closest('[data-tm-remove]');
  if (rm) {
    const visible = state.tm.history.filter((h) => h !== currentAddress());
    const target = visible[Number(rm.dataset.tmRemove)];
    state.tm.history = state.tm.history.filter((h) => h !== target);
    store.set('anonbar:tm:history', state.tm.history);
    renderTempMail();
    return;
  }

  // External links (ads, sponsors) open outside the mini app
  const ext = e.target.closest('[data-ext]');
  if (ext) { e.preventDefault(); openOut(ext.href); return; }

  // APK download goes through the ad interstitial first
  const dl = e.target.closest('[data-dl]');
  if (dl) { e.preventDefault(); downloadWithAd(dl.href, dl.dataset.name || ''); return; }

  const chip = e.target.closest('[data-cat]');
  if (chip) { state.cat = chip.dataset.cat; renderList(); }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'sort') {
    state.sort = e.target.value;
    store.set('anonbar:sort', state.sort);
    renderList();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

window.addEventListener('hashchange', render);

// Fetch with a time limit, so a slow network cannot leave the page stuck
async function getJSON(url, ms = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function showError() {
  $('#view').innerHTML = `
    <div class="empty">
      <div class="big">⚠️</div>
      Could not load the catalogue. Check your connection and try again.
      <div class="retry"><button class="btn-ghost" id="retry">Try again</button></div>
    </div>`;
  $('#retry').onclick = () => { $('#view').innerHTML = skeletonHTML(); init(); };
}

function skeletonHTML() {
  return `<div class="skeleton" aria-hidden="true"><div class="sk-row"></div><div class="sk-row"></div><div class="sk-row"></div></div>`;
}

async function init() {
  // 1. Show the last catalogue we saw straight away, so the page opens instantly
  const cached = store.get('anonbar:catalogue', null);
  if (cached?.apps) {
    state.apps = cached.apps;
    state.ads = cached.ads ?? null;
    render();
  }

  // 2. Fetch fresh data in the background and update the view if it changed
  try {
    const [data, ads] = await Promise.all([
      getJSON('data/apps.json'),
      getJSON('data/ads.json').catch(() => null), // ads are optional
    ]);
    const apps = Array.isArray(data.apps) ? data.apps : [];
    const changed = JSON.stringify(apps) !== JSON.stringify(state.apps);
    state.apps = apps;
    state.ads = ads;
    store.set('anonbar:catalogue', { apps, ads });
    if (!cached || changed) render();
  } catch (err) {
    console.error(err);
    if (!cached?.apps) showError();
  }
}
init();
