// 排人演算法。純函式，不碰畫面也不碰資料庫。
//
// 以「一面場地的一場比賽」為單位：哪面場地打完，就只換那一面。
//
// 誰先上：每開一場，就把 4 個名額平均記給所有在場的人，這是「應得場次」。
//         應得場次減去已打場次，欠越多的人越優先；一樣時等越久越優先。
// 怎麼配：在優先的人裡，挑重複對手與重複隊友最少的 4 人和分隊方式，
//         真的要重複時，盡量隔一小時以上再碰到。
//         有填程度時，兩隊程度總和也會盡量接近。
//
// 預排（plan）會模擬到活動結束，試很多種排法後留下整體最好的一種。
// 開打後預排就固定下來，只往下推進；名單或設定變動時才調整還沒開打的部分（見 session.js）。

export const DEFAULT_LEVEL = 3;
export const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
export const playersOf = (m) => [...m.a, ...m.b];

const WEIGHT = { need: 20, wait: 2, opponent: 3, partner: 5, level: 2, soon: 12 };
const POOL = 11; // 一次最多考慮幾個人；11 取 4 再分 3 種隊伍，約一千種組合
const MIN = 60000;

const bump = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);

export class Ledger {
  constructor() {
    this.played = new Map();
    this.partner = new Map();
    this.opponent = new Map();
    this.last = new Map(); // 最後一次上場是第幾場
    this.met = new Map(); // 兩人最近一次當對手、當隊友是第幾場
    this.soon = 0; // 不到一小時又碰到的程度，累計整場球局
    this.streak = new Map(); // 連續上場幾場
    this.freed = new Set(); // 剛下場、還沒有錯過任何一場的人
    this.credit = new Map();
    this.pace = 0;
    this.count = 0;
  }

  static from(session) {
    const l = new Ledger();
    l.pace = session.pace || 0;
    session.players.forEach((p) => l.credit.set(p.id, p.credit || 0));
    session.matches.forEach((m) => l.record(m));
    return l;
  }

  clone() {
    const l = new Ledger();
    for (const k of ['played', 'partner', 'opponent', 'last', 'streak', 'credit', 'met']) l[k] = new Map(this[k]);
    l.freed = new Set(this.freed);
    l.pace = this.pace;
    l.count = this.count;
    l.soon = this.soon;
    return l;
  }

  // 兩人隔不到 hour 場又碰到時，越近數字越大（0 到 1）。
  recent(role, x, y, hour) {
    const at = this.met.get(role + pairKey(x, y));
    return at == null ? 0 : Math.max(0, 1 - (this.count + 1 - at) / hour);
  }

  record(m, hour = 0) {
    const pairs = [['隊友', ...m.a], ['隊友', ...m.b], ...m.a.flatMap((x) => m.b.map((y) => ['對手', x, y]))];
    if (hour) pairs.forEach((p) => (this.soon += this.recent(...p, hour)));
    this.count++;
    pairs.forEach(([role, x, y]) => this.met.set(role + pairKey(x, y), this.count));
    const ids = playersOf(m);
    ids.forEach((id) => {
      bump(this.played, id);
      this.streak.set(id, this.freed.has(id) ? (this.streak.get(id) || 0) + 1 : 1);
      this.last.set(id, this.count);
    });
    bump(this.partner, pairKey(...m.a));
    bump(this.partner, pairKey(...m.b));
    m.a.forEach((x) => m.b.forEach((y) => bump(this.opponent, pairKey(x, y))));
    this.freed = new Set();
  }

  // 新開一場時，在場的人各分到一份應得場次。
  share(presentIds) {
    const s = 4 / Math.max(4, presentIds.length);
    presentIds.forEach((id) => bump(this.credit, id, s));
    this.pace += s;
  }

  owed(id, catchUp) {
    return (catchUp ? this.pace : this.credit.get(id) || 0) - (this.played.get(id) || 0);
  }
}

const SPLITS = [
  [0, 1, 2, 3],
  [0, 2, 1, 3],
  [0, 3, 1, 2],
];

/** 從 pool 裡挑一場。人數不足 4 人時回傳 null。 */
export function pickMatch(pool, ledger, { catchUp = false, level = () => DEFAULT_LEVEL, rng = Math.random, noise = 0, hour = 12 } = {}) {
  if (pool.length < 4) return null;
  let ranked = pool
    .map((id) => {
      const owed = ledger.owed(id, catchUp);
      const wait = ledger.count - (ledger.last.get(id) ?? 0);
      // 補場次的人連打兩場後先休息一場，除非人手不夠。
      const tired = owed > 1 && ledger.freed.has(id) && (ledger.streak.get(id) || 0) >= 2;
      return { id, owed: tired ? owed - 100 : Math.min(owed, 2), wait: Math.min(wait, 8), r: rng() };
    })
    .sort((x, y) => y.owed - x.owed || y.wait - x.wait || x.r - y.r)
    .slice(0, POOL);

  const count = (map, x, y) => map.get(pairKey(x, y)) || 0;
  const n = ranked.length;
  const lv = ranked.map((p) => level(p.id));
  const soon = (role, x, y) => WEIGHT.soon * ledger.recent(role, x.id, y.id, hour);
  const opp = ranked.map((x) => ranked.map((y) => WEIGHT.opponent * (2 * count(ledger.opponent, x.id, y.id)) ** 1.5 + soon('對手', x, y)));
  const mate = ranked.map((x) => ranked.map((y) => WEIGHT.partner * (2 * count(ledger.partner, x.id, y.id)) ** 1.5 + soon('隊友', x, y)));
  const need = ranked.map((p) => -WEIGHT.need * p.owed - WEIGHT.wait * p.wait + noise * p.r);

  let best = null;
  let bestCost = Infinity;
  const q = [0, 0, 0, 0];
  for (q[0] = 0; q[0] < n - 3; q[0]++)
    for (q[1] = q[0] + 1; q[1] < n - 2; q[1]++)
      for (q[2] = q[1] + 1; q[2] < n - 1; q[2]++)
        for (q[3] = q[2] + 1; q[3] < n; q[3]++) {
          const base = need[q[0]] + need[q[1]] + need[q[2]] + need[q[3]];
          if (base >= bestCost) continue;
          for (const s of SPLITS) {
            const [i, j, k, l] = [q[s[0]], q[s[1]], q[s[2]], q[s[3]]];
            const gap = lv[i] + lv[j] - lv[k] - lv[l];
            const cost =
              base + mate[i][j] + mate[k][l] + opp[i][k] + opp[i][l] + opp[j][k] + opp[j][l] + WEIGHT.level * gap * gap;
            if (cost < bestCost) {
              bestCost = cost;
              best = [i, j, k, l];
            }
          }
        }
  const ids = best.map((i) => ranked[i].id);
  return { a: ids.slice(0, 2), b: ids.slice(2) };
}

const byNeed = (ledger, catchUp) => (x, y) =>
  ledger.owed(y, catchUp) - ledger.owed(x, catchUp) || (ledger.last.get(x) ?? 0) - (ledger.last.get(y) ?? 0);

/** 預排好的一組若有人不能上，只換掉那幾個人；缺太多人就整組重挑。 */
export function resolveMatch(entry, pool, ledger, options) {
  if (!entry) return pickMatch(pool, ledger, options);
  const ok = new Set(pool);
  const ids = playersOf(entry);
  const missing = ids.filter((id) => !ok.has(id));
  if (!missing.length) return entry;
  const bench = pool.filter((id) => !ids.includes(id)).sort(byNeed(ledger, options.catchUp));
  if (missing.length > 2 || bench.length < missing.length) return pickMatch(pool, ledger, options);
  const fill = (id) => (ok.has(id) ? id : bench.shift());
  return { ...entry, a: entry.a.map(fill), b: entry.b.map(fill) };
}

export const canPlay = (p, from, until) =>
  (p.status === 'here' || (p.status === 'late' && p.eta != null && p.eta <= from)) &&
  (p.leaveAt == null || until <= p.leaveAt);

const isPresent = (p, at) =>
  (p.status === 'here' || (p.status === 'late' && p.eta != null && p.eta <= at)) && (p.leaveAt == null || at < p.leaveAt);

function simulate(session, { now, begin, end, keep, limit, fixed, noise, rng }) {
  const { players, matches, settings, plan } = session;
  const dur = settings.dur * MIN;
  const catchUp = settings.late === 'catchup';
  const levels = new Map(players.map((p) => [p.id, p.level || DEFAULT_LEVEL]));
  const hour = Math.max(1, (settings.courts * 60) / settings.dur); // 一小時大約打幾場
  const options = { catchUp, level: (id) => levels.get(id), rng, noise, hour };
  const ledger = Ledger.from(session);
  const live = matches.filter((m) => m.endedAt == null);

  // 每面場地下一次空出來的時間
  const courts = Array.from({ length: settings.courts }, (_, i) => {
    const m = live.find((x) => x.court === i + 1);
    return { court: i + 1, free: m ? Math.max(m.startedAt + dur, now) : Math.max(begin, now), busy: m ? playersOf(m) : [] };
  });
  // 場地數調少時，超出的場地打完就不再排人
  live.filter((m) => m.court > settings.courts).forEach((m) => {
    courts.push({ court: m.court, free: Math.max(m.startedAt + dur, now), busy: playersOf(m), closing: true });
  });

  const out = [];
  const kept = new Set(keep);
  let guard = 0;
  while (guard++ < 400) {
    courts.sort((x, y) => x.free - y.free || x.court - y.court);
    const c = courts[0];
    if (!c || c.free >= end || out.length >= limit) break;
    if (c.closing) {
      c.busy.forEach((id) => ledger.freed.add(id));
      courts.shift();
      continue;
    }
    const at = c.free;
    c.busy.forEach((id) => ledger.freed.add(id));
    c.busy = [];
    const playing = new Set(courts.flatMap((x) => x.busy));
    const pool = players.filter((p) => canPlay(p, at, at + dur) && !playing.has(p.id)).map((p) => p.id);
    const present = players.filter((p) => isPresent(p, at)).map((p) => p.id);
    const entry = kept.has(out.length) ? plan[out.length] : null;
    // 手動指定的組合可以用到「另一面場地同時打完」的人；自動排的不會，免得要等別面場地。
    const soon = entry?.pinned
      ? players.filter((p) => canPlay(p, at, at + dur) && courts.some((x) => x.free <= at && x.busy.includes(p.id))).map((p) => p.id)
      : [];
    const usable = playersOf(entry || { a: [], b: [] }).some((id) => soon.includes(id)) ? [...pool, ...soon] : pool;
    const match = entry && fixed ? entry : usable.length >= 4 ? resolveMatch(entry, usable, ledger, options) : null;
    if (!match) {
      // 人不夠，等下一個時間點（別的場地打完，或有人到場）再看
      const later = [
        ...courts.slice(1).map((x) => x.free),
        ...players.filter((p) => p.status === 'late' && p.eta != null).map((p) => p.eta),
      ].filter((t) => t > at);
      if (!later.length) break;
      c.free = Math.min(...later);
      // 同時間時，讓正在打的場地先結束
      if (courts.slice(1).some((x) => x.busy.length && x.free === c.free)) c.free += 1;
      continue;
    }
    ledger.share(present);
    ledger.record(match, hour);
    out.push({ a: match.a, b: match.b, court: c.court, at, pinned: !!match.pinned });
    c.busy = playersOf(match);
    c.free = at + dur;
  }
  return { plan: out, ledger };
}

// 整份賽程的分數，越低越好。
function score({ ledger }, session) {
  const catchUp = session.settings.late === 'catchup';
  const ids = session.players.filter((p) => p.status === 'here' || p.status === 'late').map((p) => p.id);
  if (!ids.length) return 0;
  const owed = ids.map((id) => ledger.owed(id, catchUp));
  const spread = Math.max(...owed) - Math.min(...owed);
  let s = Math.max(0, spread - 1) * 60;
  ledger.opponent.forEach((n) => (s += 3 * (n - 1) ** 2 + (n > 2 ? 25 : 0)));
  ledger.partner.forEach((n) => (s += 6 * (n - 1) ** 2));
  return s + 8 * ledger.soon;
}

/**
 * 從現在排到活動結束。
 * @param budget  最多花幾毫秒找更好的排法（至少試 6 種）
 * @param limit 最多排幾場
 * @param fixed 保留的預排完全照舊，不檢查有沒有人不能上
 * @param keep  要保留的預排順位，例如 [0, 1] 表示前兩組不變；人已不在場時會自動改排
 */
export function buildPlan(session, { now, begin, end, keep = [], limit = Infinity, fixed = false, rng = Math.random, tries = 60, budget = 150 }) {
  let best = [];
  let bestScore = Infinity;
  const started = Date.now();
  for (let i = 0; i < tries && (i < 6 || Date.now() - started < budget); i++) {
    const run = simulate(session, { now, begin, end, keep, limit, fixed, rng, noise: i === 0 ? 0 : 6 });
    const s = score(run, session);
    if (s < bestScore) {
      bestScore = s;
      best = run.plan;
    }
    if (bestScore === 0) break;
  }
  return { plan: best, score: bestScore };
}
