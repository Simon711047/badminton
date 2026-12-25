// 匯入與匯出。支援新版備份、舊版小程式的 JSON，以及直接貼上的名字。
import { playersOf } from './scheduler.js';
import { atTime, cleanName, nameTaken, newId, newSession, reshuffle, today, toRosterPlayer } from './session.js';

const asType = (t) => (t === 'rent' ? 'rent' : 'dropin');
const asLevel = (l) => (Number.isInteger(l) && l >= 1 && l <= 5 ? l : null);
const num = (v, min, max, fallback) => (Number.isFinite(+v) && +v >= min && +v <= max ? Math.floor(+v) : fallback);

export const exportBackup = (library, session) =>
  JSON.stringify({ app: 'badminton', v: 1, library, session: { ...session, shareId: null } }, null, 2);

function toLibrary(list) {
  const out = [];
  list.forEach((item) => {
    const src = typeof item === 'string' ? { name: item } : item || {};
    const name = cleanName(src.name);
    if (name && !nameTaken(out, name)) {
      out.push({ id: newId(), name, type: asType(src.type), level: asLevel(src.level) });
    }
  });
  return out;
}

export function mergeLibrary(current, incoming) {
  return [...current, ...incoming.filter((p) => !nameTaken(current, p.name))];
}

const STATUS = ['here', 'late', 'break', 'left'];
const time = (v) => (Number.isFinite(v) && v > 0 ? v : null);

function buildSession(raw, players, matches, library) {
  const ids = new Map();
  const roster = [];
  players.forEach((p) => {
    const base = cleanName(p?.name) || '未命名';
    let name = base;
    for (let n = 2; nameTaken(roster, name); n++) name = `${base}${n}`;
    const made = {
      ...toRosterPlayer({ name, type: asType(p?.type), level: asLevel(p?.level) }),
      libId: library.find((l) => l.name === name)?.id ?? null,
      paid: !!p?.paid,
      status: STATUS.includes(p?.status) ? p.status : 'here',
      eta: time(p?.eta),
      leaveAt: time(p?.leaveAt),
      arrivedAt: time(p?.arrivedAt),
      credit: Number.isFinite(p?.credit) ? p.credit : 0,
    };
    ids.set(p?.id, made.id);
    roster.push(made);
  });
  const team = (list) => (Array.isArray(list) ? list.map((x) => ids.get(x)).filter(Boolean) : []);
  const s = newSession({
    courts: num(raw.courts, 1, 10, 2),
    total: num(raw.total, 10, 720, 120),
    dur: num(raw.dur, 5, 60, 10),
    start: /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.start) ? raw.start : '08:00',
    late: raw.late === 'catchup' ? 'catchup' : 'fair',
  });
  s.players = roster;
  s.matches = matches
    .map((m) => ({
      id: newId(),
      court: num(m.court, 1, 10, 1),
      a: team(m.a),
      b: team(m.b),
      startedAt: time(m.startedAt),
      endedAt: time(m.endedAt),
    }))
    .filter((m) => m.startedAt && new Set(playersOf(m)).size === 4 && m.a.length === 2);
  return s;
}

/** @returns {{library: object[], session: object|null}}，格式不對時丟出 Error */
export function parseImport(text) {
  const trimmed = text.trim();
  if (!trimmed) throw new Error('沒有內容');
  let data;
  try {
    data = JSON.parse(trimmed);
  } catch {
    if (/^[[{]/.test(trimmed)) throw new Error('JSON 內容不完整或格式錯誤');
    return { library: toLibrary(trimmed.split(/[\n\r,，、;；\s]+/)), session: null };
  }
  if (Array.isArray(data)) return { library: toLibrary(data), session: null };
  if (data?.app === 'badminton' && Array.isArray(data.library)) {
    const library = toLibrary(data.library);
    const raw = data.session;
    if (!Array.isArray(raw?.players)) return { library, session: null };
    const session = buildSession(raw.settings || {}, raw.players, Array.isArray(raw.matches) ? raw.matches : [], library);
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) session.date = raw.date;
    session.startedAt = time(raw.startedAt);
    session.pace = Number.isFinite(raw.pace) ? raw.pace : 0;
    return { library, session: reshuffle(session, Date.now()) };
  }
  if (Array.isArray(data?.playerNames)) {
    // 舊版小程式：08:00 開始、每場 10 分鐘。只保留已完結的場次，其餘重新排。
    const library = toLibrary(Array.isArray(data.fixedLibrary) ? data.fixedLibrary : []);
    const players = data.playerNames.map((p) => ({ id: p?.id, name: p?.name, type: p?.isFixed ? p.libraryType : 'dropin', paid: p?.isPaid }));
    const begin = atTime(today(), '08:00');
    const matches = (Array.isArray(data.rounds) ? data.rounds : []).flatMap((r, i) =>
      (r?.courts || [])
        .filter((c) => c.isCompleted)
        .map((c) => ({ court: c.courtIndex, a: c.teamA, b: c.teamB, startedAt: begin + i * 600000, endedAt: begin + (i + 1) * 600000 })),
    );
    const session = buildSession({ courts: data.courtCount, total: data.totalMinutes, dur: 10, start: '08:00' }, players, matches, library);
    if (session.matches.length) {
      session.startedAt = begin;
      const share = 4 / Math.max(4, session.players.length);
      session.pace = share * session.matches.length;
      session.players = session.players.map((p) => ({ ...p, credit: session.pace }));
    }
    return { library, session: reshuffle(session, Date.now()) };
  }
  throw new Error('認不出這個檔案的格式');
}
