import { describe, expect, it } from 'vitest';
import { Ledger, pickMatch, playersOf } from '../../src/lib/scheduler.js';
import * as S from '../../src/lib/session.js';
import { tokenNotice } from '../../src/lib/token.js';
import { isCurrent, placeOf, versionUrl } from '../../src/lib/versions.js';
import { exportBackup, mergeLibrary, parseImport } from '../../src/lib/backup.js';

const MIN = 60000;
const names = (n) => Array.from({ length: n }, (_, i) => ({ name: `球友${i + 1}` }));
const T0 = S.atTime('2026-01-10', '08:00');
const make = (n, settings = {}) => S.addPlayers({ ...S.newSession(settings), date: '2026-01-10' }, names(n), T0);
const id = (s, i) => s.players[i].id;
const totals = (s) => [...S.gameCounts(s).values()].map((c) => c.total);
const spread = (v) => Math.max(...v) - Math.min(...v);

function valid(s) {
  const live = S.liveMatches(s).flatMap(playersOf);
  expect(new Set(live).size).toBe(live.length);
  [...s.matches, ...s.plan].forEach((m) => expect(new Set(playersOf(m)).size).toBe(4));
  const dur = s.settings.dur * MIN;
  s.plan.forEach((m, i) =>
    s.plan.slice(i + 1).forEach((o) => {
      if (Math.abs(o.at - m.at) < dur) playersOf(o).forEach((x) => expect(playersOf(m)).not.toContain(x));
    }),
  );
}

// 每場時間長短不一，照先打完先換的方式打完整場。
function playOut(s, { jitter = () => 0, onTurn = (x) => x } = {}) {
  let now = s.startedAt ?? T0;
  if (!s.startedAt) s = S.startSession(s, now);
  for (let turn = 0; S.liveMatches(s).length && turn < 300; turn++) {
    const next = S.liveMatches(s)
      .map((m) => ({ m, t: Math.max(now, m.startedAt + (s.settings.dur + jitter(m)) * MIN) }))
      .sort((x, y) => x.t - y.t)[0];
    now = next.t;
    s = onTurn(S.finishMatches(s, [next.m.id], now), now, turn);
    valid(s);
  }
  return s;
}

describe('預排', () => {
  it.each([[4, 1, 60], [5, 1, 120], [7, 2, 120], [9, 2, 120], [10, 2, 120], [12, 2, 120], [14, 2, 120], [16, 3, 120], [18, 3, 180], [24, 4, 180], [40, 5, 120]])(
    '%i 人 %i 面 %i 分鐘：場次差距不超過 1',
    (n, courts, total) => {
      const s = make(n, { courts, total });
      valid(s);
      expect(s.plan.length).toBe(Math.min(courts, Math.floor(n / 4)) * (total / 10));
      expect(spread(totals(s))).toBeLessThanOrEqual(1);
    },
  );

  it.each([[12, 2, 120], [14, 2, 120], [16, 3, 120], [24, 4, 180]])('%i 人 %i 面 %i 分鐘：很少碰到同一對手', (n, courts, total) => {
    const l = new Ledger();
    make(n, { courts, total }).plan.forEach((m) => l.record(m));
    const met = [...l.opponent.values()];
    expect(Math.max(...met)).toBeLessThanOrEqual(3);
    expect(met.filter((x) => x === 3).length).toBeLessThanOrEqual(2);
    expect(Math.max(...l.partner.values())).toBeLessThanOrEqual(2);
  });

  it('不到 4 人不排，也不報錯', () => {
    expect(make(3).plan).toEqual([]);
    expect(make(0).plan).toEqual([]);
  });

  // 排法有隨機成分，單次結果會浮動，所以排 5 次取中間值。
  it('有填程度時，兩隊實力會接近', () => {
    const averages = Array.from({ length: 5 }, () => {
      let s = S.newSession({ courts: 2, total: 120 });
      s = S.addPlayers({ ...s, date: '2026-01-10' }, names(12).map((p, i) => ({ ...p, level: (i % 5) + 1 })), T0);
      const lv = new Map(s.players.map((p) => [p.id, p.level]));
      const gaps = s.plan.map((m) => Math.abs(lv.get(m.a[0]) + lv.get(m.a[1]) - lv.get(m.b[0]) - lv.get(m.b[1])));
      return gaps.reduce((x, y) => x + y, 0) / gaps.length;
    }).sort((x, y) => x - y);
    expect(averages[2]).toBeLessThan(1.5);
  });
});

describe('重複的時間間隔', () => {
  it('次數一樣時，挑最久沒搭檔的人當隊友', () => {
    const l = new Ledger();
    l.record({ a: ['a', 'b'], b: ['w', 'x'] });
    for (let i = 0; i < 12; i++) l.record({ a: [`${i}p`, `${i}q`], b: [`${i}r`, `${i}s`] });
    l.record({ a: ['a', 'c'], b: ['y', 'z'] });
    l.record({ a: ['a', 'd'], b: ['u', 'v'] });
    const m = pickMatch(['a', 'b', 'c', 'd'], l, { hour: 12 });
    expect([m.a, m.b].map((t) => [...t].sort().join(''))).toContain('ab');
  });

  it('隔一小時以上再碰到就不扣分', () => {
    const l = new Ledger();
    l.record({ a: ['a', 'b'], b: ['c', 'd'] });
    expect(l.recent('對手', 'a', 'c', 12)).toBeGreaterThan(0.9);
    expect(l.recent('隊友', 'a', 'c', 12)).toBe(0);
    for (let i = 0; i < 12; i++) l.record({ a: ['e', 'f'], b: ['g', 'h'] });
    expect(l.recent('對手', 'a', 'c', 12)).toBe(0);
  });
});

describe('各場地分開換場', () => {
  it('只換打完的那一面', () => {
    let s = S.startSession(make(12), T0);
    const [one, two] = S.liveMatches(s);
    s = S.finishMatches(s, [one.id], T0 + 7 * MIN);
    const live = S.liveMatches(s);
    expect(live.find((m) => m.court === 2)).toEqual(two);
    expect(live.find((m) => m.court === 1).id).not.toBe(one.id);
  });

  it('照預估順序打完時，公布的下一組不變', () => {
    let s = S.startSession(make(12), T0);
    const next = playersOf(s.plan[0]);
    s = S.finishMatches(s, [S.liveMatches(s)[0].id], T0 + 10 * MIN);
    expect(playersOf(S.liveMatches(s)[0])).toEqual(next);
  });

  // 比賽長短是隨機的，偶爾一次會差到 3 場，所以打 5 次看中位數。
  it.each([[9, 2], [12, 2], [14, 2], [18, 3]])('%i 人 %i 面，時間長短不一也公平', { timeout: 30000 }, (n, courts) => {
    const gaps = Array.from({ length: 5 }, () => {
      const s = playOut(make(n, { courts }), { jitter: (m) => (m.id.charCodeAt(0) % 9) - 3 });
      return spread([...S.gameCounts(s).values()].map((c) => c.done));
    }).sort();
    expect(gaps[2]).toBeLessThanOrEqual(2);
    expect(gaps[4]).toBeLessThanOrEqual(4);
  });
});

describe('遲到與臨時缺席', () => {
  const late = (s, k, hhmm) => S.setStatus(s, id(s, k), { status: 'late', eta: S.timeInSession(s, hhmm) }, T0);

  it('預計到場前不會排到，之後會', () => {
    const s = late(make(12), 0, '09:00');
    const mine = s.plan.filter((m) => playersOf(m).includes(id(s, 0)));
    expect(mine.length).toBeGreaterThan(0);
    mine.forEach((m) => expect(m.at).toBeGreaterThanOrEqual(S.timeInSession(s, '09:00')));
  });

  it('照在場時間排：遲到的人場次按比例較少', () => {
    const s = late(make(12, { late: 'fair' }), 0, '09:00');
    const t = totals(s);
    expect(t[0]).toBeGreaterThanOrEqual(3);
    expect(t[0]).toBeLessThanOrEqual(5);
    expect(spread(t.slice(1))).toBeLessThanOrEqual(1);
  });

  it('盡量補場次：遲到的人追到差 1 場內', () => {
    const s = late(make(12, { late: 'catchup' }), 0, '08:20');
    expect(spread(totals(s))).toBeLessThanOrEqual(1);
  });

  it('來得太晚補不完時，仍會比照在場時間排多打', () => {
    const run = (mode) => totals(late(make(12, { late: mode }), 0, '09:00'))[0];
    expect(run('catchup')).toBeGreaterThanOrEqual(run('fair'));
  });

  it('還沒報到的人不會真的被派上場', () => {
    let s = late(make(12), 0, '08:10');
    const target = id(s, 0);
    s = playOut(s);
    expect(S.hasPlayed(s, target)).toBe(false);
  });

  it('場上的人離開時由等候的人替補，其他人不動', () => {
    let s = S.startSession(make(12), T0);
    const m = S.liveMatches(s)[0];
    s = S.setStatus(s, m.a[0], { status: 'left' }, T0 + MIN);
    const after = S.liveMatches(s)[0];
    expect(after.a[1]).toBe(m.a[1]);
    expect(after.b).toEqual(m.b);
    expect(after.a[0]).not.toBe(m.a[0]);
    s.plan.forEach((p) => expect(playersOf(p)).not.toContain(m.a[0]));
    valid(s);
  });

  it('沒有人可替補時，空下那面場地；人回來可以再開', () => {
    let s = S.startSession(make(8), T0);
    const gone = S.liveMatches(s)[0].a[0];
    s = S.setStatus(s, gone, { status: 'break' }, T0 + MIN);
    expect(S.idleCourts(s)).toEqual([1]);
    s = S.setStatus(s, gone, { status: 'here' }, T0 + 5 * MIN);
    s = S.startCourt(s, 1, T0 + 5 * MIN);
    expect(S.liveMatches(s)).toHaveLength(2);
  });

  it('先走的人不會排到離開時間之後', () => {
    const s0 = make(12);
    const s = S.setStatus(s0, id(s0, 3), { leaveAt: S.timeInSession(s0, '09:00') }, T0);
    s.plan.filter((m) => playersOf(m).includes(id(s, 3))).forEach((m) => expect(m.at + 10 * MIN).toBeLessThanOrEqual(S.timeInSession(s, '09:00')));
  });

  it('中途隨機來去，場次紀錄不會消失', () => {
    let count = 0;
    playOut(make(13), {
      jitter: (m) => m.id.charCodeAt(1) % 5,
      onTurn: (s, now, turn) => {
        const done = s.matches.filter((m) => m.endedAt).length;
        expect(done).toBeGreaterThanOrEqual(count);
        count = done;
        const p = s.players[turn % s.players.length];
        return turn % 3 ? s : S.setStatus(s, p.id, { status: p.status === 'here' ? 'break' : 'here' }, now);
      },
    });
  });
});

describe('換人與設定', () => {
  it('場上可以和等候的人或另一面場地的人互換', () => {
    let s = S.startSession(make(12), T0);
    const [m1, m2] = S.liveMatches(s);
    s = S.swapLive(s, m1.a[0], m2.b[1], T0);
    expect(S.liveMatches(s)[0].a[0]).toBe(m2.b[1]);
    expect(S.liveMatches(s)[1].b[1]).toBe(m1.a[0]);
    valid(s);
  });

  it('手動調整的預排在名單變動後保留', () => {
    let s = make(12);
    const x = s.plan[2].a[0];
    const y = S.swapOptions(s, { kind: 'plan', index: 2 }, x).find((o) => !o.same).player.id;
    s = S.swapPlanned(s, 2, x, y, T0);
    const want = playersOf(s.plan[2]);
    s = S.addPlayers(s, [{ name: '新人' }], T0);
    expect(playersOf(s.plan[2])).toEqual(want);
  });

  it('減少場地時，打到一半的場地會打完再關', () => {
    let s = S.startSession(make(12), T0);
    s = S.updateSettings(s, { courts: 1 }, T0 + MIN);
    const two = S.liveMatches(s).find((m) => m.court === 2);
    s = S.finishMatches(s, [two.id], T0 + 10 * MIN);
    expect(S.liveMatches(s).map((m) => m.court)).toEqual([1]);
  });

  it('改名或改類別不影響繳費狀態', () => {
    const lib = { id: 'L1', name: '阿傑', type: 'rent', level: null };
    let s = S.addPlayers(S.newSession(), [lib], T0);
    expect(s.players[0].paid).toBe(true);
    s = S.updatePlayer(s, s.players[0].id, { paid: false }, T0);
    s = S.syncFromLibrary(s, { ...lib, name: '阿杰' }, T0);
    expect(s.players[0]).toMatchObject({ name: '阿杰', paid: false });
  });

  it('同名的人不會重複加入', () => {
    expect(S.addPlayers(make(2), [{ name: '球友1' }], T0).players).toHaveLength(2);
  });
});

describe('分享與備份', () => {
  it('公開內容不含繳費、類別與程度', () => {
    const text = JSON.stringify(S.publicView(S.startSession(make(9), T0)));
    ['paid', 'rent', 'dropin', 'level', 'credit'].forEach((w) => expect(text).not.toContain(w));
  });

  it('匯出再匯入，紀錄一致', () => {
    let s = S.startSession(make(10), T0);
    s = S.finishMatches(s, [S.liveMatches(s)[0].id], T0 + 9 * MIN);
    const out = parseImport(exportBackup([{ id: 'x', name: '球友1', type: 'rent', level: 4 }], s));
    expect(out.library[0]).toMatchObject({ name: '球友1', type: 'rent', level: 4 });
    expect(out.session.matches.map((m) => m.endedAt)).toEqual(s.matches.map((m) => m.endedAt));
    expect(out.session.players.map((p) => p.name)).toEqual(s.players.map((p) => p.name));
    valid(out.session);
  });

  it('讀得懂舊版小程式的備份', () => {
    const ids = Array.from({ length: 9 }, (_, i) => `p-${i + 1}`);
    const old = {
      playerCount: 9, courtCount: 2, totalMinutes: 60, adjustmentMode: 'A',
      playerNames: ids.map((x, i) => ({ id: x, name: `人${i}`, isFixed: i === 0, libraryType: 'rent', isPaid: i === 0 })),
      fixedLibrary: [{ id: 'lib-1', name: '人0', type: 'rent' }],
      rounds: [
        { roundIndex: 1, resting: ['p-9'], courts: [{ courtIndex: 1, teamA: ['p-1', 'p-2'], teamB: ['p-3', 'p-4'], isCompleted: true }, { courtIndex: 2, teamA: ['p-5', 'p-6'], teamB: ['p-7', 'p-8'], isCompleted: false }] },
      ],
    };
    const { library, session } = parseImport(JSON.stringify(old));
    expect(library).toHaveLength(1);
    expect(session.players[0]).toMatchObject({ name: '人0', type: 'rent', paid: true });
    expect(session.matches).toHaveLength(1);
    expect(session.settings).toMatchObject({ courts: 2, total: 60 });
  });

  it('讀得懂舊網頁「複製匯出球員庫」的內容', () => {
    const { library, session } = parseImport('[{"id":"lib-1","name":"教練","type":"rent"},{"id":"lib-3","name":"阿傑","type":"dropin"}]');
    expect(library.map((p) => [p.name, p.type])).toEqual([['教練', 'rent'], ['阿傑', 'dropin']]);
    expect(session).toBeNull();
  });

  it('貼上名字、合併時略過重複，壞檔案會報錯', () => {
    const { library } = parseImport('教練, 隊長、小婷\n小婷');
    expect(library.map((p) => p.name)).toEqual(['教練', '隊長', '小婷']);
    expect(mergeLibrary(library, library)).toHaveLength(3);
    expect(() => parseImport('{"a":')).toThrow();
    expect(() => parseImport('{"a":1}')).toThrow();
  });
});

describe('權杖到期提醒', () => {
  it('到期前 30 天起才提醒，沒有設定日期就不顯示', () => {
    const at = (d) => new Date(`${d}T12:00:00`).getTime();
    expect(tokenNotice('2027-12-25', at('2027-11-01'))).toBe('');
    expect(tokenNotice('2027-12-25', at('2027-12-20'))).toContain('再 5 天到期');
    expect(tokenNotice('2027-12-25', at('2027-12-25'))).toContain('已到期');
    expect(tokenNotice(undefined)).toBe('');
    expect(tokenNotice('abc')).toBe('');
  });
});

describe('版本切換', () => {
  it('網址和版本互相對得起來', () => {
    for (const root of ['/', '/badminton/']) {
      for (const v of [{ channel: 'stable', n: 4, latest: true }, { channel: 'stable', n: 2 }, { channel: 'beta', n: 9, latest: true }, { channel: 'beta', n: 3 }]) {
        const place = placeOf(versionUrl(root, v));
        expect(place).toEqual({ root, channel: v.channel, n: v.latest ? null : v.n });
        expect(isCurrent(place, v)).toBe(true);
        expect(isCurrent(place, { ...v, n: 99, latest: false })).toBe(false);
      }
    }
  });
});
