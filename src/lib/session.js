// 球局狀態的所有變更。每個函式都回傳新的 session，不修改傳入的物件。
import { buildPlan, canPlay, DEFAULT_LEVEL, Ledger, pairKey, playersOf, resolveMatch } from './scheduler.js';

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
//
// 開打前：名單或設定一有變動就整份重排，手動調整過的保留。
// 開打後：賽程固定，打完一場就往下推進。有人不能上時只換掉那個人；
//         有新的人加入時，才重排還沒開打的部分，下一組不動。

const durOf = (s) => s.settings.dur * MIN;
export const roundsOf = (s) => Math.floor(s.settings.total / s.settings.dur);

// 各場地下一次空出來的時間（預估）
const nextFree = (s, now) =>
  Array.from({ length: s.settings.courts }, (_, i) => {
    const m = liveMatches(s).find((x) => x.court === i + 1);
    return { court: i + 1, free: m ? Math.max(m.startedAt + durOf(s), now) : now };
  });

function build(s, now, keep, limit = Infinity, fixed = false) {
  const begin = beginOf(s);
  if (!s.startedAt) return buildPlan(s, { now: begin, begin, end: begin + roundsOf(s) * durOf(s), keep }).plan;
  if (limit <= 0) return [];
  const free = Math.max(...nextFree(s, now).map((c) => c.free));
  const end = free + Math.ceil(limit / s.settings.courts) * durOf(s);
  return buildPlan(s, { now, begin, end, keep, limit, fixed }).plan;
}

// 只更新預估的時間和場地，組合不變。
function retime(s, now) {
  if (!s.startedAt) return s;
  const courts = nextFree(s, now);
  const until = new Map(liveMatches(s).flatMap((m) => playersOf(m).map((id) => [id, Math.max(m.startedAt + durOf(s), now)])));
  const plan = s.plan.map((m) => {
    const c = courts.sort((x, y) => x.free - y.free || x.court - y.court)[0];
    const at = Math.max(c.free, ...playersOf(m).map((id) => until.get(id) || 0));
    c.free = at + durOf(s);
    playersOf(m).forEach((id) => until.set(id, c.free));
    return { ...m, court: c.court, at };
  });
  return { ...s, plan };
}

const pinned = (s) => s.plan.map((_, i) => i).filter((i) => s.plan[i].pinned);

// 還沒開打的部分重排。開打後下一組不動，場數維持原本排好的份量。
function rebuild(s, now, keep = [0, ...pinned(s)]) {
  if (!s.startedAt) return { ...s, plan: build(s, now, pinned(s)) };
  const left = Math.min(roundsOf(s) * s.settings.courts - s.matches.length, Math.floor((endOf(s) - now) / durOf(s)) * s.settings.courts);
  return retime({ ...s, plan: build(s, now, keep, Math.max(s.plan.length, left)) }, now);
}

export const reshuffle = (s, now) => (s.startedAt ? rebuild(s, now, []) : { ...s, plan: build(s, now, []) });

// 換一個人進某場的代價：越常當隊友或對手的越高。
function meetCost(ledger, m, out, into) {
  const mate = (m.a.includes(out) ? m.a : m.b).filter((id) => id !== out);
  const foes = m.a.includes(out) ? m.b : m.a;
  const count = (map, id) => (map.get(pairKey(into, id)) || 0) ** 2;
  return mate.reduce((t, id) => t + 2 * count(ledger.partner, id), 0) + foes.reduce((t, id) => t + count(ledger.opponent, id), 0);
}
const put = (m, x, y) => ({ ...m, a: m.a.map((id) => (id === x ? y : id)), b: m.b.map((id) => (id === x ? y : id)) });
const wholeLedger = (s) => {
  const ledger = Ledger.from(s);
  s.plan.forEach((m) => ledger.record(m));
  return ledger;
};
const cheapest = (list, cost) => list.map((x) => [cost(x), x]).sort((x, y) => x[0] - y[0])[0]?.[1];

// 有人不能上的場次，只換掉那個人，其他場次不動。人手不夠時才重排。
function repair(s, now) {
  let next = retime(s, now);
  for (let i = 0; i < next.plan.length; i++) {
    for (const id of playersOf(next.plan[i])) {
      const m = next.plan[i];
      const fits = (p) => p && canPlay(p, m.at, m.at + durOf(s));
      if (fits(findPlayer(next, id))) continue;
      const near = new Set(
        [...liveMatches(next).map((x) => ({ ...x, at: x.startedAt })), ...next.plan].filter((x) => x === m || Math.abs(x.at - m.at) < durOf(s)).flatMap(playersOf),
      );
      const counts = gameCounts(next);
      const ledger = wholeLedger(next);
      const sub = cheapest(
        next.players.filter((p) => fits(p) && !near.has(p.id)),
        (p) => 10 * counts.get(p.id).total + meetCost(ledger, m, id, p.id),
      );
      if (!sub) return rebuild(next, now);
      next = { ...next, plan: next.plan.map((x, k) => (k === i ? put(x, id, sub.id) : x)) };
    }
  }
  return retime(next, now);
}

// 名單變動後調整賽程。joined：這些人要排進來。
function adjust(s, now, joined = []) {
  if (!s.startedAt) return rebuild(s, now);
  const planned = new Set(s.plan.flatMap(playersOf));
  return joined.some((id) => !planned.has(id)) ? rebuild(s, now) : repair(s, now);
}

/** 兩個狀態之間，還沒開打的場次有幾場不一樣。 */
export function changedAhead(before, after) {
  const key = (m) => (m ? `${m.a}|${m.b}` : '');
  const n = Math.max(before.plan.length, after.plan.length);
  return Array.from({ length: n }, (_, i) => i).filter((i) => key(before.plan[i]) !== key(after.plan[i])).length;
}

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

export function addPlayers(s, people, now) {
  const players = [...s.players];
  people.forEach((p) => {
    if (p.name && !nameTaken(players, p.name)) {
      players.push({ ...toRosterPlayer(p), arrivedAt: s.startedAt ? now : null });
    }
  });
  return adjust({ ...s, players }, now, players.slice(s.players.length).map((p) => p.id));
}

export const hasPlayed = (s, id) => s.matches.some((m) => playersOf(m).includes(id));

export function removePlayer(s, id, now) {
  if (hasPlayed(s, id)) return setStatus(s, id, { status: 'left' }, now);
  return adjust({ ...s, players: s.players.filter((p) => p.id !== id) }, now);
}

export function updatePlayer(s, id, patch, now) {
  const next = { ...s, players: s.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
  return 'level' in patch && !s.startedAt ? rebuild(next, now) : next;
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
  const p = findPlayer(next, id);
  const coming = p.status === 'here' || (p.status === 'late' && p.eta != null);
  return adjust(next, now, coming ? [id] : []);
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
  if (!s.startedAt) return rebuild(next, now);
  if (!['courts', 'total', 'dur'].some((k) => k in patch)) return next;
  // 開打後改場地數或時間：已排好的照舊，多的接在後面，少的從最後面拿掉。
  // 使用者自己加的輪數也保留。
  const begun = s.matches.length;
  const half = begun % s.settings.courts;
  const slots = (x) =>
    Math.max(0, roundsOf(x) - Math.ceil(begun / s.settings.courts)) * x.settings.courts +
    (half ? Math.min(x.settings.courts, s.settings.courts - half) : 0);
  const left = Math.max(0, slots(next) + s.plan.length - slots(s));
  const plan = left > s.plan.length ? build(next, now, s.plan.map((_, i) => i), left, true) : s.plan.slice(0, left);
  return retime({ ...next, plan }, now);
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

// 替補後有人總場數差到 2 場以上時，在後面的場次把多的那位換成少的那位，直到差距拉近。
function even(s, match, plan, free) {
  let list = [match, ...plan];
  const all = s.players.filter((p) => p.status === 'here' && (p.arrivedAt == null || p.arrivedAt <= s.startedAt));
  for (let i = 0; i < s.players.length; i++) {
    const now = { ...s, plan: list };
    const counts = gameCounts(now);
    const total = (p) => counts.get(p.id).total;
    const ledger = wholeLedger(now);
    const swaps = all.flatMap((few) =>
      all.filter((many) => total(many) - total(few) >= 2).flatMap((many) =>
        list.flatMap((m, k) => {
          const ids = playersOf(m);
          const able = k === 0 ? free.has(few.id) : canPlay(few, m.at, m.at + durOf(s));
          if (!ids.includes(many.id) || ids.includes(few.id) || !able) return [];
          const close = list.slice(Math.max(0, k - s.settings.courts), k + s.settings.courts + 1).some((x) => playersOf(x).includes(few.id));
          return [{ k, few, many, cost: meetCost(ledger, m, many.id, few.id) + (close ? 4 : 0) - 20 * (total(many) - total(few)) }];
        }),
      ),
    );
    const best = cheapest(swaps, (x) => x.cost);
    if (!best) break;
    list = list.map((m, k) => (k === best.k ? put(m, best.many.id, best.few.id) : m));
  }
  return { match: list[0], plan: list.slice(1) };
}

// 這面場地接下來打哪一組。照賽程順序；有人還在別面場地打時，先看同一輪的另一組，
// 再不行就由等候的人先上，並把他之後的一場還給沒上到的人，兩人的場數都不變。
function takeNext(s, pool, now) {
  const free = new Set(pool);
  const turn = s.plan.slice(0, s.settings.courts).findIndex((m) => playersOf(m).every((id) => free.has(id)));
  if (turn >= 0) return { match: s.plan[turn], plan: s.plan.filter((_, i) => i !== turn) };
  let [match, ...plan] = s.plan;
  const missing = playersOf(match).filter((x) => !free.has(x));
  for (const id of missing) {
    const ledger = wholeLedger({ ...s, plan: [match, ...plan] });
    // 還給他的那一場：選兩人對調後重複最少的，盡量不要和他的其他場次連在一起。
    const counts = gameCounts({ ...s, plan: [match, ...plan] });
    const near = s.settings.courts;
    const nearby = (k) => plan.slice(Math.max(0, k - near), k + near + 1).filter((m) => playersOf(m).includes(id)).length + (k < near ? 1 : 0);
    const giveBack = (y) =>
      cheapest(
        plan.map((m, k) => k).filter((k) => {
          const m = plan[k];
          return playersOf(m).includes(y) && !playersOf(m).includes(id) && canPlay(findPlayer(s, id), m.at, m.at + durOf(s));
        }),
        (k) => meetCost(ledger, plan[k], y, id) + 4 * nearby(k),
      );
    const sub = cheapest(pool.filter((y) => !playersOf(match).includes(y)), (y) => {
      const k = giveBack(y);
      return meetCost(ledger, match, id, y) + (k === undefined ? 100 + 10 * counts.get(y).total : meetCost(ledger, plan[k], y, id));
    });
    if (!sub) return null;
    const k = giveBack(sub);
    match = put(match, id, sub);
    if (k !== undefined) plan = plan.map((m, i) => (i === k ? put(m, sub, id) : m));
  }
  if (missing.length) ({ match, plan } = even(s, match, plan, free));
  // 換過人的這一組重新分邊，選隊友和對手重複最少的分法。
  const [w, x, y, z] = playersOf(match);
  const ledger = wholeLedger({ ...s, plan });
  match = cheapest([match, { ...match, a: [w, y], b: [x, z] }, { ...match, a: [w, z], b: [x, y] }], (m) =>
    playersOf(m).reduce((t, id) => t + meetCost(ledger, m, id, id), 0),
  );
  return { match, plan };
}

function sendOn(s, court, now) {
  const until = now + durOf(s);
  const pool = bench(s).filter((p) => p.leaveAt == null || p.leaveAt >= until).map((p) => p.id);
  if (pool.length < 4) return s;
  const ledger = Ledger.from(s);
  s.matches.filter((m) => m.endedAt === now).forEach((m) => playersOf(m).forEach((id) => ledger.freed.add(id)));
  // 排好的都打完了還想加打，就從等候的人裡挑一組。
  const next = s.plan.length ? takeNext(s, pool, now) : { match: resolveMatch(null, pool, ledger, pickOptions(s)), plan: [] };
  if (!next) return s;
  const { match, plan } = next;
  const present = s.players.filter((p) => p.status === 'here');
  const share = 4 / Math.max(4, present.length);
  return {
    ...s,
    pace: s.pace + share,
    players: s.players.map((p) => (p.status === 'here' ? { ...p, credit: (p.credit || 0) + share } : p)),
    matches: [...s.matches, { id: newId(), court, a: match.a, b: match.b, startedAt: now, endedAt: null }],
    plan,
  };
}

export const idleCourts = (s) => {
  const used = new Set(liveMatches(s).map((m) => m.court));
  return Array.from({ length: s.settings.courts }, (_, i) => i + 1).filter((c) => !used.has(c));
};

export function startSession(s, now) {
  let next = repair({ ...s, startedAt: now, date: today(new Date(now)) }, now);
  idleCourts(next).forEach((c) => (next = sendOn(next, c, now)));
  return retime(next, now);
}

export const startCourt = (s, court, now) => retime(sendOn(s, court, now), now);

/** 某幾面場地打完，換賽程的下一組上場。只動這幾面，其他場地不受影響。stop：打完就收場，不換下一組。 */
export function finishMatches(s, ids, now, stop = false) {
  const done = s.matches.filter((m) => ids.includes(m.id));
  let next = { ...s, matches: s.matches.map((m) => (ids.includes(m.id) ? { ...m, endedAt: now } : m)) };
  done
    .filter((m) => !stop && m.court <= s.settings.courts)
    .forEach((m) => next.plan.length && (next = sendOn(next, m.court, now)));
  return retime(next, now);
}

/** 照目前進度，排好的都打完後，剩下的時間還夠打幾輪。 */
export function spareRounds(s, now) {
  if (!s.startedAt) return 0;
  const ends = [now, ...liveMatches(s).map((m) => Math.max(m.startedAt + durOf(s), now)), ...retime(s, now).plan.map((m) => m.at + durOf(s))];
  return Math.max(0, Math.floor((endOf(s) - Math.max(...ends)) / durOf(s)));
}

/** 在最後面多排一輪，前面排好的不動。有空著的場地就直接上場。 */
export function addRound(s, now) {
  const size = Math.max(1, Math.min(s.settings.courts, Math.floor(s.players.filter((p) => p.status === 'here').length / 4)));
  const more = size - ((s.matches.length + s.plan.length) % size);
  const keep = s.plan.map((_, i) => i);
  let next = { ...s, plan: build(s, now, keep, s.plan.length + more, true) };
  idleCourts(next).forEach((c) => next.plan.length && (next = sendOn(next, c, now)));
  return retime(next, now);
}

// ---- 換人 ----

const flip = (x, y) => (id) => (id === x ? y : id === y ? x : id);

export function swapLive(s, x, y, now) {
  const f = flip(x, y);
  const matches = s.matches.map((m) => (m.endedAt == null ? { ...m, a: m.a.map(f), b: m.b.map(f) } : m));
  return retime({ ...s, matches }, now);
}

// 只換指定的這一場，其他場次不動。
export function swapPlanned(s, index, x, y, now) {
  const f = flip(x, y);
  const plan = s.plan.map((m, i) => (i === index ? { ...m, a: m.a.map(f), b: m.b.map(f), pinned: true } : m));
  return retime({ ...s, plan }, now);
}

const groupOf = (s, target) => (target.kind === 'live' ? s.matches.find((m) => m.id === target.matchId) : s.plan[target.index]);

/** 兩組整組對調時段，其他場次不動。target 可以是正在打的或還沒開打的，index 是還沒開打的那一組。 */
function exchange(s, target, index, now) {
  const one = groupOf(s, target);
  const two = s.plan[index];
  const teams = ({ a, b }) => ({ a, b });
  return {
    ...s,
    matches: s.matches.map((m) => (target.kind === 'live' && m === one ? { ...m, ...teams(two), startedAt: now } : m)),
    plan: s.plan.map((m, i) => {
      if (i === index) return { ...m, ...teams(one), pinned: true };
      return target.kind === 'plan' && i === target.index ? { ...m, ...teams(two), pinned: true } : m;
    }),
  };
}
export const swapGroups = (s, target, index, now) => retime(exchange(s, target, index, now), now);

// 誰會同時段重複上場、連打，或排到時還不在場。
function clashes(s, now) {
  const dur = durOf(s);
  const list = [...liveMatches(s).map((m) => ({ ...m, at: Math.max(m.startedAt + dur, now) - dur })), ...s.plan];
  const found = new Set();
  list.forEach((m, i) => {
    playersOf(m).forEach((id) => {
      const p = findPlayer(s, id);
      if (i >= list.length - s.plan.length && p && !canPlay(p, m.at, m.at + dur)) found.add(`${id}|那時還不在場|${i}`);
      list.slice(i + 1).forEach((o, j) => {
        if (!playersOf(o).includes(id)) return;
        const gap = Math.abs(o.at - m.at);
        if (gap < dur * 0.9) found.add(`${id}|同時段有兩場|${i}-${j}`);
        else if (gap < dur * 1.5) found.add(`${id}|會連打兩場|${i}-${j}`);
      });
    });
  });
  return found;
}

/** 這樣換會多出哪些狀況，給使用者參考。 */
function warnings(s, after, now) {
  const before = clashes(s, now);
  const groups = new Map();
  [...clashes(after, now)].filter((x) => !before.has(x)).forEach((x) => {
    const [id, what] = x.split('|');
    groups.set(what, (groups.get(what) || new Set()).add(findPlayer(s, id)?.name));
  });
  return [...groups].map(([what, who]) => `${[...who].join('、')}${what}`);
}

/** 可以整組對調的場次。正在打的只能和四個人都能上場的組對調。 */
export function groupOptions(s, target, now) {
  if (!groupOf(s, target)) return [];
  const free = new Set(bench(s).map((p) => p.id));
  if (target.kind === 'live') playersOf(groupOf(s, target)).forEach((id) => free.add(id));
  return s.plan
    .map((match, index) => ({ match, index }))
    .filter(({ index }) => !(target.kind === 'plan' && index === target.index))
    .map(({ match, index }) => {
      const stuck = target.kind === 'live' ? playersOf(match).filter((id) => !free.has(id)) : [];
      return {
        match,
        index,
        blocked: stuck.length ? `${stuck.map((id) => findPlayer(s, id)?.name).join('、')}現在不能上場` : '',
        warnings: warnings(s, exchange(s, target, index, now), now),
      };
    });
}

// 換完以後，場數會不會差太多。
function uneven(s, out, into, inMatch) {
  if (inMatch.includes(into)) return [];
  const counts = gameCounts(s);
  const more = counts.get(into).total + 1;
  const fewest = Math.min(...s.players.filter((p) => p.status === 'here').map((p) => counts.get(p.id).total - (p.id === out ? 1 : 0)));
  return more - fewest >= 3 ? [`會比最少的人多 ${more - fewest} 場`] : [];
}

export function swapOptions(s, target, id, now = Date.now()) {
  const match = groupOf(s, target);
  if (!match) return [];
  const partner = [match.a, match.b].find((t) => t.includes(id))?.find((x) => x !== id);
  const busy = new Map(liveMatches(s).flatMap((m) => playersOf(m).map((x) => [x, m.court])));
  return s.players
    .filter((p) => p.id !== id && p.id !== partner)
    .filter((p) => (target.kind === 'live' ? p.status === 'here' : p.status === 'here' || p.status === 'late'))
    .map((p) => ({
      player: p,
      court: busy.get(p.id) ?? null,
      same: playersOf(match).includes(p.id),
      warnings: target.kind === 'plan' ? warnings(s, swapPlanned({ ...s, startedAt: null }, target.index, id, p.id), now).concat(uneven(s, id, p.id, playersOf(match))) : [],
    }));
}

// ---- 統計 ----

/** 剛上場的組合是不是臨時調整過（原本排的人還在別面場地打）。 */
export function stoodIn(before, after) {
  const key = (m) => `${m.a}|${m.b}`;
  const planned = new Set(before.plan.map(key));
  return before.plan.length > 0 && after.matches.slice(before.matches.length).some((m) => !planned.has(key(m)));
}

/** 整份賽程照順序分成一輪一輪：打完的、正在打的、還沒開打的。 */
export function roundList({ matches, plan }) {
  const all = [
    ...matches.map((match) => ({ match, state: match.endedAt == null ? 'live' : 'done', at: match.startedAt })),
    ...plan.map((match, index) => ({ match, state: 'plan', at: match.at, index })),
  ];
  const people = new Set(all.flatMap((x) => playersOf(x.match))).size;
  const size = Math.max(1, Math.min(Math.floor(people / 4), Math.max(1, ...all.map((x) => x.match.court))));
  return Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size));
}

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
  const row = ({ match: m, at, state }) =>
    `${clock(at)} 場地${m.court}：${m.a.map(n).join('、')} vs ${m.b.map(n).join('、')}${{ done: ' ✅', live: '（正在打）', plan: '' }[state]}`;
  const lines = [`🏸 羽球賽程 ${s.date}`];
  if (s.plan.length) lines.push('還沒打的時間為預估');
  roundList(s).forEach((round, i) => lines.push('', `【第 ${i + 1} 輪】`, ...round.map(row)));
  if (link) lines.push('', `線上賽程：${link}`);
  return lines.join('\n');
}
