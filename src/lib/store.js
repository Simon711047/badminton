// 資料存取的唯一入口。畫面只認得這組函式，不知道背後是 Firebase 還是瀏覽器。
import { firebaseConfig } from '../firebase-config.js';

// 測試版放在網站的 /beta/ 底下，資料和穩定版分開存。
export const isBeta = /\/beta\//.test(location.pathname);
const channel = (kind, beta = isBeta) => (beta ? `beta-${kind}` : kind);

const memory = new Map();
const box = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return memory.get(key) ?? null;
    }
  },
  set(key, value) {
    memory.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* 無痕模式或空間不足時，這次開啟期間仍可使用 */
    }
  },
};

export const prefs = {
  get: (key, fallback) => box.get(`bm:pref:${key}`) ?? fallback,
  set: (key, value) => box.set(`bm:pref:${key}`, value),
};

function localStore() {
  const read = (key) => {
    try {
      return JSON.parse(box.get(`bm:${key}`));
    } catch {
      return null;
    }
  };
  return {
    mode: 'local',
    onUser(cb) {
      cb({ uid: 'local', name: '試用模式' });
      return () => {};
    },
    watchAccess(uid, cb) {
      cb({ status: 'approved', canPropose: false, isAdmin: false });
      return () => {};
    },
    watch(uid, kind, cb) {
      cb(read(channel(kind)));
      return () => {};
    },
    save: (uid, kind, data, onError, beta) => box.set(`bm:${channel(kind, beta)}`, JSON.stringify(data)),
    watchShare(id, cb) {
      cb(null);
      return () => {};
    },
  };
}

export async function openStore() {
  if (!__DEMO__) {
    const emulator = import.meta.env.VITE_EMULATOR === '1';
    if (firebaseConfig || emulator) {
      const { firebaseStore } = await import('./firebase.js');
      return firebaseStore(channel, firebaseConfig || { apiKey: 'demo', projectId: 'demo-badminton', authDomain: 'localhost' }, emulator);
    }
  }
  return localStore();
}
