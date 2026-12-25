import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env;
const ID = 'abcdefghij0123456789';
const mail = (uid) => `${uid}@example.com`;
const as = (uid) => env.authenticatedContext(uid, { email: mail(uid), email_verified: true }).firestore();
const guest = () => env.unauthenticatedContext().firestore();
const view = (owner) => ({ owner, date: '2026-01-10', startedAt: null, names: {}, matches: [], plan: [], waiting: [] });
const member = (uid, over) => ({ name: uid, email: mail(uid), note: '', status: 'pending', canPropose: false, createdAt: 1, ...over });
const request = (uid, over) => ({ uid, name: uid, text: '字再大一點點', status: 'new', createdAt: 1, ...over });

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-badminton',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
// boss 是管理者；amy 已核准且可提修改；bob 已核准；new 待審核；bad 被拒絕
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'admins/boss'), {});
    await setDoc(doc(db, 'members/amy'), member('amy', { status: 'approved', canPropose: true }));
    await setDoc(doc(db, 'members/bob'), member('bob', { status: 'approved' }));
    await setDoc(doc(db, 'members/new'), member('new'));
    await setDoc(doc(db, 'members/bad'), member('bad', { status: 'rejected', canPropose: true }));
  });
});
afterAll(() => env.cleanup());

describe('註冊與審核', () => {
  it('可以送出自己的申請，但不能自己核准', async () => {
    await assertSucceeds(setDoc(doc(as('cat'), 'members/cat'), member('cat')));
    await assertFails(updateDoc(doc(as('cat'), 'members/cat'), { status: 'approved' }));
    await assertFails(setDoc(doc(as('dog'), 'members/dog'), member('dog', { status: 'approved' })));
    await assertFails(setDoc(doc(as('dog'), 'members/dog'), member('dog', { canPropose: true })));
    await assertFails(setDoc(doc(as('dog'), 'members/dog'), member('dog', { email: mail('boss') })));
    await assertFails(setDoc(doc(as('dog'), 'members/cow'), member('cow')));
  });
  it('只有管理者看得到所有申請並能審核', async () => {
    await assertSucceeds(getDocs(collection(as('boss'), 'members')));
    await assertSucceeds(updateDoc(doc(as('boss'), 'members/new'), { status: 'approved', canPropose: true }));
    await assertFails(getDocs(collection(as('amy'), 'members')));
    await assertFails(getDoc(doc(as('amy'), 'members/bob')));
    await assertFails(updateDoc(doc(as('amy'), 'members/new'), { status: 'approved' }));
  });
  it('沒有人能從網頁把自己變成管理者', async () => {
    for (const uid of ['amy', 'new', 'boss']) await assertFails(setDoc(doc(as(uid), `admins/${uid}`), { x: 1 }));
    await assertFails(setDoc(doc(as('boss'), 'admins/amy'), {}));
  });
});

describe('個人資料', () => {
  it('核准後可以讀寫自己的，包括測試版的資料', async () => {
    for (const kind of ['library', 'session', 'beta-library', 'beta-session']) {
      await assertSucceeds(setDoc(doc(as('bob'), `users/bob/data/${kind}`), { players: [] }));
      await assertSucceeds(getDoc(doc(as('bob'), `users/bob/data/${kind}`)));
    }
    await assertSucceeds(setDoc(doc(as('boss'), 'users/boss/data/library'), { players: [] }));
  });
  it('待審核、被拒絕、沒註冊的人不能使用', async () => {
    for (const uid of ['new', 'bad', 'nobody']) {
      await assertFails(setDoc(doc(as(uid), `users/${uid}/data/library`), { players: [] }));
      await assertFails(getDoc(doc(as(uid), `users/${uid}/data/library`)));
      await assertFails(setDoc(doc(as(uid), `shares/${ID}`), view(uid)));
    }
  });
  it('別人的資料都不能讀寫，管理者也不行', async () => {
    await setDoc(doc(as('amy'), 'users/amy/data/session'), { players: [] });
    for (const db of [as('bob'), as('boss'), guest()]) {
      await assertFails(getDoc(doc(db, 'users/amy/data/session')));
      await assertFails(setDoc(doc(db, 'users/amy/data/session'), { players: [] }));
    }
  });
});

describe('分享的賽程', () => {
  it('沒登入也能用連結看，但不能列出全部', async () => {
    await setDoc(doc(as('amy'), `shares/${ID}`), view('amy'));
    await assertSucceeds(getDoc(doc(guest(), `shares/${ID}`)));
    await assertFails(getDocs(collection(guest(), 'shares')));
    await assertFails(getDocs(collection(as('bob'), 'shares')));
  });
  it('只有建立者能修改或刪除', async () => {
    await setDoc(doc(as('amy'), `shares/${ID}`), view('amy'));
    await assertFails(setDoc(doc(as('bob'), `shares/${ID}`), view('bob')));
    await assertFails(deleteDoc(doc(as('bob'), `shares/${ID}`)));
    await assertFails(setDoc(doc(guest(), `shares/${ID}`), view('amy')));
    await assertSucceeds(deleteDoc(doc(as('amy'), `shares/${ID}`)));
  });
  it('不能冒用別人，也不能放進繳費等多餘欄位', async () => {
    await assertFails(setDoc(doc(as('bob'), `shares/${ID}`), view('amy')));
    await assertFails(setDoc(doc(as('amy'), `shares/${ID}`), { ...view('amy'), paid: true }));
  });
});

describe('修改需求', () => {
  it('只有開了權限的人可以送出', async () => {
    await assertSucceeds(addDoc(collection(as('amy'), 'requests'), request('amy')));
    await assertSucceeds(addDoc(collection(as('boss'), 'requests'), request('boss')));
    for (const uid of ['bob', 'new', 'bad']) await assertFails(addDoc(collection(as(uid), 'requests'), request(uid)));
  });
  it('核准過的帳號看得到所有人的，待審核、停用和沒登入的人看不到', async () => {
    const ref = await addDoc(collection(as('amy'), 'requests'), request('amy'));
    await assertSucceeds(getDocs(query(collection(as('amy'), 'requests'), where('uid', '==', 'amy'))));
    await assertSucceeds(getDoc(doc(as('bob'), 'requests', ref.id)));
    for (const uid of ['boss', 'amy', 'bob']) await assertSucceeds(getDocs(collection(as(uid), 'requests')));
    for (const db of [as('new'), as('bad'), guest()]) {
      await assertFails(getDocs(collection(db, 'requests')));
      await assertFails(getDoc(doc(db, 'requests', ref.id)));
    }
  });
  it('不能冒名、自改狀態或送出過長內容', async () => {
    const box = collection(as('amy'), 'requests');
    await assertFails(addDoc(box, request('bob')));
    await assertFails(addDoc(box, request('amy', { status: 'done' })));
    await assertFails(addDoc(box, request('amy', { text: 'x'.repeat(1001) })));
    const ref = await addDoc(box, request('amy'));
    await assertFails(updateDoc(ref, { status: 'done' }));
  });
});
