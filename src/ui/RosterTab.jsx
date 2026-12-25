import { useState } from 'react';
import { mergeLibrary, parseImport } from '../lib/backup.js';
import * as S from '../lib/session.js';
import { Segmented, Sheet, TypeTag } from './common.jsx';

const LEVELS = [[null, '不填'], [1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']];
const TYPES = [['rent', '長租'], ['dropin', '臨打']];
const STATUS = { here: '在場', late: '晚到', break: '暫停', left: '不在' };

function PlayerSheet({ session, player, act, onClose }) {
  const [eta, setEta] = useState(player.eta ? S.clock(player.eta) : S.clock(Math.max(Date.now(), S.beginOf(session)) + 1800000));
  const set = (patch, msg) => act((s, t) => S.setStatus(s, player.id, patch, t), msg);
  const playing = S.liveMatches(session).some((m) => [...m.a, ...m.b].includes(player.id));
  return (
    <Sheet title={player.name} onClose={onClose}>
      <h3>現在的狀態</h3>
      <Segmented
        label="狀態"
        value={player.status}
        options={[['here', '在場'], ['late', '會晚到'], ['break', '先休息'], ['left', '不來／先走']]}
        onChange={(status) =>
          set(status === 'late' ? { status, eta: S.timeInSession(session, eta) } : { status }, `${player.name}：${STATUS[status]}`)
        }
      />
      {playing && player.status === 'here' && <p className="muted">正在場上。改成其他狀態時，會由等候的人替補。</p>}
      {player.status === 'late' && (
        <label className="field">
          <span>預計幾點到</span>
          <input
            type="time"
            value={eta}
            onChange={(e) => {
              setEta(e.target.value);
              if (e.target.value) set({ status: 'late', eta: S.timeInSession(session, e.target.value) });
            }}
          />
        </label>
      )}
      {player.status !== 'left' && (
        <label className="field">
          <span>要先走的話，幾點走</span>
          <input
            type="time"
            value={player.leaveAt ? S.clock(player.leaveAt) : ''}
            onChange={(e) => set({ leaveAt: e.target.value ? S.timeInSession(session, e.target.value) : null })}
          />
        </label>
      )}
      <h3>程度 <small>選填，只有你看得到</small></h3>
      <Segmented label="程度" value={player.level} options={LEVELS} onChange={(level) => act((s, t) => S.updatePlayer(s, player.id, { level }, t))} />
      {!S.hasPlayed(session, player.id) && (
        <button
          className="btn danger wide"
          onClick={() => {
            onClose();
            act((s, t) => S.removePlayer(s, player.id, t), `已從今天名單移除${player.name}`);
          }}
        >
          從今天名單移除
        </button>
      )}
    </Sheet>
  );
}

function EntrySheet({ entry, library, saveLibrary, act, onClose }) {
  const [name, setName] = useState(entry.name);
  const clean = S.cleanName(name);
  const taken = S.nameTaken(library, clean, entry.id);
  const save = (patch) => {
    const next = { ...entry, ...patch };
    saveLibrary(library.map((p) => (p.id === entry.id ? next : p)));
    act((s, t) => S.syncFromLibrary(s, next, t));
  };
  return (
    <Sheet title="編輯球員" onClose={onClose}>
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          if (clean && !taken) save({ name: clean });
        }}
      >
        <input aria-label="名字" value={name} maxLength={12} onChange={(e) => setName(e.target.value)} />
        <button className="btn primary" disabled={!clean || taken || clean === entry.name}>改名</button>
      </form>
      {taken && <p className="error">球員庫裡已經有這個名字。</p>}
      <h3>類別</h3>
      <Segmented label="類別" value={entry.type} options={TYPES} onChange={(type) => save({ type })} />
      <h3>程度 <small>選填</small></h3>
      <Segmented label="程度" value={entry.level ?? null} options={LEVELS} onChange={(level) => save({ level })} />
      <button
        className="btn danger wide"
        onClick={() => {
          saveLibrary(library.filter((p) => p.id !== entry.id), `已從球員庫刪除${entry.name}`, library);
          onClose();
        }}
      >
        從球員庫刪除
      </button>
    </Sheet>
  );
}

export default function RosterTab({ session, library, act, tell, saveLibrary, toast }) {
  const [view, setView] = useState('today');
  const [sort, setSort] = useState('added');
  const [text, setText] = useState('');
  const [type, setType] = useState('dropin');
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState('all');
  const counts = S.gameCounts(session);
  const inToday = new Set(session.players.map((p) => p.name));
  const rest = library.filter((p) => !inToday.has(p.name));
  const rents = rest.filter((p) => p.type === 'rent');
  const add = (people, msg) => tell((s, t) => S.addPlayers(s, people, t), msg);

  const submit = (e) => {
    e.preventDefault();
    let typed;
    try {
      typed = parseImport(text).library;
    } catch {
      return toast('看不懂這段內容，請用逗號或空白分開名字');
    }
    if (!typed.length) return;
    const fresh = typed.map((p) => ({ ...p, type: text.trim().startsWith('[') ? p.type : type }));
    const merged = mergeLibrary(library, fresh);
    const added = merged.length - library.length;
    if (added) saveLibrary(merged);
    if (view === 'today') {
      const people = typed.map((p) => merged.find((x) => x.name === p.name));
      const count = people.filter((p) => !inToday.has(p.name)).length;
      if (count) add(people, `加入 ${count} 人`);
      else toast('他們已經在今天的名單裡');
    } else toast(added ? `球員庫新增 ${added} 人` : '球員庫裡已經有了');
    setText('');
  };

  const addForm = (
    <form className="add" onSubmit={submit}>
      <input aria-label="新增名字" placeholder="輸入名字，多人用逗號分開" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn primary" disabled={!text.trim()}>加入</button>
      <Segmented label="新增的類別" value={type} options={TYPES} onChange={setType} />
    </form>
  );
  const shown = pick === 'all' ? rest : rest.filter((p) => p.type === pick);
  const shownRents = shown.filter((p) => p.type === 'rent');

  const listed = [...session.players].sort((x, y) =>
    sort === 'name' ? x.name.localeCompare(y.name, 'zh-Hant') : sort === 'games' ? counts.get(x.id).total - counts.get(y.id).total : 0,
  );
  const current = open && (view === 'today' ? session.players : library).find((p) => p.id === open);

  return (
    <div className="roster">
      <Segmented label="名單" value={view} options={[['today', `今天 ${session.players.length}`], ['library', `球員庫 ${library.length}`]]} onChange={(v) => { setView(v); setOpen(null); }} />
      {view === 'today' && <button className="btn primary wide" onClick={() => setAdding(true)}>＋ 新增球員</button>}
      {view === 'library' && addForm}

      {view === 'today' ? (
        <>
          {session.players.length > 0 ? (
            <section>
              <div className="heading">
                <h2>今天的人</h2>
                <select aria-label="排序" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="added">照加入順序</option>
                  <option value="name">照名字</option>
                  <option value="games">場次少的在前</option>
                </select>
              </div>
              <ul className="list">
                {listed.map((p) => {
                  const c = counts.get(p.id);
                  return (
                    <li key={p.id}>
                      <button className={p.status} onClick={() => setOpen(p.id)}>
                        <b>{p.name}</b>
                        <TypeTag type={p.type} />
                        <span className="games">{session.startedAt ? `${c.done + c.live}／${c.total} 場` : `預計 ${c.total} 場`}</span>
                        <span className={`state ${p.status}`}>
                          {p.status === 'late' && p.eta ? `${S.clock(p.eta)} 到` : p.leaveAt && p.status === 'here' ? `${S.clock(p.leaveAt)} 走` : STATUS[p.status]}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="muted">點名字可以標記晚到、休息或先走，後面的場次會自動調整。</p>
            </section>
          ) : (
            !library.length && <p className="muted">加入的人會自動存進球員庫，下次點名字就能加。</p>
          )}
        </>
      ) : library.length ? (
        <ul className="list">
          {library.map((p) => (
            <li key={p.id}>
              <button onClick={() => setOpen(p.id)}>
                <b>{p.name}</b>
                <TypeTag type={p.type} />
                <span className="games">{p.level ? `程度 ${p.level}` : ''}</span>
                <span className="state">編輯</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">球員庫是空的。可以貼上整串名字，或到「球局」匯入舊網頁的球員。</p>
      )}
      {adding && view === 'today' && (
        <Sheet title="新增球員" onClose={() => setAdding(false)}>
          {addForm}
          {rest.length > 0 && (
            <>
              <h3>從球員庫加入 <small>點名字</small></h3>
              <Segmented label="名單類別" value={pick} options={[['all', `全部 ${rest.length}`], ['rent', `長租 ${rents.length}`], ['dropin', `臨打 ${rest.length - rents.length}`]]} onChange={setPick} />
              <div className="chips">
                {shownRents.length > 1 && <button className="chip all" onClick={() => add(shownRents, `加入 ${shownRents.length} 位長租`)}>＋ 全部長租</button>}
                {shown.map((p) => (
                  <button key={p.id} className={`chip ${p.type}`} onClick={() => add([p], `加入${p.name}`)}>＋ {p.name}</button>
                ))}
              </div>
            </>
          )}
        </Sheet>
      )}
      {current && view === 'today' && <PlayerSheet session={session} player={current} act={tell} onClose={() => setOpen(null)} />}
      {current && view === 'library' && <EntrySheet entry={current} library={library} saveLibrary={saveLibrary} act={act} onClose={() => setOpen(null)} />}
    </div>
  );
}
