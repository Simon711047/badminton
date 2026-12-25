import { useEffect, useRef, useState } from 'react';

const PATHS = {
  game: 'M4 6h16v12H4zM12 6v12M4 12h16',
  roster: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.6-4 3-6 6.500-6s5.900 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.200M18 14.500c2 .8 3.100 2.700 3.500 5.500',
  schedule: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.500 2',
  pay: 'M4 7h16v11H4zM4 11h16M8 15h3',
  share: 'M12 15V4M8 7.500 12 3.500l4 4M5 12v8h14v-8',
  undo: 'M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  close: 'M6 6l12 12M18 6 6 18',
  grip: 'M4 8h16M4 12h16M4 16h16',
  pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6ZM12 13v7',
};

export const Icon = ({ name }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);

export function Sheet({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el.open) el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-body">
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="關閉">
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

export const Confirm = ({ title, body, action, danger, onYes, onClose }) => (
  <Sheet title={title} onClose={onClose}>
    <p>{body}</p>
    <div className="row end">
      <button className="btn" onClick={onClose}>取消</button>
      <button
        className={`btn ${danger ? 'danger' : 'primary'}`}
        onClick={() => {
          onClose();
          onYes();
        }}
      >
        {action}
      </button>
    </div>
  </Sheet>
);

export function Segmented({ label, value, options, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} aria-pressed={value === key} onClick={() => onChange(key)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ label, value, min, max, step = 1, unit, onChange }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="stepper">
        <button onClick={() => onChange(value - step)} disabled={value - step < min} aria-label={`${label}減少`}>−</button>
        <output>
          {value}
          <small>{unit}</small>
        </output>
        <button onClick={() => onChange(value + step)} disabled={value + step > max} aria-label={`${label}增加`}>＋</button>
      </div>
    </div>
  );
}

export function useNow(ms = 10000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export const TypeTag = ({ type }) => <span className={`tag ${type}`}>{type === 'rent' ? '長租' : '臨打'}</span>;

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    (document.querySelector('dialog[open]') || document.body).append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}
