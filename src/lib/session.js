// 球局狀態的所有變更。每個函式都回傳新的 session，不修改傳入的物件。
import { buildPlan, DEFAULT_LEVEL, Ledger, playersOf, resolveMatch } from './scheduler.js';

const MIN = 60000;

export const newId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, 'x').replace(/\//g, 'y');
};

const pad = (n) => String(n).padStart(2, '0');
export const today = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const clock = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const atTime = (date, hhmm) => {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, m).getTime();
};

export const DEFAULT_SETTINGS = { courts: 2, start: '08:00', total: 120, dur: 10, late: 'fair' };

export const newSession = (settings) => ({
  v: 1,
  date: today(),
  startedAt: null,
  settings: { ...DEFAULT_SETTINGS, ...settings },
  players: [],
  matches: [],
  plan: [],
  pace: 0,
  shareId: null,
});

export const beginOf = (s) => s.startedAt ?? atTime(s.date, s.settings.start);
export const endOf = (s) => beginOf(s) + s.settings.total * MIN;
export const liveMatches = (s) => s.matches.filter((m) => m.endedAt == null).sort((x, y) => x.court - y.court);
export const findPlayer = (s, id) => s.players.find((p) => p.id === id);

/** 球局裡的「幾點」換成時間；比開始時間早就當作隔天（跨午夜的場）。 */
export function timeInSession(s, hhmm) {
  const t = atTime(today(new Date(beginOf(s))), hhmm);
  return t < beginOf(s) - 6 * 60 * MIN ? t + 24 * 60 * MIN : t;
}

// ---- 預排 ----

function replan(s, now, keep) {
  const at = s.startedAt ? now : beginOf(s);
  return buildPlan(s, { now: at, begin: beginOf(s), end: endOf(s), keep });
}

// keepNext：保留接下來幾組。手動調整過的一律保留。
export function refresh(s, now, keepNext = 0) {
  const keep = s.plan.map((_, i) => i).filter((i) => i < keepNext || s.plan[i].pinned);
  return { ...s, plan: replan(s, now, keep).plan };
}

// 換場後盡量維持原本公布的順序；如果重排後面的場次會更公平、更少重複，就只保留下一組。
function settle(s, now) {
  const all = replan(s, now, s.plan.map((_, i) => i));
  const pinned = s.plan.map((_, i) => i).filter((i) => i < 1 || s.plan[i].pinned);
  const fresh = replan(s, now, pinned);
  return { ...s, plan: fresh.score < all.score - 5 ? fresh.plan : all.plan };
}

export const reshuffle = (s, now) => ({ ...s, plan: replan(s, now, []).plan });

// ---- 名單 ----

export const cleanName = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').slice(0, 12);
export const nameTaken = (list, name, exceptId) => list.some((p) => p.name === name && p.id !== exceptId);

export const toRosterPlayer = ({ name, type = 'dropin', level = null, id: libId = null }) => ({
  id: newId(),
  libId,
  name,
  type,
  level,
  paid: type === 'rent',
  status: 'here',
  eta: null,
  leaveAt: null,
  arrivedAt: null,
  credit: 0,
});

// 開打後名單變動時，已公布的下一組不動。
const steady = (s) => (s.startedAt ? 1 : 0);

export function addPlayers(s, people, now) {
  const players = [...s.players];
  people.forEach((p) => {
    if (p.name && !nameTaken(players, p.name)) {
      players.push({ ...toRosterPlayer(p), arrivedAt: s.startedAt ? now : null });
    }
  });
  return refresh({ ...s, players }, now, steady(s));
}

export const hasPlayed = (s, id) => s.matches.some((m) => playersOf(m).includes(id));

export function removePlayer(s, id, now) {
  if (hasPlayed(s, id)) return setStatus(s, id, { status: 'left' }, now);
  return refresh({ ...s, players: s.players.filter((p) => p.id !== id) }, now, steady(s));
}

export function updatePlayer(s, id, patch, now) {
  const next = { ...s, players: s.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
  return 'level' in patch ? refresh(next, now, steady(s)) : next;
}

/**
 * 改變在場狀態：here 在場、late 會晚到、break 暫停、left 不來或先走。
 * 正在場上的人離開時，由等候的人替補；沒有人可替補就先空下那面場地。
 */
export function setStatus(s, id, patch, now) {
  const before = findPlayer(s, id);
  const arriving = patch.status === 'here' && before.status !== 'here';
  const clean = {
    ...patch,
    ...(patch.status && patch.status !== 'late' ? { eta: null } : {}),
    ...(arriving ? { arrivedAt: s.startedAt ? now : null } : {}),
  };
  let next = { ...s, players: s.players.map((p) => (p.id === id ? { ...p, ...clean } : p)) };
  const match = liveMatches(s).find((m) => playersOf(m).includes(id));
  if (match && patch.status && patch.status !== 'here') {
    const others = next.matches.filter((m) => m !== match);
    const kept = playersOf(match).filter((x) => x !== id);
    const busy = new Set(others.filter((m) => m.endedAt == null).flatMap(playersOf));
    const pool = next.players.filter((p) => p.status === 'here' && !busy.has(p.id)).map((p) => p.id);
    const fixed = pool.length > kept.length ? resolveMatch(match, pool, Ledger.from({ ...next, matches: others }), pickOptions(next)) : null;
    next = { ...next, matches: fixed ? next.matches.map((m) => (m === match ? fixed : m)) : others };
  }
  return refresh(next, now, steady(s));
}

// 球員庫改了資料時，同步到今天名單裡的同一個人。繳費狀態不動。
export function syncFromLibrary(s, entry, now) {
  const p = s.players.find((x) => x.libId === entry.id);
  if (!p) return s;
  const name = nameTaken(s.players, entry.name, p.id) ? p.name : entry.name;
  return updatePlayer(s, p.id, { name, type: entry.type, ...(entry.level !== p.level ? { level: entry.level } : {}) }, now);
}

export function updateSettings(s, patch, now) {
  const next = { ...s, ...('date' in patch ? { date: patch.date } : {}), settings: { ...s.settings, ...patch } };
  delete next.settings.date;
  return refresh(next, now, steady(s));
}

// ---- 場上 ----

function pickOptions(s) {
  const levels = new Map(s.players.map((p) => [p.id, p.level || DEFAULT_LEVEL]));
  return { catchUp: s.settings.late === 'catchup', level: (id) => levels.get(id) };
}

// 目前真的能上場的人：在場，而且不在別的場地上。
export function bench(s) {
  const busy = new Set(liveMatches(s).flatMap(playersOf));
  return s.players.filter((p) => p.status === 'here' && !busy.has(p.id));
}

function sendOn(s, court, now) {
  const until = now + s.settings.dur * MIN;
  const pool = bench(s).filter((p) => p.leaveAt == null || p.leaveAt >= until).map((p) => p.id);
  const ledger = Ledger.from(s);
  s.matches.filter((m) => m.endedAt === now).forEach((m) => playersOf(m).forEach((id) => ledger.freed.add(id)));
  const match = pool.length >= 4 ? resolveMatch(s.plan[0], pool, ledger, pickOptions(s)) : null;
  if (!match) return s;
  const present = s.players.filter((p) => p.status === 'here');
  const share = 4 / Math.max(4, present.length);
  return {
    ...s,
    pace: s.pace + share,
    players: s.players.map((p) => (p.status === 'here' ? { ...p, credit: (p.credit || 0) + share } : p)),
    matches: [...s.matches, { id: newId(), court, a: match.a, b: match.b, startedAt: now, endedAt: null }],
    plan: s.plan.slice(1),
  };
}

export const idleCourts = (s) => {
  const used = new Set(liveMatches(s).map((m) => m.court));
  return Array.from({ length: s.settings.courts }, (_, i) => i + 1).filter((c) => !used.has(c));
};

export function startSession(s, now) {
  let next = { ...s, startedAt: now, date: today(new Date(now)) };
  idleCourts(next).forEach((c) => (next = sendOn(next, c, now)));
  return settle(next, now);
}

export const startCourt = (s, court, now) => settle(sendOn(s, court, now), now);

/** 某幾面場地打完。只動這幾面，其他場地不受影響。 */
export function finishMatches(s, ids, now) {
  const done = s.matches.filter((m) => ids.includes(m.id));
  let next = { ...s, matches: s.matches.map((m) => (ids.includes(m.id) ? { ...m, endedAt: now } : m)) };
  if (now < endOf(s)) {
    done.filter((m) => m.court <= s.settings.courts).forEach((m) => (next = sendOn(next, m.court, now)));
  }
  return settle(next, now);
}

// ---- 換人 ----

const flip = (x, y) => (id) => (id === x ? y : id === y ? x : id);

export function swapLive(s, x, y, now) {
  const f = flip(x, y);
  const matches = s.matches.map((m) => (m.endedAt == null ? { ...m, a: m.a.map(f), b: m.b.map(f) } : m));
  return settle({ ...s, matches }, now);
}

export function swapPlanned(s, index, x, y, now) {
  const f = flip(x, y);
  const plan = s.plan.map((m, i) => (i === index ? { ...m, a: m.a.map(f), b: m.b.map(f), pinned: true } : m));
  return refresh({ ...s, plan }, now, index + 1);
}

export function swapOptions(s, target, id) {
  const match = target.kind === 'live' ? s.matches.find((m) => m.id === target.matchId) : s.plan[target.index];
  if (!match) return [];
  const partner = [match.a, match.b].find((t) => t.includes(id))?.find((x) => x !== id);
  const busy = new Map(liveMatches(s).flatMap((m) => playersOf(m).map((x) => [x, m.court])));
  return s.players
    .filter((p) => p.id !== id && p.id !== partner)
    .filter((p) => (target.kind === 'live' ? p.status === 'here' : p.status === 'here' || p.status === 'late'))
    .map((p) => ({ player: p, court: busy.get(p.id) ?? null, same: playersOf(match).includes(p.id) }));
}

// ---- 統計 ----

export function gameCounts(s) {
  const counts = new Map(s.players.map((p) => [p.id, { done: 0, live: 0, planned: 0 }]));
  const add = (m, key) => playersOf(m).forEach((id) => counts.get(id) && counts.get(id)[key]++);
  s.matches.forEach((m) => add(m, m.endedAt == null ? 'live' : 'done'));
  s.plan.forEach((m) => add(m, 'planned'));
  counts.forEach((c) => (c.total = c.done + c.live + c.planned));
  return counts;
}

export function waitMinutes(s, id, now) {
  if (!s.startedAt) return 0;
  const p = findPlayer(s, id);
  const last = s.matches.reduce((t, m) => (m.endedAt && playersOf(m).includes(id) ? Math.max(t, m.endedAt) : t), 0);
  return Math.max(0, Math.floor((now - Math.max(last, p?.arrivedAt || 0, s.startedAt)) / MIN));
}

// 人多場地少時本來就要等比較久，所以門檻跟著人數調整。
export function longWait(s) {
  const here = s.players.filter((p) => p.status === 'here').length;
  const usual = here / (4 * s.settings.courts) - 1;
  return Math.ceil(Math.max(2, usual * 1.5) * s.settings.dur);
}

// ---- 對外分享。繳費、長租、程度都不放進去。----

export function publicView(s) {
  const pick = ({ a, b, court }) => ({ a, b, court });
  const shown = new Set([...s.matches, ...s.plan].flatMap(playersOf));
  bench(s).forEach((p) => shown.add(p.id));
  return {
    date: s.date,
    startedAt: s.startedAt,
    names: Object.fromEntries(s.players.filter((p) => shown.has(p.id)).map((p) => [p.id, p.name])),
    matches: s.matches.map((m) => ({ ...pick(m), startedAt: m.startedAt, endedAt: m.endedAt })),
    plan: s.plan.map((m) => ({ ...pick(m), at: m.at })),
    waiting: bench(s).map((p) => p.id),
  };
}

export function lineText(s, link) {
  const n = (id) => findPlayer(s, id)?.name || '（已移除）';
  const row = (m, at, mark = '') => `${clock(at)} 場地${m.court}：${m.a.map(n).join('、')} vs ${m.b.map(n).join('、')}${mark}`;
  const lines = [`🏸 羽球賽程 ${s.date}`];
  const done = s.matches.filter((m) => m.endedAt != null);
  if (done.length) lines.push('', '【已打完】', ...done.map((m) => row(m, m.startedAt, ' ✅')));
  const live = liveMatches(s);
  if (live.length) lines.push('', '【正在打】', ...live.map((m) => row(m, m.startedAt)));
  if (s.plan.length) lines.push('', '【接下來（時間為預估）】', ...s.plan.map((m) => row(m, m.at)));
  if (link) lines.push('', `線上賽程：${link}`);
  return lines.join('\n');
}
