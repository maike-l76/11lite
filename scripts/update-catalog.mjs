import { readFileSync, writeFileSync } from 'node:fs';

const FILE = 'data/apps.json';
const REQUIRED = ['id', 'name', 'version', 'description', 'downloadUrl'];
const ID_RE = /^[a-z0-9-]{2,50}$/;

function fail(msg) {
  console.error('❌ ' + msg);
  process.exit(1);
}

// Issue form-এ "render: json" থাকায় JSON একটি fenced block-এ আসে
const body = process.env.ISSUE_BODY || '';
const m = body.match(/```json\s*([\s\S]*?)```/i);
if (!m) fail('JSON block পাওয়া যায়নি');

let input;
try { input = JSON.parse(m[1]); } catch (e) { fail('JSON invalid: ' + e.message); }

const items = Array.isArray(input) ? input : [input];
const catalog = JSON.parse(readFileSync(FILE, 'utf8'));
const today = new Date().toISOString().slice(0, 10);

for (const app of items) {
  if (typeof app !== 'object' || app === null) fail('প্রতিটি আইটেম object হতে হবে');

  for (const k of REQUIRED) {
    if (typeof app[k] !== 'string' || !app[k].trim()) fail(`ফিল্ড মিসিং বা ফাঁকা: ${k}`);
  }
  if (!ID_RE.test(app.id)) fail(`id শুধু a-z, 0-9 ও "-" হতে পারে: ${app.id}`);
  if (app.name.length > 80) fail('নাম ৮০ অক্ষরের বেশি');
  if (app.description.length > 1000) fail('বিবরণ ১০০০ অক্ষরের বেশি');

  for (const k of ['downloadUrl', 'icon']) {
    if (!app[k]) continue;
    let u;
    try { u = new URL(app[k]); } catch { fail(`${k} বৈধ URL নয়`); }
    if (u.protocol !== 'https:') fail(`${k} অবশ্যই https হতে হবে`);
  }

  app.updatedAt = today;
  const i = catalog.apps.findIndex((a) => a.id === app.id);
  if (i >= 0) {
    catalog.apps[i] = { ...catalog.apps[i], ...app };
    console.log(`Updated: ${app.id}`);
  } else {
    catalog.apps.push(app);
    console.log(`Added: ${app.id}`);
  }
}

catalog.updatedAt = new Date().toISOString();
writeFileSync(FILE, JSON.stringify(catalog, null, 2) + '\n');
