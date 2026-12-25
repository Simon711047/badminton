import { useState } from 'react';

// Google 不允許在 LINE、Facebook 等 App 內建的瀏覽器登入。
const inApp = /\bLine\/|FBAN|FBAV|Instagram/i.test(navigator.userAgent);
const isLine = /\bLine\//i.test(navigator.userAgent);

const MESSAGES = {
  'auth/popup-blocked': '瀏覽器擋住了登入視窗，請允許彈出視窗後再試一次。',
  'auth/network-request-failed': '連不上網路，請確認後再試一次。',
  'auth/unauthorized-domain': '這個網址還沒有加進 Firebase 的授權網域，請管理者依 README 設定。',
};

export default function Login({ store }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await store.signIn();
    } catch (e) {
      if (!['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) {
        setError(MESSAGES[e.code] || `登入沒有成功（${e.code || '未知原因'}），請再試一次。`);
      }
    }
    setBusy(false);
  };
  const external = () => {
    const url = new URL(location.href);
    url.searchParams.set('openExternalBrowser', '1');
    location.href = url.href;
  };
  return (
    <main className="login">
      <div className="hero" aria-hidden="true"><i /><i /></div>
      <h1>羽球分隊</h1>
      <p>排人、換場、記繳費。每個帳號有自己的球員庫和設定。</p>
      {inApp ? (
        <>
          <p className="notice">這裡不能用 Google 登入。請改用 Safari 或 Chrome 開啟這個網址。</p>
          {isLine && <button className="btn primary big" onClick={external}>用瀏覽器開啟</button>}
        </>
      ) : (
        <button className="btn primary big" onClick={go} disabled={busy}>{busy ? '登入中…' : '用 Google 帳號登入'}</button>
      )}
      {error && <p className="error">{error}</p>}
    </main>
  );
}
