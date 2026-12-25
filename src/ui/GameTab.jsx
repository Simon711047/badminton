import { useEffect, useState } from 'react';
import { exportBackup, mergeLibrary, parseImport } from '../lib/backup.js';
import * as S from '../lib/session.js';
import { isBeta } from '../lib/store.js';
import { isCurrent, placeOf, versionUrl } from '../lib/versions.js';
import { Segmented, Sheet, Stepper } from './common.jsx';

export const REQUEST_STATUS = { new: '等待處理', working: '修改中', done: '已放上測試版', failed: '沒有修改', rejected: '未處理' };

function Requests({ store, user, canPropose, onClose }) {
  const [text, setText] = useState('');
  const [list, setList] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => store.watchRequests(null, setList, () => setError('讀不到大家的需求，請稍後再試。')), [store]);
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      await store.sendRequest(user, text.trim());
      setText('');
    } catch {
      setError('沒有送出，請確認網路後再試一次。');
    }
    setBusy(false);
  };
  return (
    <Sheet title={canPropose ? '提出修改' : '修改清單'} onClose={onClose}>
      {canPropose ? (
        <>
          <p>寫下哪裡不好用、希望變成怎樣。送出後會由 Claude 自動修改測試版，通過測試才會放上去。內容和修改紀錄會公開在程式碼網站，請不要寫個人資料。</p>
          <textarea aria-label="修改內容" rows={5} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="例如：等候名單的字再大一點" />
        </>
      ) : <p className="muted">想提出修改，請管理者開放權限。</p>}
      {error && <p className="error">{error}</p>}
      {canPropose && <button className="btn primary wide" disabled={busy || text.trim().length < 5} onClick={send}>送出</button>}
      {list.length > 0 && (
        <>
          <h3>大家提過的</h3>
          {canPropose && <p className="muted">送出前先看看有沒有人提過一樣的。</p>}
          <ul className="requests">
            {list.map((r) => (
              <li key={r.id}>
                <b>{REQUEST_STATUS[r.status] || r.status}</b>{' '}
                <small className="muted">{r.uid === user.uid ? '我' : r.name || '球友'}</small>
                <p>{r.text}</p>
                {r.result && <small>{r.result}</small>}
              </li>
            ))}
          </ul>
        </>
      )}
      {!canPropose && !error && !list.length && <p className="muted">還沒有人提出修改。</p>}
    </Sheet>
  );
}

const CHANNELS = { stable: '穩定版', beta: '測試版' };
const place = placeOf(location.pathname);

const keyOf = (v) => (v ? `${v.channel}-${v.n}` : '');

function VersionCard({ store, user, session, library }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [target, setTarget] = useState(null);
  const [picked, setPicked] = useState('');
  const show = async () => {
    setOpen(true);
    setTarget(null);
    setError('');
    try {
      const res = await fetch(`${place.root}versions.json`, { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const versions = await res.json();
      setList(versions);
      setPicked(keyOf(versions.find((v) => isCurrent(place, v)) || versions[0]));
    } catch {
      setError('讀不到版本清單，請確認網路後再試一次。');
    }
  };
  const go = (v) => {
    location.href = versionUrl(place.root, v);
  };
  const leave = (carry) => {
    if (carry) {
      const copy = parseImport(exportBackup(library, session));
      const failed = () => {};
      store.save(user.uid, 'library', { players: copy.library }, failed, !isBeta);
      store.save(user.uid, 'session', copy.session, failed, !isBeta);
    }
    go(target);
  };
  const chosen = (list || []).find((v) => keyOf(v) === picked);
  const other = CHANNELS[isBeta ? 'stable' : 'beta'];
  return (
    <section className="card">
      <h2>版本 <small>目前是{CHANNELS[place.channel]}{place.n ? `第 ${place.n} 版（舊版本）` : ''}</small></h2>
      <p className="muted">{isBeta ? '測試版會先放上新的修改。' : '測試版有球友提出的新修改。'}不順手時可以切換到其他版本，也能切回更早的版本。</p>
      <button className="btn wide" onClick={show}>切換版本</button>
      {open && (
        <Sheet title={target ? `切換到${other}` : '切換版本'} onClose={() => setOpen(false)}>
          {target ? (
            <>
              <p>要把現在的球員庫和球局一起帶過去嗎？帶過去會取代{other}裡原本的資料。</p>
              <button className="btn primary wide" onClick={() => leave(true)}>帶資料過去</button>
              <button className="btn wide" onClick={() => leave(false)}>用{other}原本的資料</button>
            </>
          ) : (
            <>
              <p className="muted">同一種版本不管新舊，都用同一份資料。穩定版和測試版的資料分開存。</p>
              {error && <p className="error" role="alert">{error}</p>}
              {chosen && (
                <>
                  <select aria-label="選擇版本" value={picked} onChange={(e) => setPicked(e.target.value)}>
                    {Object.entries(CHANNELS).map(([channel, title]) => (
                      <optgroup key={channel} label={title}>
                        {list.filter((v) => v.channel === channel).map((v) => (
                          <option key={v.n} value={keyOf(v)}>{title} {v.n}{v.latest && '（最新）'}{isCurrent(place, v) && '（目前使用）'}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  <div className="card">
                    <h3>這一版改了什麼 <small>{new Date(chosen.date).toLocaleDateString('zh-TW')}</small></h3>
                    <ul className="changes">
                      {chosen.note.split('；').map((x, i) => <li key={i}>{x}</li>)}
                    </ul>
                  </div>
                  <button
                    className="btn primary wide"
                    disabled={isCurrent(place, chosen)}
                    onClick={() => (chosen.channel === place.channel ? go(chosen) : setTarget(chosen))}
                  >
                    {isCurrent(place, chosen) ? '目前就是這一版' : `切換到${CHANNELS[chosen.channel]} ${chosen.n}`}
                  </button>
                </>
              )}
            </>
          )}
        </Sheet>
      )}
    </section>
  );
}

function ImportSheet({ library, saveLibrary, replace, toast, onClose }) {
  const [text, setText] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const read = (content) => {
    try {
      const parsed = parseImport(content);
      if (!parsed.library.length && !parsed.session) throw new Error('裡面沒有球員');
      setError('');
      setData(parsed);
    } catch (err) {
      setError(`無法匯入：${err.message}`);
    }
  };
  const openFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) read(await file.text());
  };
  const finish = (withSession) => {
    const merged = mergeLibrary(library, data.library);
    saveLibrary(merged);
    if (withSession) replace(data.session, '已匯入球員庫和球局');
    else toast(`球員庫新增 ${merged.length - library.length} 人`);
    onClose();
  };
  if (data) {
    const added = mergeLibrary(library, data.library).length - library.length;
    return (
      <Sheet title="確認匯入" onClose={onClose}>
        <p>找到 {data.library.length} 位球員，其中 {added} 位是新的。球員庫只會增加，不會刪除或改掉現有的人。</p>
        <button className="btn primary wide" onClick={() => finish(false)}>只匯入球員庫</button>
        {data.session && (
          <>
            <button className="btn wide" onClick={() => finish(true)}>球員庫和當天的球局都匯入</button>
            <p className="muted">匯入球局會取代這裡目前的名單、賽程和繳費狀態。</p>
          </>
        )}
      </Sheet>
    );
  }
  return (
    <Sheet title="匯入資料" onClose={onClose}>
      <h3>貼上</h3>
      <p>在舊網頁按「複製匯出球員庫」，再貼到這裡。也可以直接貼一串名字。</p>
      <textarea aria-label="貼上球員資料" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn primary wide" disabled={!text.trim()} onClick={() => read(text)}>讀取</button>
      <h3>或選擇備份檔</h3>
      <label className="btn wide file">選擇檔案<input type="file" accept=".json,.txt,application/json,text/plain" onChange={openFile} /></label>
      {error && <p className="error">{error}</p>}
    </Sheet>
  );
}

export default function GameTab({ session, library, act, saveLibrary, replace, ask, toast, store, user, prefs, setPref, onSignOut, access, onAdmin }) {
  const [asking, setAsking] = useState(false);
  const [importing, setImporting] = useState(false);
  const { settings } = session;
  const set = (patch) =>
    act(
      (s, t) => S.updateSettings(s, patch, t),
      (before, after) => (before.startedAt && before.plan.length !== after.plan.length ? `接下來改為 ${after.plan.length} 場，前面排好的不變` : ''),
    );
  const started = !!session.startedAt;

  const exportFile = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([exportBackup(library, session)], { type: 'application/json' }));
    a.download = `badminton-${session.date}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="game">
      <section className="card">
        <h2>今天的球局</h2>
        <Stepper label="場地" value={settings.courts} min={1} max={10} unit="面" onChange={(courts) => set({ courts })} />
        <Stepper label="每場大約" value={settings.dur} min={5} max={40} unit="分" onChange={(dur) => set({ dur })} />
        <Stepper label="總時間" value={settings.total} min={30} max={600} step={10} unit="分" onChange={(total) => set({ total })} />
        {started ? (
          <p className="muted">{S.clock(session.startedAt)} 開始，預計打到 {S.clock(S.endOf(session))}。</p>
        ) : (
          <>
            <label className="field"><span>日期</span><input type="date" value={session.date} onChange={(e) => e.target.value && set({ date: e.target.value })} /></label>
            <label className="field"><span>開始時間</span><input type="time" value={settings.start} onChange={(e) => e.target.value && set({ start: e.target.value })} /></label>
          </>
        )}
      </section>

      <section className="card">
        <h2>晚到的人怎麼排</h2>
        <Segmented label="晚到的人怎麼排" value={settings.late} options={[['fair', '照在場時間'], ['catchup', '盡量補場次']]} onChange={(late) => set({ late })} />
        <p className="muted">
          {settings.late === 'fair'
            ? '到場後和大家輪流打，晚到的時間不補。例如只來一半的時間，大約打一半的場次。'
            : '到場後優先上場，盡量追到和大家一樣多。最多連打兩場就會先休息，其他人會等久一點。'}
        </p>
      </section>

      <section className="card">
        <h2>開新的球局</h2>
        <p className="muted">清空今天的名單、賽程和繳費狀態。球員庫和場地設定會留著。</p>
        <button
          className="btn wide"
          disabled={!session.players.length}
          onClick={() =>
            ask({
              title: '開新的球局？',
              body: '今天的名單、賽程和繳費狀態會清空。需要留存的話，請先匯出備份。',
              action: '清空並重新開始',
              danger: true,
              onYes: () => replace(S.newSession(settings), '已開新的球局'),
            })
          }
        >
          開新的球局
        </button>
      </section>

      <section className="card">
        <h2>畫面</h2>
        <div className="field"><span>版面</span><Segmented label="版面" value={prefs.layout} options={[['auto', '自動'], ['mobile', '手機'], ['desktop', '電腦']]} onChange={(v) => setPref('layout', v)} /></div>
        <div className="field"><span>顏色</span><Segmented label="顏色" value={prefs.theme} options={[['auto', '自動'], ['light', '淺色'], ['dark', '深色']]} onChange={(v) => setPref('theme', v)} /></div>
      </section>

      <section className="card">
        <h2>備份</h2>
        <div className="row">
          <button className="btn" onClick={exportFile}>匯出備份</button>
          <button className="btn" onClick={() => setImporting(true)}>匯入資料</button>
        </div>
        <p className="muted">可以把舊網頁的球員搬過來。</p>
        {importing && <ImportSheet library={library} saveLibrary={saveLibrary} replace={replace} toast={toast} onClose={() => setImporting(false)} />}
      </section>

      {!__DEMO__ && <VersionCard store={store} user={user} session={session} library={library} />}

      {store.mode === 'cloud' ? (
        <section className="card">
          <h2>帳號 <small>{access.isAdmin ? '管理者' : access.canPropose ? '可以提出修改' : ''}</small></h2>
          <p>{user.name}{user.email && user.email !== user.name && <><br /><small className="muted">{user.email}</small></>}</p>
          <div className="row">
            <button className="btn" onClick={() => setAsking(true)}>{access.canPropose ? '提出修改' : '修改清單'}</button>
            {access.isAdmin && <button className="btn" onClick={onAdmin}>審核申請</button>}
            <button className="btn" onClick={onSignOut}>登出</button>
          </div>
        </section>
      ) : (
        <section className="card">
          <h2>試用模式</h2>
          <p className="muted">資料只存在這個瀏覽器，沒有登入和分享連結。</p>
        </section>
      )}
      {asking && <Requests store={store} user={user} canPropose={access.canPropose} onClose={() => setAsking(false)} />}
    </div>
  );
}
