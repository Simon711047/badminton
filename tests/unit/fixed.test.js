// 固定賽程：一開始就排好，打完往下推進，組合不變；整組對調和單人更換只動指定的場次。
import { describe, expect, it } from 'vitest';
import * as S from '../../src/lib/session.js';

const MIN = 60000;
const T0 = S.atTime('2026-01-10', '08:00');
const people = (n) => Array.from({ length: n }, (_, i) => ({ name: `p${i + 1}` }));
const make = (n, settings = {}) => {
  let s = { ...S.newSession({ courts: 2, total: 120, dur: 10, start: '08:00', ...settings }), date: '2026-01-10' };
  s = S.updateSettings(s, settings, T0);
  return S.addPlayers(s, people(n), T0);
};
const key = (m) => [[...m.a].sort().join(), [...m.b].sort().join()].sort().join('|');
const keys = (list) => list.map(key);
const four = (m) => [...m.a, ...m.b];
const finishAll = (s, now) => S.finishMatches(s, S.liveMatches(s).map((m) => m.id), now);

describe('固定賽程', () => {
  it('兩小時、兩面場地、每場 10 分鐘排 12 輪，打完就結束，組合從頭到尾不變', () => {
    let s = make(16);
    expect(S.roundList(s)).toHaveLength(12);
    const planned = keys(s.plan);
    s = S.startSession(s, T0);
    for (let i = 1; i <= 12; i++) s = finishAll(s, T0 + i * 10 * MIN);
    expect(keys(s.matches)).toEqual(planned);
    expect(s.plan).toEqual([]);
    expect(S.liveMatches(s)).toEqual([]);
  });

  it('每場打得比預計久，也是打完排好的場數', () => {
    let s = S.startSession(make(12), T0);
    for (let i = 1; i <= 12; i++) s = finishAll(s, T0 + i * 13 * MIN);
    expect(s.matches).toHaveLength(24);
    expect(s.plan).toEqual([]);
  });

  it('兩面場地先後打完：後面排好的場次不重排，每人總場數不變', () => {
    let s = S.startSession(make(9), T0);
    const total = (x) => [...S.gameCounts(x).values()].map((c) => c.total);
    const before = total(s);
    let t = T0;
    for (let i = 0; i < 40 && S.liveMatches(s).length; i++) {
      t += (3 + (i % 4) * 2) * MIN;
      const next = S.finishMatches(s, [S.liveMatches(s)[i % S.liveMatches(s).length].id], t);
      expect(S.liveMatches(next).flatMap(four).length).toBe(new Set(S.liveMatches(next).flatMap(four)).size);
      s = next;
    }
    expect(s.matches).toHaveLength(24);
    const after = total(s);
    expect(Math.max(...after) - Math.min(...after)).toBeLessThanOrEqual(Math.max(...before) - Math.min(...before) + 1);
  });

  it('打完的場次留在原本那一輪', () => {
    const s0 = make(12);
    const first = S.roundList(s0).map((r) => r.map((x) => key(x.match)));
    const s = finishAll(S.startSession(s0, T0), T0 + 10 * MIN);
    const now = S.roundList(s);
    expect(now.map((r) => r.map((x) => key(x.match)))).toEqual(first);
    expect(now.slice(0, 3).map((r) => r[0].state)).toEqual(['done', 'live', 'plan']);
  });

  it('有人先走：只換掉那個人，其他場次不動', () => {
    const s = S.startSession(make(14), T0);
    const gone = S.bench(s)[0].id;
    const next = S.setStatus(s, gone, { status: 'left' }, T0 + MIN);
    expect(next.plan).toHaveLength(s.plan.length);
    next.plan.forEach((m, i) => {
      expect(four(m)).not.toContain(gone);
      expect(new Set(four(m)).size).toBe(4);
      if (!four(s.plan[i]).includes(gone)) expect(key(m)).toBe(key(s.plan[i]));
      else expect(four(m).filter((id) => !four(s.plan[i]).includes(id))).toHaveLength(1);
    });
    expect(S.changedAhead(s, next)).toBe(s.plan.filter((m) => four(m).includes(gone)).length);
  });

  it('開打後有新的人加入：下一組不動，場數不變，新的人排得進去', () => {
    const s = S.startSession(make(12), T0);
    const next = S.addPlayers(s, [{ name: '新來的' }], T0 + MIN);
    const id = next.players.at(-1).id;
    expect(key(next.plan[0])).toBe(key(s.plan[0]));
    expect(next.plan).toHaveLength(s.plan.length);
    expect(next.plan.flatMap(four)).toContain(id);
  });

  it('開打後加時間只接在後面，減時間只從後面拿掉', () => {
    const s = S.startSession(make(12), T0);
    const more = S.updateSettings(s, { total: 140 }, T0 + MIN);
    expect(more.plan).toHaveLength(s.plan.length + 4);
    expect(keys(more.plan).slice(0, s.plan.length)).toEqual(keys(s.plan));
    const less = S.updateSettings(s, { total: 100 }, T0 + MIN);
    expect(keys(less.plan)).toEqual(keys(s.plan).slice(0, s.plan.length - 4));
  });

  it('打得比較快：提示還能打幾輪，加一輪只接在最後面，場次少的人先排', () => {
    let s = S.startSession(make(10), T0);
    expect(S.spareRounds(s, T0)).toBe(0);
    for (let i = 1; i <= 11; i++) s = finishAll(s, T0 + i * 8 * MIN);
    const now = T0 + 88 * MIN;
    expect(S.spareRounds(s, now)).toBe(2);
    const more = S.addRound(s, now);
    expect(S.roundList(more)).toHaveLength(13);
    expect(keys(more.plan).slice(0, s.plan.length)).toEqual(keys(s.plan));
    const counts = [...S.gameCounts(more).values()].map((c) => c.total);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    s = finishAll(s, now + 8 * MIN);
    expect(S.liveMatches(s)).toHaveLength(0);
    expect(S.liveMatches(S.addRound(s, now + 8 * MIN))).toHaveLength(2);
    expect(S.updateSettings(more, { total: 130 }, now).plan).toHaveLength(more.plan.length + 2);
  });

  it('換一個人只動那一場，連打時會提醒', () => {
    const s = S.startSession(make(16), T0);
    const out = s.plan[4].a[0];
    const options = S.swapOptions(s, { kind: 'plan', index: 4 }, out, T0);
    const busy = options.find((o) => four(s.plan[6]).includes(o.player.id) && !four(s.plan[4]).includes(o.player.id));
    expect(busy.warnings.join()).toContain('連打');
    const next = S.swapPlanned(s, 4, out, busy.player.id, T0);
    expect(keys(next.plan).filter((k, i) => k !== keys(s.plan)[i])).toHaveLength(1);
  });
});

describe('整組對調', () => {
  it('第一輪和第二輪各一組對調，其他場次不動，之後加人也保留', () => {
    const s = make(16);
    const next = S.swapGroups(s, { kind: 'plan', index: 1 }, 2, T0);
    const want = keys(s.plan);
    [want[1], want[2]] = [want[2], want[1]];
    expect(keys(next.plan)).toEqual(want);
    expect(next.plan.map((m) => [m.at, m.court])).toEqual(s.plan.map((m) => [m.at, m.court]));
    expect(keys(S.startSession(next, T0).matches)).toEqual(want.slice(0, 2));
  });

  it('對調後有人同時段兩場或連打，先列出來', () => {
    const s = make(8);
    const all = s.plan.flatMap((_, i) => S.groupOptions(s, { kind: 'plan', index: i }, T0));
    expect(all.some((o) => o.warnings.join().includes('同時段有兩場'))).toBe(true);
    const calm = make(16);
    const p = (i) => calm.players[i].id;
    const plan = calm.plan.map((m, i) => ({ ...m, a: [p((i % 4) * 4), p((i % 4) * 4 + 1)], b: [p((i % 4) * 4 + 2), p((i % 4) * 4 + 3)] }));
    const [first] = S.groupOptions({ ...calm, plan }, { kind: 'plan', index: 0 }, T0);
    expect(first.index).toBe(1);
    expect(first.warnings).toEqual([]);
    expect(S.groupOptions({ ...calm, plan }, { kind: 'plan', index: 0 }, T0)[1].warnings.join()).toContain('連打');
  });

  it('可以和正在打的那組對調，還在別面場地打的人不行', () => {
    const s = S.startSession(make(16), T0);
    const [m, other] = S.liveMatches(s);
    const target = { kind: 'live', matchId: m.id };
    const option = S.groupOptions(s, target, T0 + MIN).find((o) => !o.blocked);
    const next = S.swapGroups(s, target, option.index, T0 + MIN);
    expect(key(next.matches[0])).toBe(key(s.plan[option.index]));
    expect(key(next.plan[option.index])).toBe(key(m));
    expect(key(next.matches[1])).toBe(key(other));
    S.groupOptions(s, target, T0 + MIN).forEach((o) => expect(!!o.blocked).toBe(four(o.match).some((id) => four(other).includes(id))));
  });
});
