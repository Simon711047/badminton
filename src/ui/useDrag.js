import { useEffect, useRef, useState } from 'react';

const EDGE = 80;

const HOLD = 350;

/**
 * 把一組拖到另一組上。滑鼠直接拖整張；手指要按住一下才開始，或直接拖把手，所以不影響平常滑動畫面。
 * 靠近畫面上下緣時會自動捲動。
 */
export default function useDrag({ onDrop }) {
  const [drag, setDrag] = useState(null);
  const ghost = useRef(null);
  const stop = useRef(null);
  const active = useRef(false);
  const dragged = useRef(false);
  useEffect(() => {
    // 拖著的時候畫面不能跟著捲。要事先掛好，手機瀏覽器才會理會。
    const hold = (e) => active.current && e.cancelable && e.preventDefault();
    window.addEventListener('touchmove', hold, { passive: false });
    return () => {
      window.removeEventListener('touchmove', hold);
      stop.current?.();
    };
  }, []);

  const start = (from, label) => (e) => {
    if (e.button > 0 || stop.current) return;
    const card = e.currentTarget;
    const scroller = card.closest('main');
    const pos = { x: e.clientX, y: e.clientY };
    const first = { ...pos };
    const wait = e.pointerType !== 'mouse' && !e.target.closest('.grip');
    let moved = false;
    let over = null;
    let frame = 0;
    let timer = 0;
    dragged.current = false;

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
    const begin = () => {
      moved = true;
      active.current = true;
      dragged.current = true;
      card.setPointerCapture(e.pointerId);
      setDrag({ from, over, label });
      frame = requestAnimationFrame(tick);
    };
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      pos.x = ev.clientX;
      pos.y = ev.clientY;
      if (moved || Math.hypot(pos.x - first.x, pos.y - first.y) <= 6) return;
      if (wait) stop.current();
      else begin();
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
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      active.current = false;
      setTimeout(() => (dragged.current = false));
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', cancel);
      stop.current = null;
      setDrag(null);
    };
    if (wait) timer = setTimeout(begin, HOLD);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', cancel);
  };
  const card = (from, label) => ({
    onPointerDown: start(from, label),
    onContextMenu: (e) => active.current && e.preventDefault(),
    // 拖完放開時，不要當成點了名字。
    onClickCapture: (e) => dragged.current && e.stopPropagation(),
  });
  return { drag, ghost, card };
}
