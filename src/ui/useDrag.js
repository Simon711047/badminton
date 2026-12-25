import { useEffect, useRef, useState } from 'react';

const EDGE = 80;

/**
 * 拖把手，把一組放到另一組上。只有把手會觸發，所以不影響平常滑動畫面。
 * 靠近畫面上下緣時會自動捲動。沒有移動就放開，算是點一下。
 */
export default function useDrag({ onDrop, onTap }) {
  const [drag, setDrag] = useState(null);
  const ghost = useRef(null);
  const stop = useRef(null);
  const dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);

  const start = (from, label) => (e) => {
    if (e.button > 0 || stop.current) return;
    const handle = e.currentTarget;
    const scroller = handle.closest('main');
    const pos = { x: e.clientX, y: e.clientY };
    const first = { ...pos };
    let moved = false;
    dragged.current = false;
    let over = null;
    let frame = 0;
    handle.setPointerCapture(e.pointerId);

    const look = () => {
      const hit = document.elementFromPoint(pos.x, pos.y)?.closest('[data-group]')?.dataset.group ?? null;
      const next = hit === from ? null : hit;
      if (next !== over) {
        over = next;
        setDrag({ from, over, label });
      }
      if (ghost.current) ghost.current.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
    };
    const tick = () => {
      const box = scroller.getBoundingClientRect();
      const up = box.top + EDGE - pos.y;
      const down = pos.y - (box.bottom - EDGE);
      if (up > 0) scroller.scrollTop -= Math.min(16, up / 5);
      if (down > 0) scroller.scrollTop += Math.min(16, down / 5);
      look();
      frame = requestAnimationFrame(tick);
    };
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      pos.x = ev.clientX;
      pos.y = ev.clientY;
      if (!moved && Math.hypot(pos.x - first.x, pos.y - first.y) > 6) {
        moved = true;
        dragged.current = true;
        setDrag({ from, over, label });
        frame = requestAnimationFrame(tick);
      }
    };
    const finish = (ev) => {
      if (ev.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
      if (moved && ev.type === 'pointerup') look();
      const target = over;
      stop.current();
      if (ev.type === 'pointerup' && target != null) onDrop(from, target);
    };
    const cancel = (ev) => ev.key === 'Escape' && finish(ev);
    stop.current = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', cancel);
      stop.current = null;
      setDrag(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', cancel);
  };
  // 放到 click 才開清單，不然剛打開的清單會被同一次點擊關掉。
  const grip = (from, label) => ({
    onPointerDown: start(from, label),
    onClick: () => {
      if (!dragged.current) onTap(from);
      dragged.current = false;
    },
  });
  return { drag, ghost, grip };
}
