import { useEffect, useState } from 'react';
import { tokenNotice } from '../lib/token.js';
import { REQUEST_STATUS } from './GameTab.jsx';
import { Icon, Segmented } from './common.jsx';

const TOKEN_HELP = 'https://github.com/Simon711047/badminton#readme';
const day = (ms) => new Date(ms).toLocaleDateString('zh-TW');

// 只有管理者進得來；資料庫規則也只允許管理者讀寫這些資料。
export default function Admin({ store, onClose }) {
  const [members, setMembers] = useState();
  const [requests, setRequests] = useState([]);
  const [view, setView] = useState('members');
  const [error, setError] = useState('');
  useEffect(() => {
    const fail = () => setError('讀不到資料，請確認網路。');
    const offs = [store.watchMembers(setMembers, fail), store.watchRequests(null, setRequests, fail)];
    return () => offs.forEach((off) => off());
  }, [store]);
  const review = async (id, patch) => {
    setError('');
    try {
      await store.review(id, patch);
    } catch {
      setError('沒有更新，請確認網路後再試一次。');
    }
  };
  const notice = tokenNotice(import.meta.env.VITE_CLAUDE_TOKEN_EXPIRES);
  const list = members || [];
  const pending = list.filter((m) => m.status === 'pending').sort((x, y) => x.createdAt - y.createdAt);
  const approved = list.filter((m) => m.status === 'approved');
  const rejected = list.filter((m) => m.status === 'rejected');

  return (
    <>
      <header className="top">
        <h1>審核申請</h1>
        <button className="icon-btn" onClick={onClose} aria-label="回到球局"><Icon name="close" /></button>
      </header>
      <main className="plain">
        <div>
          {notice && <p className="notice">{notice}<a href={TOKEN_HELP} target="_blank" rel="noreferrer">看更新步驟</a></p>}
          <Segmented label="審核" value={view} options={[['members', `帳號 ${list.length}`], ['requests', `修改需求 ${requests.length}`]]} onChange={setView} />
          {error && <p className="error" role="alert">{error}</p>}
          {view === 'members' ? (
            <>
              <section>
                <h2>等待審核 <small>{pending.length} 人</small></h2>
                {pending.map((m) => (
                  <article key={m.id} className="card person">
                    <h3>{m.name}</h3>
                    <p className="muted">{m.email}・{day(m.createdAt)} 申請</p>
                    {m.note && <p>{m.note}</p>}
                    <div className="row">
                      <button className="btn" onClick={() => review(m.id, { status: 'rejected', canPropose: false })}>拒絕</button>
                      <button className="btn primary" onClick={() => review(m.id, { status: 'approved' })}>核准</button>
                    </div>
                  </article>
                ))}
                {members && !pending.length && <p className="muted">目前沒有新的申請。</p>}
              </section>
              {approved.length > 0 && (
                <section>
                  <h2>可以使用的帳號</h2>
                  {approved.map((m) => (
                    <article key={m.id} className="card person">
                      <h3>{m.name}</h3>
                      <p className="muted">{m.email}</p>
                      <label className="field">
                        <span>可以提出修改，自動更新測試版</span>
                        <input type="checkbox" checked={m.canPropose} onChange={(e) => review(m.id, { canPropose: e.target.checked })} />
                      </label>
                      <button className="btn slim" onClick={() => review(m.id, { status: 'rejected', canPropose: false })}>停用帳號</button>
                    </article>
                  ))}
                </section>
              )}
              {rejected.length > 0 && (
                <section>
                  <h2>已拒絕或停用</h2>
                  {rejected.map((m) => (
                    <article key={m.id} className="card person">
                      <h3>{m.name}</h3>
                      <p className="muted">{m.email}</p>
                      <button className="btn slim" onClick={() => review(m.id, { status: 'approved' })}>改為核准</button>
                    </article>
                  ))}
                </section>
              )}
            </>
          ) : (
            <ul className="requests">
              {requests.map((r) => (
                <li key={r.id}>
                  <b>{REQUEST_STATUS[r.status] || r.status}</b> <small className="muted">{r.name}・{day(r.createdAt)}</small>
                  <p>{r.text}</p>
                  {r.result && <small>{r.result}</small>}
                </li>
              ))}
              {!requests.length && <p className="muted">還沒有人提出修改。</p>}
            </ul>
          )}
        </div>
      </main>
    </>
  );
}
