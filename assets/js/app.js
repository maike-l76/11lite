const tg = window.Telegram?.WebApp;
const $ = (s) => document.querySelector(s);
const ALL = 'সব';
const state = { apps: [], q: '', cat: ALL };

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// শুধু https URL অনুমোদিত; অন্য কিছু হলে '#'
const safeUrl = (u) => {
  try { return new URL(u).protocol === 'https:' ? new URL(u).href : '#'; }
  catch { return '#'; }
};

if (tg) {
  tg.ready();
  tg.expand();
  const root = document.documentElement.style;
  const p = tg.themeParams || {};
  if (p.bg_color) root.setProperty('--bg', p.bg_color);
  if (p.text_color) root.setProperty('--fg', p.text_color);
  if (p.hint_color) root.setProperty('--muted', p.hint_color);
  if (p.secondary_bg_color) root.setProperty('--card', p.secondary_bg_color);
  if (p.button_color) root.setProperty('--accent', p.button_color);
  tg.BackButton.onClick(() => { location.hash = '#/'; });
}

function icon(a, cls = 'ic') {
  if (a.icon) return `<img class="${cls}" src="${esc(safeUrl(a.icon))}" alt="" loading="lazy" data-fb="${esc((a.name || 'A')[0])}">`;
  return `<span class="${cls} fallback">${esc((a.name || 'A')[0])}</span>`;
}

// icon লোড না হলে প্রথম অক্ষর দেখান
function hookImages() {
  document.querySelectorAll('img.ic').forEach((img) => {
    const fb = () => {
      const s = document.createElement('span');
      s.className = img.className + ' fallback';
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

function renderList() {
  const q = state.q.trim().toLowerCase();
  const items = state.apps.filter((a) =>
    (state.cat === ALL || a.category === state.cat) &&
    (!q || `${a.name} ${a.description}`.toLowerCase().includes(q)));

  $('#chips').innerHTML = categories().map((c) =>
    `<button class="chip ${c === state.cat ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');

  $('#view').innerHTML = items.length
    ? `<div class="grid">${items.map((a) => `
        <a class="card" href="#/app/${encodeURIComponent(a.id)}">
          ${icon(a)}
          <div>
            <h3>${esc(a.name)}</h3>
            <p>${esc(a.description)}</p>
            <small>v${esc(a.version)}${a.size ? ' · ' + esc(a.size) : ''}</small>
          </div>
        </a>`).join('')}</div>`
    : `<p class="empty">কোনো অ্যাপ পাওয়া যায়নি</p>`;
  hookImages();
}

function renderDetail(id) {
  const a = state.apps.find((x) => x.id === id);
  $('#chips').innerHTML = '';
  if (!a) { $('#view').innerHTML = `<p class="empty">অ্যাপটি পাওয়া যায়নি</p>`; return; }

  $('#view').innerHTML = `
    <a class="back" href="#/">← সব অ্যাপ</a>
    <section class="hero">
      ${icon(a, 'ic xl')}
      <div>
        <h2>${esc(a.name)}</h2>
        <p class="meta">v${esc(a.version)}${a.size ? ' · ' + esc(a.size) : ''}${a.minAndroid ? ' · Android ' + esc(a.minAndroid) + '+' : ''}</p>
      </div>
    </section>
    <a class="btn" data-dl href="${esc(safeUrl(a.downloadUrl))}" rel="noopener">⬇ ডাউনলোড (APK)</a>
    <p class="warn">ইনস্টল করতে Android Settings-এ "Unknown sources" অনুমতি লাগতে পারে।</p>
    <h3>বিবরণ</h3>
    <p>${esc(a.description)}</p>
    ${a.changelog ? `<h3>নতুন কী</h3><p>${esc(a.changelog)}</p>` : ''}
    <h3>তথ্য</h3>
    <dl class="info">
      <dt>প্যাকেজ</dt><dd>${esc(a.package || '—')}</dd>
      <dt>আপডেট</dt><dd>${esc(a.updatedAt || '—')}</dd>
      ${a.sha256 ? `<dt>SHA-256</dt><dd class="mono">${esc(a.sha256)}</dd>` : ''}
    </dl>`;
  hookImages();
}

function render() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (tg) parts[0] === 'app' ? tg.BackButton.show() : tg.BackButton.hide();
  if (parts[0] === 'app' && parts[1]) renderDetail(decodeURIComponent(parts[1]));
  else renderList();
}

// APK ডাউনলোড: Telegram-এর ভেতরে থাকলে বাইরের browser-এ খুলুন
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
    $('#view').innerHTML = `<p class="empty">Catalogue লোড করা যায়নি। পরে আবার চেষ্টা করুন।</p>`;
    console.error(err);
  }
}
init();
