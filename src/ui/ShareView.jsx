import { useEffect, useState } from 'react';
import { clock } from '../lib/session.js';
import { useNow } from './common.jsx';
import Court from './Court.jsx';

// 球友從連結看到的畫面：只能看，不用登入，會自動更新。
export default function ShareView({ store, id }) {
  const [view, setView] = useState();
  const [error, setError] = useState(false);
  const [mine, setMine] = useState('');
  const now = useNow();
  useEffect(() => store.watchShare(id, setView, () => setError(true)), [store, id]);

  if (error) return <div className="empty"><h2>暫時讀不到賽程</h2><p>請確認網路後重新整理。</p></div>;
  if (view === undefined) return <div className="empty"><p>讀取賽程中…</p></div>;
  if (view === null) return <div className="empty"><h2>找不到這份賽程</h2><p>可能已停止分享，請向主揪要新的連結。</p></div>;

  const name = (x) => view.names[x] || '（已移除）';
  const has = (m) => mine && [...m.a, ...m.b].includes(mine);
  const live = view.matches.filter((m) => m.endedAt == null).sort((x, y) => x.court - y.court);
  const done = view.matches.filter((m) => m.endedAt != null).sort((x, y) => y.endedAt - x.endedAt);
  const next = mine && view.plan.find(has);
  return (
    <div className="schedule shared">
      <header className="share-head">
        <h1>羽球賽程</h1>
        <p>{view.date}・畫面會自動更新</p>
        <select aria-label="我是誰" value={mine} onChange={(e) => setMine(e.target.value)}>
          <option value="">選自己的名字，看下一場</option>
          {Object.entries(view.names).sort((x, y) => x[1].localeCompare(y[1], 'zh-Hant')).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select>
        {mine && (
          <p className="mine">
            {live.some(has) ? '你正在場上。' : next ? `你的下一場大約 ${clock(next.at)}。` : '目前沒有排到你的場次。'}
          </p>
        )}
      </header>
      {live.length > 0 && (
        <div className="courts">
          {live.map((m, i) => (
            <section key={i} className={`live ${has(m) ? 'me' : ''}`}>
              <header><h2>場地 {m.court}</h2><span className="time">已打 {Math.max(0, Math.floor((now - m.startedAt) / 60000))} 分</span></header>
              <Court match={m} name={name} />
            </section>
          ))}
        </div>
      )}
      {view.plan.length > 0 && (
        <section>
          <h2>{live.length ? '接下來' : '預排'} <small>時間為預估</small></h2>
          <ol className="plan">
            {view.plan.map((m, i) => (
              <li key={i} className={has(m) ? 'me' : ''}>
                <div className="when"><b>{clock(m.at)}</b><span>場地 {m.court}</span></div>
                <Court small match={m} name={name} />
              </li>
            ))}
          </ol>
        </section>
      )}
      {done.length > 0 && (
        <details>
          <summary>已打完 {done.length} 場</summary>
          <ol className="plan done">
            {done.map((m, i) => (
              <li key={i}><div className="when"><b>{clock(m.startedAt)}</b><span>場地 {m.court}</span></div><Court small match={m} name={name} /></li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
