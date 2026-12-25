// 手機會先顯示存在裡面的舊畫面，新版在背景下載。剛打開、還沒碰過畫面時直接換成新版；
// 已經在使用就只通知，由使用者自己決定何時更新，不會打斷操作或弄丟還沒送出的內容。
export function watchUpdate(onReady) {
  const sw = navigator.serviceWorker;
  if (!sw) return () => {};
  const opened = Date.now();
  let installed = !!sw.controller;
  let touched = false;
  const touch = () => {
    touched = true;
  };
  const change = () => {
    if (!installed) installed = true; // 第一次打開網站，不是更新
    else if (!touched && Date.now() - opened < 10000) location.reload();
    else onReady();
  };
  const check = () => {
    if (!document.hidden) sw.getRegistration().then((reg) => reg?.update()).catch(() => {});
  };
  const events = ['pointerdown', 'keydown'];
  events.forEach((name) => addEventListener(name, touch, true));
  sw.addEventListener('controllerchange', change);
  document.addEventListener('visibilitychange', check);
  return () => {
    events.forEach((name) => removeEventListener(name, touch, true));
    sw.removeEventListener('controllerchange', change);
    document.removeEventListener('visibilitychange', check);
  };
}
