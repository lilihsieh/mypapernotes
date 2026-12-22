# Margin 雙語論文閱讀器

## 在 Mac 上開始閱讀

1. 將整個壓縮檔解開，放進你想長期保留的資料夾。請把自己的 PDF 和書庫備份放在專案資料夾外。
2. 本機版需要 Node.js 22 或更新版本。若電腦尚未安裝，請從 [Node.js 官網](https://nodejs.org/en/download) 取得 LTS 版。程式不會自動安裝軟體或開通付費服務。
3. 按兩下 `Start-Margin.command`。啟動器會在這台電腦開啟 [Margin 本機版](http://127.0.0.1:43186/)。閱讀時可將「終端機」視窗縮小。結束服務可在該視窗按 Control + C。
4. 如果常用 Safari，請在 Safari 開啟上方固定網址並加入書籤。平常使用同一個瀏覽器、使用者設定檔和網址。避免使用私密瀏覽。改用 `localhost` 或不同連接埠會開啟另一個書庫。

如果無法雙擊啟動，請在「終端機」輸入 `cd`，空一格後把解壓縮的資料夾拖進視窗，按 Return，再輸入 `npm start` 並開啟上方本機網址。無須執行 `npm install`。請勿直接雙擊 `public/index.html`。

## 從原網站搬移書庫

**先備份，再移轉。** 請保留原網站的資料及下載的備份檔，直到你在新環境確認所有內容。

1. 用原本讀論文的瀏覽器和網址開啟 Margin，核對篇數。若看到空書庫，先回到有資料的瀏覽器、網址或已安裝的 App。
2. 等待正在進行的匯入或編輯完成。在首頁點「書庫設定」→「匯出整個書庫」，確認下載完成。檔名為 `Margin-Library-日期.marginbackup`。
3. 在準備長期使用的本機版或新網址開啟「書庫設定」→「還原備份」，選取上一步的檔案。新環境若已有資料，先另外備份一份。
4. 核對預覽的論文和資料夾數量，再按一次「合併並還原」。等進度達到 100% 後重新整理。核對原始 PDF、筆記、畫線、資料夾和譯文。
5. 之後定期匯出新備份到專案以外的安全位置。原網站、本機版與新網址的內容不會自動同步。

備份包含現有 PDF 的完整位元組、擷取文字、內容註記、筆記、畫線、翻譯、書籤、閱讀位置、AI 紀錄及資料夾。若舊紀錄本來就沒有 PDF，會保留可用的文字和筆記，還原前會提示。備份未加密，請勿分享或上傳至程式碼儲存庫。Gemini 金鑰及連線憑證不會備份。

還原會保留既有論文。重複 ID 會產生論文副本，重名資料夾會加上編號。同一份檔案只需還原一次。閱讀偏好只在空白書庫還原。若空間不足，請保留原書庫和備份，在有足夠空間的環境重新匯入。

## 安裝和離線使用

- 首次開啟後，在「書庫設定」確認顯示「離線閱讀已就緒」。之後可離線開啟已匯入的 PDF、看譯文、編輯筆記及整理資料夾。
- 在「書庫設定」可按「要求持久化儲存」。瀏覽器決定是否核准。清除網站資料、重置瀏覽器或遺失裝置仍可能讓書庫消失。
- Mac Safari 可選「檔案」→「加入 Dock」。Chrome 或 Edge 可在「書庫設定」點「安裝 Margin」。若安裝後書庫是空的，請在 App 內從備份還原一次，再固定使用同一入口。
- 每次更換版本前先備份。更新後關閉舊版所有分頁與獨立 App，再重新開啟。新版本只替換網站自身的離線資源。

## Gemini 選用功能

一般閱讀、備份與還原不需要 Google 帳號。新翻譯、提問和研究卡需要網路。按「連接 Gemini」，使用自己已確認為 Free tier、沒有啟用帳單的專案金鑰。若無法確認方案或系統要求付費，請先停止設定。Margin 無法從金鑰判斷實際計費狀態，也無法保證免費額度。

啟用後，請求會透過本機服務或自己的 Pages Function 把所需文字和問題送至 Google。PDF 原檔不會隨 AI 請求傳送。瀏覽器分頁使用最長 8 小時的加密連線資訊，本機服務重新啟動後需重新連接 Gemini。若遇到連線問題，既有檔案與筆記仍可使用。

## 使用 GitHub 和 Cloudflare Pages 部署

只有需要獨立網路網址時才需要這一步。預設的 Pages 網址可供訪客開啟，各自使用各自瀏覽器中的書庫。若只想自己使用，可維持 Mac 本機版。若網站也要限制登入，需另外設定存取控制。私人 GitHub 儲存庫只限制原始碼的存取。

1. 在自己的 GitHub 建立私人儲存庫，將解壓後的檔案及子資料夾放到儲存庫根目錄。`package.json`、`functions/`、`lib/`、`public/` 和 `scripts/` 應該在同一層。保留隱藏檔 `.gitignore`。不要只上傳 ZIP，請先檢查沒有加入 PDF、備份、金鑰或個人資料。
2. 在 Cloudflare 的 Workers & Pages 建立 Pages 專案，選擇匯入現有 Git 儲存庫，只授權需要的專案。使用以下設定。

| 設定 | 值 |
| --- | --- |
| Framework preset | None |
| Production branch | `main` |
| Root directory | 儲存庫根目錄 |
| Build command | `npm run build` |
| Build output directory | `public` |
| Node.js | 22 或更新版本 |

3. 若要用 Gemini，可在自己的終端機輸入 `openssl rand -hex 32`，將輸出的 64 個十六進位字元填到 Pages 正式環境的 **Variables and Secrets**，名稱為 `MARGIN_SESSION_SECRET`，類型選 Secret。這是網站用來保護連線的隨機值，與 Google API Key 分開。請勿提交到 GitHub、聊天或前端程式碼。完成後重新部署。若只需離線閱讀，可略過此設定。
4. 開啟正式 HTTPS 網址，檢查離線狀態，再依上方步驟還原書庫。請固定使用正式網址，避免在每次建置產生的不同預覽網址中分散資料。

`/api/gemini` 由 Pages Functions 處理。只部署純靜態檔案時可閱讀及管理書庫，但沒有 Gemini 後端。這個專案不需要雲端資料庫或自訂網域。

## 開發及測試

- 執行 `npm run build` 會檢查 `public/` 的部署清單、重建離線版本編號和 `public/sw.js`。新增網站資源時一併維護 `scripts/public-files.json`，請勿將私人檔案放到清單內。
- 執行 `npm test` 使用 Node.js 內建測試工具。Gemini 測試採用模擬回應，不需要金鑰。
- 執行 `npm start` 只監聽 `127.0.0.1:43186`。程式檔案由伺服器提供，書庫由瀏覽器的 IndexedDB 管理。

[Cloudflare Pages 串接 Git](https://developers.cloudflare.com/pages/get-started/git-integration/) · [Pages Functions 機密設定](https://developers.cloudflare.com/pages/functions/bindings/#secrets) · [Mac Safari 網頁 App](https://support.apple.com/en-gb/104996)
