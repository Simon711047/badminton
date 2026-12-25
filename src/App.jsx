import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as S from './lib/session.js';
import { isBeta, openStore, prefs as saved } from './lib/store.js';
import { Confirm, copyText, Icon, Sheet } from './ui/common.jsx';
import { tokenNotice } from './lib/token.js';
import { watchUpdate } from './lib/update.js';
import { placeOf } from './lib/versions.js';
import Admin from './ui/Admin.jsx';
import GameTab from './ui/GameTab.jsx';
import Login from './ui/Login.jsx';
import PayTab from './ui/PayTab.jsx';
import Register from './ui/Register.jsx';
import RosterTab from './ui/RosterTab.jsx';
import ScheduleTab from './ui/ScheduleTab.jsx';
import ShareView from './ui/ShareView.jsx';

const TABS = [['game', '球局'], ['roster', '名單'], ['schedule', '賽程'], ['pay', '繳費']];
const OLD = placeOf(location.pathname).n; // 正在看舊版本時的版本編號
const shareIdFromUrl = () => location.hash.match(/^#\/s\/([\w=-]+)$/)?.[1] || null;
const shareLink = (id) => `${location.origin}${location.pathname}#/s/${id}`;

function usePrefs() {
  const [prefs, setPrefs] = useState(() => ({ layout: saved.get('layout', 'auto'), theme: saved.get('theme', 'auto') }));
  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.dataset.layout = prefs.layout;
    // 手機上選「電腦」版面時，讓瀏覽器用寬畫面顯示
    document.querySelector('meta[name=viewport]')?.setAttribute(
      'content',
      prefs.layout === 'desktop' ? 'width=1100' : 'width=device-width, initial-scale=1, viewport-fit=cover',
    );
  }, [prefs]);
  const setPref = (key, value) => {
    saved.set(key, value);
    setPrefs((p) => ({ ...p, [key]: value }));
  };
  return [prefs, setPref];
}

function Workspace({ store, user, access, prefs, setPref }) {
  const [session, setSession] = useState();
  const [library, setLibrary] = useState();
  const [tab, setTab] = useState(null);
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [sharing, setSharing] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [pending, setPending] = useState(0);
  const [problem, setProblem] = useState('');
  const latest = useRef();
  const history = useRef([]);
  const libraryRef = useRef();

  const onError = useCallback((code) => {
    setProblem(code === 'permission-denied' ? '沒有存取權限，請重新登入。' : '資料沒有存到雲端，請確認網路。');
  }, []);

  useEffect(() => {
    const offSession = store.watch(user.uid, 'session', (data) => {
      latest.current = data || S.newSession();
      setSession(latest.current);
    }, onError);
    const offLibrary = store.watch(user.uid, 'library', (data) => {
      libraryRef.current = data?.players || [];
      setLibrary(libraryRef.current);
    }, onError);
    return () => {
      offSession();
      offLibrary();
    };
  }, [store, user.uid, onError]);

  useEffect(() => {
    if (!access.isAdmin) return undefined;
    return store.watchMembers((list) => setPending(list.filter((m) => m.status === 'pending').length), () => {});
  }, [store, access.isAdmin]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), toast.undo ? 8000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const commit = (next) => {
    latest.current = next;
    setSession(next);
    store.save(user.uid, 'session', next, onError);
    if (next.shareId) store.publish(user.uid, next.shareId, S.publicView(next), onError);
  };

  const act = (change, message) => {
    const before = latest.current;
    const next = change(before, Date.now());
    if (next === before) return;
    history.current = [...history.current.slice(-19), before];
    commit(next);
    const text = typeof message === 'function' ? message(before, next) : message;
    if (text) setToast({ text, undo: true });
  };

  // 名單變動會動到還沒開打的場次時，先說會改幾場，確定了才改。
  const tell = (change, message) => {
    const before = latest.current;
    const next = change(before, Date.now());
    const changed = before.startedAt ? S.changedAhead(before, next) : 0;
    if (!changed) return act((s, t) => (s === before ? next : change(s, t)), message);
    return setConfirm({
      title: `接下來有 ${changed} 場會調整`,
      body: '打完和正在打的場次不會變，其他還沒開打的場次也照舊。',
      action: '調整',
      onYes: () => (latest.current === before ? act(() => next, message) : tell(change, message)),
    });
  };

  const undo = () => {
    const before = history.current.pop();
    if (!before) return;
    commit({ ...before, shareId: latest.current.shareId });
    setToast({ text: '已復原上一步' });
  };

  const say = (text) => setToast({ text });

  const saveLibrary = (players) => {
    libraryRef.current = players;
    setLibrary(players);
    store.save(user.uid, 'library', { players }, onError);
  };

  const ready = !!session && !!library;
  // 一進來要看哪一頁，只在資料載入時決定一次，加人時才不會突然跳頁。
  const firstTab = useMemo(() => (latest.current?.players.length ? 'schedule' : 'roster'), [ready]);

  if (!ready) {
    return <div className="empty"><p>{problem || '讀取資料中…第一次使用需要連上網路。'}</p></div>;
  }

  const current = tab || firstTab;

  const signOut = async () => {
    try {
      await store.signOut();
    } catch (e) {
      say(e.message === 'unsynced' ? '還有資料沒上傳，請連上網路後再登出' : '登出沒有成功，請再試一次');
    }
  };

  const share = () => {
    if (store.mode === 'local') return say('試用模式不能分享連結，可以改用「複製到 LINE」');
    if (!session.shareId) act((s) => ({ ...s, shareId: S.newId() }));
    return setSharing(true);
  };

  const sendLink = async () => {
    const url = shareLink(latest.current.shareId);
    if (navigator.share) {
      try {
        await navigator.share({ title: '羽球賽程', url });
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }
    say((await copyText(url)) ? '已複製連結' : '複製失敗，請長按連結複製');
  };

  const stopSharing = async () => {
    const id = latest.current.shareId;
    try {
      await store.unpublish(id);
      act((s) => ({ ...s, shareId: null }));
      history.current = [];
      setSharing(false);
      say('已停止分享，舊連結不能再看');
    } catch {
      say('沒有成功，請連上網路後再試一次');
    }
  };

  const shared = {
    session, library, act, tell, saveLibrary, ask: setConfirm, toast: say, store, user, access, prefs, setPref,
    onAdmin: () => setAdmin(true), go: setTab, onShare: share, onSignOut: signOut,
    onLine: async () => say((await copyText(S.lineText(session, session.shareId && shareLink(session.shareId)))) ? '已複製，可以貼到 LINE' : '複製失敗'),
    replace: (next, message) => act(() => ({ ...next, shareId: latest.current.shareId }), message),
  };
  const Tab = { game: GameTab, roster: RosterTab, schedule: ScheduleTab, pay: PayTab }[current];
  const badge = { game: pending + (access.isAdmin && tokenNotice(import.meta.env.VITE_CLAUDE_TOKEN_EXPIRES) ? 1 : 0), schedule: session.players.filter((p) => p.status === 'late').length, pay: session.players.filter((p) => !p.paid).length };

  if (admin && access.isAdmin) return <Admin store={store} onClose={() => setAdmin(false)} />;

  return (
    <>
      <header className="top">
        <h1>羽球分隊{(isBeta || OLD) && <span className="beta">{isBeta ? '測試版' : '穩定版'}{OLD ? ` ${OLD}` : ''}</span>}</h1>
        <button className="icon-btn" onClick={undo} disabled={!history.current.length} aria-label="復原上一步"><Icon name="undo" /></button>
      </header>
      {problem && <p className="problem" role="alert">{problem}<button onClick={() => setProblem('')}>知道了</button></p>}
      <main key={current}><Tab {...shared} /></main>
      <nav className="tabs" aria-label="主選單">
        {TABS.map(([key, label]) => (
          <button key={key} aria-current={current === key ? 'page' : undefined} onClick={() => setTab(key)}>
            <span className="tab-icon"><Icon name={key} />{badge[key] > 0 && <em>{badge[key]}</em>}</span>
            {label}
          </button>
        ))}
      </nav>
      <div className="toast-area" role="status">
        {toast && (
          <div className="toast">
            <span>{toast.text}</span>
            {toast.undo && <button onClick={undo}>復原</button>}
          </div>
        )}
      </div>
      {confirm && <Confirm {...confirm} onClose={() => setConfirm(null)} />}
      {sharing && session.shareId && (
        <Sheet title="分享賽程" onClose={() => setSharing(false)}>
          <p>球友打開連結就能看賽程，不用登入，換場後會自動更新。有連結的人都看得到名字，但看不到繳費狀態和程度。</p>
          <p className="link">{shareLink(session.shareId)}</p>
          <button className="btn primary wide" onClick={sendLink}>傳送連結</button>
          <button className="btn wide" onClick={stopSharing}>停止分享</button>
        </Sheet>
      )}
    </>
  );
}

// 登入後先看身分：沒註冊的去註冊，待審核的等候，核准的才進得去。
function Gate({ store, user, ...rest }) {
  const [access, setAccess] = useState();
  const [failed, setFailed] = useState(false);
  useEffect(() => store.watchAccess(user.uid, setAccess, () => setFailed(true)), [store, user.uid]);
  if (failed) return <div className="empty"><h2>讀不到帳號資料</h2><p>請確認網路後重新整理。</p></div>;
  if (!access) return <div className="empty"><p>確認帳號中…第一次使用需要連上網路。</p></div>;
  if (['admin', 'approved'].includes(access.status)) return <Workspace store={store} user={user} access={access} {...rest} />;
  return <Register store={store} user={user} status={access.status} />;
}

export default function App() {
  const [store, setStore] = useState(null);
  const [user, setUser] = useState();
  const [shareId, setShareId] = useState(shareIdFromUrl);
  const [failed, setFailed] = useState(false);
  const [prefs, setPref] = usePrefs();
  const [updated, setUpdated] = useState(false);
  useEffect(() => watchUpdate(() => setUpdated(true)), []);

  useEffect(() => {
    const onHash = () => setShareId(shareIdFromUrl());
    addEventListener('hashchange', onHash);
    openStore().then(setStore, () => setFailed(true));
    return () => removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => store?.onUser(setUser), [store]);

  let body;
  if (failed) body = <div className="empty"><h2>網站沒有載入成功</h2><p>請確認網路後重新整理。</p></div>;
  else if (!store) body = <div className="empty"><p>載入中…</p></div>;
  else if (shareId) body = <main><ShareView store={store} id={shareId} /></main>;
  else if (user === undefined) body = <div className="empty"><p>載入中…</p></div>;
  else if (!user) body = <Login store={store} />;
  else body = <Gate key={user.uid} store={store} user={user} prefs={prefs} setPref={setPref} />;
  return <div className="stage"><div className="frame">
    {updated && <div className="problem update"><span>有新版本，資料會保留。</span><button onClick={() => location.reload()}>更新</button></div>}
    {body}
  </div></div>;
}
