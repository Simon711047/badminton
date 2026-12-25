// Firebase 專案的網頁設定。這些值本來就會出現在網頁裡，不是密碼；資料由 firestore.rules 保護。
// 改成 null 時，網站以「試用模式」執行：不用登入，資料只存在這個瀏覽器。
export const firebaseConfig = {
  apiKey: 'AIzaSyCV3nG_NVOsxfWl1T-bK2HMDt2TvSoQIGQ',
  authDomain: 'badminton-737d3.firebaseapp.com',
  projectId: 'badminton-737d3',
  storageBucket: 'badminton-737d3.firebasestorage.app',
  messagingSenderId: '324253891325',
  appId: '1:324253891325:web:45307e13acba0c81911c94',
};
