# 羽球分隊

羽球排人網站。React + Vite，資料在 Firebase（Google 登入、Firestore），放在 GitHub Pages。介面文字一律用繁體中文（台灣用語）。

## 兩個版本
- `main` 是穩定版，網址根目錄。`beta` 是測試版，網址 `/beta/`。兩版的球員庫和球局分開存放。
- 自動改版只會改 `beta`。升為穩定版由管理者手動執行。

## 程式在哪裡
- `src/lib/scheduler.js`：排人演算法。`src/lib/session.js`：球局的所有操作，都是純函式。
- `src/lib/backup.js`：匯入匯出。`src/lib/store.js`：存取資料。
- `src/ui/`：畫面。`src/styles.css`：全部樣式，用 CSS 變數支援深色模式。
- `tests/unit/`：單元測試。`npm test` 和 `npm run build` 都要通過才會發布。

## 不能改變的行為
- 換場以一面場地為單位，其他場地正在打的人不能變動。
- 已公布的下一組，除非有人不能上場，不要隨意更換。
- 排人時同時減少重複隊友和重複對手，並優先讓場次公平。
- 分享連結不能出現繳費狀態、程度或類別。
- 已存資料的格式要能繼續讀取。新增欄位時，舊資料沒有該欄位也要正常運作。
- 手機寬度 320px 起不能左右捲動，按鈕至少 44px 高。

## 自動改版時不能修改
只能改 `src/`、`public/`、`tests/unit/`。以下檔案受保護：`src/firebase-config.js`、`src/lib/firebase.js`、`src/ui/Admin.jsx`、`src/ui/Register.jsx`、`src/ui/Login.jsx`。
不要新增套件、外部網址、追蹤程式，也不要把資料送到 Firebase 以外的地方。
不要為了讓測試通過而刪除或放寬既有測試；需求確實改變行為時才更新對應的測試。

## 寫法
改動越小越好，沿用現有元件和樣式。有新的排人規則就補一個單元測試。
