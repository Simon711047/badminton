import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  addDoc,
  clearIndexedDbPersistence,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  setDoc,
  terminate,
  updateDoc,
  waitForPendingWrites,
  where,
} from 'firebase/firestore';

export function firebaseStore(channel, config, emulator) {
  const app = initializeApp(config);
  const auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence],
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  const db = initializeFirestore(app, {
    ignoreUndefinedProperties: true,
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  if (emulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }
  const mine = (uid, kind, beta) => doc(db, 'users', uid, 'data', channel(kind, beta));
  const failed = (cb) => (e) => cb(e.code || 'unknown');

  return {
    mode: 'cloud',
    onUser: (cb) =>
      onAuthStateChanged(auth, (u) => cb(u && { uid: u.uid, name: u.displayName || u.email || '球友', email: u.email })),
    async signIn() {
      if (emulator) {
        const sub = new URLSearchParams(location.search).get('as') || 'tester';
        const token = JSON.stringify({ sub, email: `${sub}@example.com`, email_verified: true, name: sub });
        return signInWithCredential(auth, GoogleAuthProvider.credential(token));
      }
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return signInWithPopup(auth, provider);
    },
    // 登出會清掉這台裝置上的暫存，所以要先確定都已上傳。
    async signOut() {
      const synced = await Promise.race([
        waitForPendingWrites(db).then(() => true),
        new Promise((r) => setTimeout(r, 5000, false)),
      ]);
      if (!synced) throw new Error('unsynced');
      await signOut(auth);
      await terminate(db);
      await clearIndexedDbPersistence(db).catch(() => {});
      location.reload();
    },
    // 還沒連上雲端、也沒有暫存時不回報「沒有資料」，避免用空白蓋掉雲端的內容。
    watch: (uid, kind, cb, onError) =>
      onSnapshot(
        mine(uid, kind),
        { includeMetadataChanges: true },
        (snap) => {
          if (snap.metadata.hasPendingWrites) return;
          if (!snap.exists() && snap.metadata.fromCache) return;
          cb(snap.exists() ? snap.data() : null);
        },
        failed(onError),
      ),
    // 離線時 setDoc 會等到連線才完成，所以不等待它。
    save(uid, kind, data, onError, beta) {
      setDoc(mine(uid, kind, beta), data).catch(failed(onError));
    },
    publish(uid, id, view, onError) {
      setDoc(doc(db, 'shares', id), { ...view, owner: uid }).catch(failed(onError));
    },
    unpublish: (id) => deleteDoc(doc(db, 'shares', id)),
    // 這個帳號的身分：admin、approved、pending、rejected，或還沒註冊的 none。
    watchAccess(uid, cb, onError) {
      let admin;
      let member;
      const tell = () => {
        if (admin) cb({ status: 'admin', canPropose: true, isAdmin: true });
        else if (admin === false && member !== undefined) {
          cb({ status: member?.status || 'none', canPropose: member?.status === 'approved' && !!member.canPropose, isAdmin: false });
        }
      };
      const listen = (path, set) =>
        onSnapshot(
          doc(db, path, uid),
          { includeMetadataChanges: true },
          (snap) => {
            if (!snap.exists() && snap.metadata.fromCache) return;
            if (snap.metadata.hasPendingWrites) return;
            set(snap);
            tell();
          },
          failed(onError),
        );
      const offs = [listen('admins', (s) => (admin = s.exists())), listen('members', (s) => (member = s.exists() ? s.data() : null))];
      return () => offs.forEach((off) => off());
    },
    register: (user, name, note) =>
      setDoc(doc(db, 'members', user.uid), {
        name, note, email: user.email, status: 'pending', canPropose: false, createdAt: Date.now(),
      }),
    watchMembers: (cb, onError) =>
      onSnapshot(collection(db, 'members'), (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), failed(onError)),
    review: (id, patch) => updateDoc(doc(db, 'members', id), patch),
    // 需求會給其他人看，沒有設定名字的帳號只留 @ 前面，不露出 email。
    sendRequest: (user, text) =>
      addDoc(collection(db, 'requests'), { uid: user.uid, name: user.name.split('@')[0].slice(0, 100), text, status: 'new', createdAt: Date.now() }),
    // uid 留空時看所有人的需求，核准過的帳號都讀得到。
    watchRequests: (uid, cb, onError) =>
      onSnapshot(
        uid ? query(collection(db, 'requests'), where('uid', '==', uid)) : collection(db, 'requests'),
        (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((x, y) => y.createdAt - x.createdAt)),
        failed(onError),
      ),
    watchShare: (id, cb, onError) =>
      onSnapshot(doc(db, 'shares', id), (snap) => cb(snap.exists() ? snap.data() : null), failed(onError)),
  };
}
