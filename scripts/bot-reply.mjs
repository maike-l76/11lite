import { readFileSync, writeFileSync, existsSync } from 'node:fs';

// Continuous long polling: replies as soon as a message arrives.
// A GitHub Actions job runs up to ~6 hours, so this script stops itself
// after 320 minutes; the next queued run picks up from the saved offset.

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) { console.error('TELEGRAM_BOT_TOKEN is not set'); process.exit(1); }

const API = `https://api.telegram.org/bot${TOKEN}`;
const APP_URL = process.env.APP_URL || 'https://maike-l76.github.io/11lite/';
const STATE_FILE = 'data/bot-state.json';
const RUN_MINUTES = 320;
const WELCOME = process.env.WELCOME_TEXT || [
  '*Welcome to Anonbar* 👋',
  '',
  'Anonbar is a curated catalogue of lightweight Android apps, selected for speed, low data use and reliable performance.',
  '',
  'To get started, tap *Open Apps* below. You can browse the catalogue, compare versions and download the apps you need.',
].join('\n');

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

// getUpdates does not work while a webhook is set
const info = await call('getWebhookInfo');
if (info.url) {
  console.error(`A webhook is set (${info.url}); call deleteWebhook first.`);
  process.exit(1);
}

const deadline = Date.now() + RUN_MINUTES * 60 * 1000;
console.log(`Started. offset=${state.offset}, running for ${RUN_MINUTES} minutes.`);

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
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📲 Open Apps', web_app: { url: APP_URL } }],
            [{ text: '✉️ Temp Mail', web_app: { url: APP_URL + '#/temp-mail' } }],
          ],
        },
      });
      console.log(`Reply sent to chat ${msg.chat.id}`);
    } catch (err) {
      console.error(`Failed (chat ${msg.chat.id}): ${err.message}`);
    }
  }

  if (updates.length) {
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
  }
}

writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
console.log('Time limit reached, stopping this run.');
