import { useState } from 'react';

export default function Register({ store, user, status }) {
  const [name, setName] = useState(user.name.slice(0, 30));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await store.register(user, name.trim(), note.trim());
    } catch {
      setError('沒有送出，請確認網路後再試一次。');
      setBusy(false);
    }
  };
  const leave = () => store.signOut().catch(() => setError('請連上網路後再登出。'));

  return (
    <main className="login">
      {status === 'none' && (
        <form className="card register" onSubmit={submit}>
          <h1>註冊帳號</h1>
          <p className="muted">管理者核准後就能使用。你的球員庫、球局和繳費紀錄都存在這個帳號裡，其他人看不到。</p>
          <label>你的名字<input value={name} maxLength={30} required onChange={(e) => setName(e.target.value)} /></label>
          <label>給管理者的話（選填）<textarea rows={3} maxLength={200} value={note} placeholder="例如：我是週三團的小華" onChange={(e) => setNote(e.target.value)} /></label>
          <p className="muted">管理者會看到你的名字、留言和信箱 {user.email}。</p>
          <button className="btn primary big" disabled={busy || !name.trim()}>{busy ? '送出中…' : '送出申請'}</button>
        </form>
      )}
      {status === 'pending' && <><h1>等待審核</h1><p>申請已送出。管理者核准後，這個畫面會自動打開。</p></>}
      {status === 'rejected' && <><h1>這個帳號不能使用</h1><p>如果有疑問，請直接聯絡管理者。</p></>}
      {error && <p className="error">{error}</p>}
      <button className="btn" onClick={leave}>登出，換個帳號</button>
    </main>
  );
}
