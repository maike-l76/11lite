const tg = window.Telegram?.WebApp;
const $ = (s) => document.querySelector(s);
const ALL = 'All';
const state = { apps: [], q: '', cat: ALL };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Only https URLs are allowed; anything else becomes '#'
const safeUrl = (u) => {
  try { return new URL(u).protocol === 'https:' ? new URL(u).href : '#'; }
  catch { return '#'; }
};

// Stable hue per app name, used for fallback icons
const hueOf = (s) => {
  let h = 0;
  for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
};

const ICON_CHEV = '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg>';
const ICON_DL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 21h16"/></svg>';
const ICON_BACK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="m15 6-6 6 6 6"/></svg>';
const ICON_WARN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4m0 4h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>';
const ICON_MAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>';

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
  const root = document.documentElement.style;
  const p = tg.themeParams || {};
  if (p.bg_color) root.setProperty('--bg', p.bg_color);
  if (p.text_color) root.setProperty('--fg', p.text_color);
  if (p.hint_color) root.setProperty('--muted', p.hint_color);
  if (p.secondary_bg_color) root.setProperty('--surface', p.secondary_bg_color);
  if (p.button_color) root.setProperty('--accent', p.button_color);
  // Match the Telegram header to the app background (Bot API 6.1+; ignored if unsupported)
  try { tg.setHeaderColor?.('bg_color'); tg.setBackgroundColor?.(p.bg_color ? p.bg_color : '#0b0d12'); } catch {}
  tg.BackButton.onClick(() => { location.hash = '#/'; });
}

function icon(a, cls = 'ic') {
  const h = hueOf(a.name || 'A');
  if (a.icon) {
    return `<img class="${cls}" src="${esc(safeUrl(a.icon))}" alt="" loading="lazy" data-fb="${esc((a.name || 'A')[0])}" data-h="${h}">`;
  }
  return `<span class="${cls} fallback" style="--h:${h}">${esc((a.name || 'A')[0])}</span>`;
}

// If an icon fails to load, show a coloured letter instead
function hookImages() {
  document.querySelectorAll('img.ic').forEach((img) => {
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

function categories() {
  const set = new Set(state.apps.map((a) => a.category).filter(Boolean));
  return [ALL, ...set];
}

function setTab(name) {
  document.querySelectorAll('.tab').forEach((t) =>
    t.classList.toggle('on', t.dataset.tab === name));
}

function renderList() {
  setTab('apps');
  $('#searchWrap').style.display = '';
  const q = state.q.trim().toLowerCase();
  const items = state.apps.filter((a) =>
    (state.cat === ALL || a.category === state.cat) &&
    (!q || `${a.name} ${a.description}`.toLowerCase().includes(q)));

  $('#count').textContent = `${state.apps.length} apps`;
  $('#chips').innerHTML = categories().map((c) =>
    `<button class="chip ${c === state.cat ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');

  $('#view').innerHTML = items.length
    ? `<div class="grid">${items.map((a) => `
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
          ${ICON_CHEV}
        </a>`).join('')}</div>`
    : `<div class="empty"><div class="big">🔎</div>No apps match your search.</div>`;
  hookImages();
}

function renderDetail(id) {
  setTab('apps');
  $('#searchWrap').style.display = '';
  const a = state.apps.find((x) => x.id === id);
  $('#chips').innerHTML = '';
  $('#count').textContent = '';
  if (!a) {
    $('#view').innerHTML = `<div class="empty"><div class="big">🤷</div>This app could not be found.</div>`;
    return;
  }

  const rows = [
    a.package && ['Package', a.package],
    a.updatedAt && ['Updated', a.updatedAt],
    a.minAndroid && ['Android', a.minAndroid + '+'],
    a.size && ['Size', a.size],
    a.sha256 && ['SHA-256', a.sha256],
  ].filter(Boolean);

  $('#view').innerHTML = `
    <a class="back" href="#/">${ICON_BACK} All apps</a>
    <section class="hero">
      ${icon(a, 'ic xl')}
      <div>
        <h2>${esc(a.name)}</h2>
        <p class="meta">${esc(a.category || '')}</p>
      </div>
      <div class="pills">
        <span class="tag v">v${esc(a.version)}</span>
        ${a.size ? `<span class="tag">${esc(a.size)}</span>` : ''}
        ${a.minAndroid ? `<span class="tag">Android ${esc(a.minAndroid)}+</span>` : ''}
      </div>
    </section>

    <a class="btn" data-dl href="${esc(safeUrl(a.downloadUrl))}" rel="noopener">${ICON_DL} Download APK</a>
    <p class="warn">${ICON_WARN}<span>To install, allow "Install unknown apps" for your browser or Telegram in Android Settings.</span></p>

    <section class="section">
      <h3>Description</h3>
      <p>${esc(a.description)}</p>
    </section>

    ${a.changelog ? `<section class="section"><h3>What's new</h3><p>${esc(a.changelog)}</p></section>` : ''}

    <section class="section">
      <h3>Details</h3>
      <dl class="info">
        ${rows.map(([k, v]) => `<div class="row"><dt>${esc(k)}</dt><dd class="${k === 'SHA-256' ? 'mono' : ''}">${esc(v)}</dd></div>`).join('')}
      </dl>
    </section>`;
  hookImages();
}

function renderTempMail() {
  setTab('temp-mail');
  $('#searchWrap').style.display = 'none';
  $('#chips').innerHTML = '';
  $('#count').textContent = '';
  $('#view').innerHTML = `
    <section class="tm-hero">
      <div class="tm-icon">${ICON_MAIL}</div>
      <span class="badge">Coming soon</span>
      <h2>Temporary Email</h2>
      <p>Create a disposable inbox in one tap, receive messages privately, and delete it when you are done.</p>
    </section>

    <div class="tm-address" aria-live="polite">
      <span>No address yet</span>
    </div>

    <div class="tm-actions">
      <button class="tm-btn" disabled data-action="create" aria-disabled="true">Create</button>
      <button class="tm-btn" disabled data-action="refresh" aria-disabled="true">Refresh</button>
      <button class="tm-btn" disabled data-action="delete" aria-disabled="true">Delete</button>
    </div>

    <section class="tm-inbox">
      <div class="icon">📭</div>
      Your inbox will appear here once this feature is launched.
    </section>`;
}

function render() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (tg) parts[0] === 'app' ? tg.BackButton.show() : tg.BackButton.hide();
  if (parts[0] === 'temp-mail') renderTempMail();
  else if (parts[0] === 'app' && parts[1]) renderDetail(decodeURIComponent(parts[1]));
  else renderList();
  window.scrollTo(0, 0);
}

// Download links open in the external browser when running inside Telegram
document.addEventListener('click', (e) => {
  const dl = e.target.closest('[data-dl]');
  if (dl && tg?.openLink) {
    e.preventDefault();
    tg.openLink(dl.href);
  }
  const chip = e.target.closest('[data-cat]');
  if (chip) { state.cat = chip.dataset.cat; renderList(); }
});

$('#search').addEventListener('input', (e) => { state.q = e.target.value; renderList(); });
window.addEventListener('hashchange', render);

async function init() {
  try {
    const res = await fetch('data/apps.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    state.apps = Array.isArray(data.apps) ? data.apps : [];
    render();
  } catch (err) {
    $('#view').innerHTML = `<div class="empty"><div class="big">⚠️</div>The catalogue could not be loaded. Please try again later.</div>`;
    console.error(err);
  }
}
init();
