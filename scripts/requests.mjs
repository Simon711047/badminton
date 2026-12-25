// 自動改版流程用：領取一筆修改需求，或把結果寫回 Firestore。
// 用法：node scripts/requests.mjs claim
//       node scripts/requests.mjs finish <id> <done|failed> <說明>
import { createSign } from 'node:crypto';
import { appendFileSync } from 'node:fs';

const DAILY_LIMIT = Number(process.env.DAILY_LIMIT || 5);
const STUCK_MS = 2 * 3600e3;
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const account = emulator ? { project_id: 'demo-badminton' } : JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
const base = `${emulator ? `http://${emulator}` : 'https://firestore.googleapis.com'}/v1/projects/${account.project_id}/databases/(default)/documents`;

async function accessToken() {
  if (emulator) return 'owner';
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const aud = 'https://oauth2.googleapis.com/token';
  const body = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({ iss: account.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud, iat: now, exp: now + 600 })}`;
  const assertion = `${body}.${createSign('RSA-SHA256').update(body).sign(account.private_key, 'base64url')}`;
  const res = await fetch(aud, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  if (!res.ok) throw new Error(`取得權杖失敗：HTTP ${res.status}`);
  return (await res.json()).access_token;
}
const token = await accessToken();

async function call(path, options = {}) {
  const res = await fetch(base + path, { ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Firestore 回應 HTTP ${res.status}`);
  return res.json();
}
const read = (doc) => {
  const out = { id: doc.name.split('/').pop(), updateTime: doc.updateTime };
  for (const [k, v] of Object.entries(doc.fields || {})) out[k] = 'integerValue' in v ? Number(v.integerValue) : Object.values(v)[0];
  return out;
};
// 帶上 updateTime 時，資料在讀取後被別人改過就不會寫入，避免同一筆被領兩次。
const patch = (id, data, updateTime) =>
  call(':commit', {
    method: 'POST',
    body: JSON.stringify({
      writes: [
        {
          update: {
            name: `projects/${account.project_id}/databases/(default)/documents/requests/${id}`,
            fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }])),
          },
          updateMask: { fieldPaths: Object.keys(data) },
          currentDocument: updateTime ? { updateTime } : { exists: true },
        },
      ],
    }),
  });
async function allRequests() {
  const list = [];
  let page = '';
  do {
    const res = await call(`/requests?pageSize=300${page && `&pageToken=${encodeURIComponent(page)}`}`);
    list.push(...(res?.documents || []).map(read));
    page = res?.nextPageToken || '';
  } while (page);
  return list;
}
// 送出後才被停用或收回權限的人，需求也不處理。
async function allowed(uid) {
  if (await call(`/admins/${encodeURIComponent(uid)}`)) return true;
  const doc = await call(`/members/${encodeURIComponent(uid)}`);
  const member = doc && read(doc);
  return !!member && member.status === 'approved' && member.canPropose === true;
}
const output = (key, value) => {
  if (!process.env.GITHUB_OUTPUT) return console.log(`${key}=${value}`);
  const mark = `END_${crypto.randomUUID()}`;
  appendFileSync(process.env.GITHUB_OUTPUT, `${key}<<${mark}\n${value}\n${mark}\n`);
};

const [command, id, status, ...rest] = process.argv.slice(2);
if (command === 'claim') {
  const now = Date.now();
  const list = await allRequests();
  for (const r of list) {
    if (r.status === 'working' && now - (r.startedAt || 0) > STUCK_MS) await patch(r.id, { status: 'failed', result: '處理中斷，請重新送出。' });
  }
  const today = list.filter((r) => now - (r.startedAt || 0) < 24 * 3600e3).length;
  if (today >= DAILY_LIMIT) {
    console.log(`24 小時內已處理 ${today} 筆，達到上限。`);
  } else {
    for (const r of list.filter((x) => x.status === 'new').sort((a, b) => a.createdAt - b.createdAt)) {
      if (!(await allowed(r.uid))) {
        await patch(r.id, { status: 'rejected', result: '這個帳號目前沒有提出修改的權限。' });
        continue;
      }
      await patch(r.id, { status: 'working', startedAt: now }, r.updateTime);
      output('id', r.id);
      output('text', r.text);
      break;
    }
  }
} else if (command === 'finish' && ['done', 'failed'].includes(status)) {
  await patch(id, { status, result: rest.filter(Boolean).join(' ').slice(0, 800), finishedAt: Date.now() });
} else {
  throw new Error('用法：claim 或 finish <id> <done|failed> <說明>');
}
