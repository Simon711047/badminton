import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(<App />);

// 手機會先顯示存在裡面的舊畫面。新版下載好後自動重新載入；正在使用時等切到別的畫面再換，不打斷操作。
if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
  const opened = Date.now();
  let ready = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    ready = true;
    if (document.hidden || Date.now() - opened < 10000) location.reload();
  });
  document.addEventListener('visibilitychange', () => {
    if (ready && document.hidden) location.reload();
    else if (!document.hidden) navigator.serviceWorker.getRegistration().then((reg) => reg?.update()).catch(() => {});
  });
}
