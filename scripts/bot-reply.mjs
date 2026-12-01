import { readFileSync, writeFileSync, existsSync } from 'node:fs';

// GitHub Actions থেকে চলে: নতুন Telegram মেসেজ পড়ে ব্যক্তিগত চ্যাটে স্বাগত বার্তা পাঠায়।
// Real-time নয়; schedule অনুযায়ী (প্রতি ৫ মিনিট, GitHub-এর দেরি সহ) উত্তর আসে।

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) { console.error('TELEGRAM_BOT_TOKEN নেই'); process.exit(1); }

const API = `https://api.telegram.org/bot${TOKEN}`;
const APP_URL = process.env.APP_URL || 'https://maike-l76.github.io/11lite/';
const STATE_FILE = 'data/bot-state.json';
const WELCOME = process.env.WELCOME_TEXT ||
  'স্বাগতম! 11Lite থেকে Android অ্যাপ ডাউনলোড করতে নিচের বোতামে চাপুন।';

const state = existsSync(STATE_FILE)
  ? JSON.parse(readFileSync(STATE_FILE, 'utf8'))
  : { offset: 0 };

async function call(method, body) {
  const res = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`${method}: ${json.description}`);
  return json.result;
}

// webhook সেট থাকলে getUpdates কাজ করে না, তাই আগে যাচাই
const info = await call('getWebhookInfo');
if (info.url) {
  console.error(`Webhook সেট আছে (${info.url}); getUpdates কাজ করবে না। আগে deleteWebhook চালান।`);
  process.exit(1);
}

const updates = await call('getUpdates', { offset: state.offset, timeout: 0, limit: 100 });
console.log(`নতুন আপডেট: ${updates.length}`);

for (const u of updates) {
  state.offset = Math.max(state.offset, u.update_id + 1);
  const msg = u.message;
  if (!msg || msg.chat?.type !== 'private') continue;
  try {
    await call('sendMessage', {
      chat_id: msg.chat.id,
      text: WELCOME,
      reply_markup: {
        inline_keyboard: [[{ text: '📲 Apps খুলুন', web_app: { url: APP_URL } }]],
      },
    });
    console.log(`উত্তর পাঠানো হয়েছে: chat ${msg.chat.id}`);
  } catch (err) {
    console.error(`ব্যর্থ (chat ${msg.chat.id}): ${err.message}`);
  }
}

writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
