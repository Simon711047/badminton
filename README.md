# 羽球分隊

羽球排人、換場、記繳費的網站。手機和電腦都能用，每個帳號有自己的球員庫、設定和繳費紀錄。

第一次上線照下面的順序做。A 完成後就能登入使用，B 是自動改版，可以晚點再做。

## A. 上線

### 1. 建立 Firebase 專案
1. 到 <https://console.firebase.google.com> 建立專案，維持免費的 Spark 方案，不用開 Google Analytics。
2. 左側選單找到 Authentication，啟用 Google 登入。
3. 找到 Firestore Database，建立資料庫，選「正式版模式」，位置建議 `asia-east1`（台灣），建立後不能更改。
4. 在 Firestore 的「規則」分頁，把 `firestore.rules` 的內容整份貼上並發布。
5. 在專案設定新增一個「網頁應用程式」，把畫面上的 `firebaseConfig` 貼到 `src/firebase-config.js`。這些值不是密碼，可以公開。

### 2. 放上 GitHub Pages
1. 建立**公開**的儲存庫，把這個資料夾推到 `main`，再從 `main` 建立 `beta` 分支。
2. 儲存庫 Settings › Pages，來源選 **GitHub Actions**。
3. 到 Actions 執行「發布網站」。網址是 `https://你的帳號.github.io/儲存庫名稱/`。
4. 回到 Firebase 的 Authentication › Settings › Authorized domains，加入 `你的帳號.github.io`。

### 3. 把自己設為管理者
1. 打開網站，用你的 Google 帳號登入。
2. 到 Firebase 的 Authentication › Users，複製你的 User UID。
3. 到 Firestore 新增集合 `admins`，文件 ID 貼上那個 UID，欄位可以留空。
4. 網站的「球局」頁會出現「審核申請」，只有管理者看得到。

## B. 自動改版（測試版）

有權限的人在網站送出需求後，GitHub 大約每 30 分鐘領一筆，由 Claude Code 修改 `beta`，通過檢查才發布到測試版。

1. 在電腦的終端機執行 `claude setup-token`，用你的 Claude 訂閱登入，取得權杖。
2. 在 Firebase 對應的 Google Cloud 主控台建立服務帳戶，角色只給 **Cloud Datastore User**，下載 JSON 金鑰。
3. 儲存庫 Settings › Secrets and variables › Actions，新增兩個 Secrets：
   - `CLAUDE_CODE_OAUTH_TOKEN`：第 1 步的權杖
   - `FIREBASE_SERVICE_ACCOUNT`：第 2 步 JSON 檔的完整內容
4. 同一頁的 Variables 新增 `AUTO_CHANGE`，值為 `on`。刪掉或改成其他值就會停止自動改版。
5. 再新增 `CLAUDE_TOKEN_EXPIRES`，值為權杖的到期日，例如 `2027-12-25`。到期前 30 天起，審核申請頁會提醒管理者。

權杖一年到期。更新時重做第 1 步，換掉 `CLAUDE_CODE_OAUTH_TOKEN`，把 `CLAUDE_TOKEN_EXPIRES` 改成新的到期日，再到 Actions 執行一次「發布網站」。

權杖和金鑰只能貼在 Secrets，不要放進程式碼、聊天或信件。

### 要知道的事
- 使用的是你的 Claude 訂閱額度，24 小時最多 5 筆，可以在 `scripts/requests.mjs` 調整。
- 需求內容和修改紀錄會公開在 GitHub。
- 測試版和穩定版共用登入，測試版的程式能碰到使用者自己帳號的資料。只把提出修改的權限給你信任的人。
- 公開儲存庫 60 天沒有動靜時，GitHub 會暫停定時工作，到 Actions 重新啟用即可。

### 審查測試版
到 Actions 執行「管理測試版」：
- **把測試版升為穩定版**：測試通過後合併到 `main` 並發布。
- **把測試版還原成穩定版**：捨棄測試版的修改。

執行前可以在 GitHub 比較 `main` 和 `beta` 看改了什麼。

### 版本歷史
每次發布時，畫面程式有變動就會在 `versions` 分支的 `versions.json` 記下一個新版本。網站「球局」頁的「版本」可以切換最近各 10 個。要從網站移除某個舊版本，從那個檔案刪掉它那一段，再執行一次「發布網站」。

## 從舊網頁搬資料
在舊網頁按「複製匯出球員庫」，或用「備份與匯出」下載 JSON 檔，再到新網站「球局」頁的「匯入資料」貼上或選擇檔案。資料存在每個人自己的瀏覽器，所以要各自匯出。

## 開發
需要 Node 24。`npm install` 後：`npm run dev` 開發、`npm test` 單元測試、`npm run test:rules` 資料庫規則測試（另需 Java 25）、`npx vite build --mode demo` 產生單檔試用版。
