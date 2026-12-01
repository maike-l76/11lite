import { readFileSync, writeFileSync, existsSync } from 'node:fs';

// একটানা long polling: Telegram থেকে মেসেজ আসামাত্র উত্তর পাঠায়।
// GitHub Actions job সর্বোচ্চ ~৬ ঘণ্টা চলে, তাই এই script ৩২০ মিনিট পর নিজে থেমে যায়;
// পরের run (queue-তে থাকা) নিজে থেকে শুরু হয়।

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) { console.error('TELEGRAM_BOT_TOKEN নেই'); process.exit(1); }

const API = `https://api.telegram.org/bot${TOKEN}`;
const APP_URL = process.env.APP_URL || 'https://maike-l76.github.io/11lite/';
const STATE_FILE = 'data/bot-state.json';
const RUN_MINUTES = 320;
const WELCOME = process.env.WELCOME_TEXT ||
  'Welcome to 11Lite! Tap the button below to browse and download Android apps.';

const state = existsSync(STATE_FILE)
  ? JSON.parse(readFileSync(STATE_FILE, 'utf8'))
  : { offset: 0 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

// webhook সেট থাকলে getUpdates কাজ করে না
const info = await call('getWebhookInfo');
if (info.url) {
  console.error(`Webhook সেট আছে (${info.url}); আগে deleteWebhook দরকার।`);
  process.exit(1);
}

const deadline = Date.now() + RUN_MINUTES * 60 * 1000;
console.log(`শুরু। offset=${state.offset}, ${RUN_MINUTES} মিনিট চলবে।`);

while (Date.now() < deadline) {
  let updates;
  try {
    updates = await call('getUpdates', {
      offset: state.offset,
      timeout: 50,
      limit: 100,
      allowed_updates: ['message'],
    });
  } catch (err) {
    console.error(err.message);
    await sleep(5000);
    continue;
  }

  for (const u of updates) {
    state.offset = Math.max(state.offset, u.update_id + 1);
    const msg = u.message;
    if (!msg || msg.chat?.type !== 'private') continue;
    try {
      await call('sendMessage', {
        chat_id: msg.chat.id,
        text: WELCOME,
        reply_markup: {
          inline_keyboard: [[{ text: '📲 Open Apps', web_app: { url: APP_URL } }]],
        },
      });
      console.log(`উত্তর পাঠানো হয়েছে: chat ${msg.chat.id}`);
    } catch (err) {
      console.error(`ব্যর্থ (chat ${msg.chat.id}): ${err.message}`);
    }
  }

  if (updates.length) {
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
  }
}

writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
console.log('সময় শেষ, run বন্ধ হচ্ছে।');
