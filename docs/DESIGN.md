# 設計說明

最後更新：2026-12-30。本文包括系統架構和介面設計（**假設**：Jacky 未指定範圍，因此兩者都寫）。

前端內容已對照 `index.html`，後台內容已對照私人儲存庫 `main` 的 `Code.gs`。正式後台由管理員另行部署，版本可能較舊。

## 1. 系統架構

```
學生／老師的瀏覽器
  index.html（GitHub Pages）
        │  HTTPS POST，JSON
        ▼
Google Apps Script Web App（Code.gs）
        │
        ▼
Google Sheet（帳戶、題庫、作答、功課）+ Google Drive（題目圖片）
```

| 部分 | 技術 | 位置 |
|---|---|---|
| 前端 | 單一 HTML 檔，原生 JavaScript，沒有建置步驟 | 本儲存庫 `index.html` |
| 題目圖片 | PNG | 後台的私人 Drive 資料夾；後備為本儲存庫 `images/` |
| 數學符號 | KaTeX 0.16.9，由 cdnjs 載入，以 SRI（`integrity`）核對內容 | 外部 CDN |
| 後台 | Google Apps Script | 私人儲存庫 `Code.gs` |
| 資料 | Google Sheet | 只有管理員可開啟 |

### 為何這樣設計

- **單一 HTML 檔**（約 224 KB）：毋須安裝工具，老師可直接上載更新。代價是多人同時修改容易有衝突。
- **Apps Script 和 Google Sheet**：毋須另設伺服器，資料容易查看。代價是速度和同時使用量受 Google 配額限制。

- **題庫不放在網頁內**：網頁是公開的，題目須登入後由後台提供。`SAMPLE` 只可放自擬示範題。

## 2. 前端結構

- `CONFIG.API_URL`：後台網址。留空即進入示範模式，由 `demoApi` 提供模擬資料，不會連接後台。
- `S`：全域狀態，包括用戶、題庫、作答、錯題狀態、功課和老師後台。
- `render(keep)`：按 `S.view` 重畫整個頁面。`keep` 為 `true` 時保留捲動位置。
- `api(action, data)`：所有後台請求的唯一出口。
- `T`／`t()` 和 `HWT`／`hT()`：中英文字典。後者用於功課、組別、書寫板等功能。

畫面：`login`、`setpw`（強制更改密碼）、`home`、`quiz`、`done`、`qresult`、`progress`、`mb`（錯題簿）、`teacher`。

**外部資源**：`<head>` 的 Content-Security-Policy 只准許連接 Apps Script 和載入 cdnjs 上的 KaTeX 0.16.9；圖片則准許任何 HTTPS 網址，因為題庫可填圖片網址。更新 KaTeX 版本時，要同時更改網址、`integrity` 和 CSP；加入影片或其他外部服務時，也要在 CSP 加上網域，否則瀏覽器會攔截。

**CSV 匯出**：所有儲存格經 `csvCell()` 處理。可能被 Excel 當作公式的文字，前面會加上單引號；普通數字（包括負數）不變。時間由 `csvTime()` 寫成香港時間。

## 3. 後台介面

請求內容為 `{action, token, ...資料}`。出錯時回傳 `{error}`。

| 類別 | action |
|---|---|
| 帳戶 | `login`、`changePassword` |
| 學生 | `bootstrap`、`answer`、`answers`、`mbRemove`、`images`、`hwList`、`hwStart`、`hwSubmit` |
| 老師：學生資料 | `teacher`、`teacherStudent`、`tResetPw` |
| 老師：功課 | `tHwList`、`tHwSave`、`tHwDelete`、`tHwResult` |
| 老師：組別 | `tGroupList`、`tGroupSave`、`tGroupDelete` |

主要錯誤代碼：

| 類別 | 代碼 |
|---|---|
| 登入和密碼 | `AUTH`、`BAD`、`TOOMANY`、`MUSTCHANGE`、`BADOLD`、`SHORT`、`SAME`、`COMMON` |
| 權限 | `FORBIDDEN`、`SCOPE`、`GROUPSCOPE`、`HWOWN` |
| 功課 | `ONCE`、`HWLATE`、`HWNOTOPEN`、`HWNONE`、`HWNOSTART`、`HWOLD` |

`TOOMANY` 表示同一學號登入失敗次數過多，須稍後再試；期間即使密碼正確也會拒絕。老師重設該學生的密碼後可立即登入。示範模式沒有密碼，不會出現此錯誤。

新增 action 時，後台、前端和 `demoApi` 要同時更新。

**每週自願練習人數**：`teacher` 回傳 `voluntary:{min, weeks, classes}`，由後台 `voluntary_` 按班別統計最近 8 週，前端 `volCard()` 只負責合併班別和顯示。每週由香港時間星期一開始，學生自選並作答最少 10 題不同題目才計算；`hw:` 作答、留空的題目，以及班別名稱以 `TEST` 或「測試」開頭的帳號不計。時間以答案到達後台為準，離線作答會計入上載當日的一週。舊後台不回傳此欄，網頁便不顯示這張卡。

## 4. 資料

Google Sheet 分頁：

| 分頁 | 內容 |
|---|---|
| Questions | 題目、選項、答案、解釋和課題 |
| Students | 帳戶、班別和角色；`TeachClasses` 是老師任教班別，`MustChange` 表示須更改密碼 |
| Attempts | 每次作答 |
| Assignments | 老師派發的功課；`LateStart` 表示截止後可否開始 |
| HwSessions | 每次開始和提交功課的時間 |
| MBRemoved | 學生自行移除的錯題 |
| Groups | 老師自訂的組別 |

瀏覽器的 `localStorage` 會保存登入狀態、語言、主題、未完成的測驗，以及未上載的作答。由後台提供的題目圖片只存在記憶體，不會寫入裝置。

## 5. 主要流程

### 提交作答

1. 作答先寫入裝置上的待傳清單，然後才傳送。
2. 後台確認後，才從清單刪除。
3. 失敗時顯示提示，並在恢復網絡時或每分鐘重試；進行測驗期間不會重試。
4. 重傳前先核對後台紀錄，避免重複。

此流程已用模擬後台測試，截至本文日期仍未確認真實後台的測試結果。

### 載入題目圖片

1. 後台設定圖片資料夾後，`bootstrap` 會傳回 `imgv`，前端以 `S.imgv` 記錄。
2. 前端登入後以 `images` 分批載入，每次最多 10 張，畫面上的圖片優先。
3. 網絡失敗時自動再試，之後學生也可自行按「再試」。
4. 未設定圖片資料夾時，以及個別標記為 `pub` 的圖片，改用 `images/`。

### 錯題簿

- 答錯：進入錯題簿，1 日後到期重溫。
- 答對一次：畢業並離開錯題簿。
- 再次答錯：重新加入。

規則同時存在於前端（`SRS_DAYS`、`GRAD`、`buildAttempts`）和後台（`SRS_DAYS`、`GRAD`、`srsState_`），兩邊必須一致。

### 功課

1. 老師選擇班別或自己的組別，再選題目和時限。
2. 學生按「開始」時，`hwStart` 由後台記錄開始時間、計算完結時間並傳回題目，但不包括答案。
3. 草稿保留在裝置上，每份功課獨立。換裝置後，開始時間和限時不變。
4. `hwSubmit` 交卷後，由後台計分並傳回答案和解釋。重複傳送同一次提交不會重複記錄。
5. 作答以 `hw:<功課編號>` 標記存入 Attempts，成績以第一次提交為準。
6. 有學生開始後，題目便不可更改：`tHwList` 傳回 `started`，前端鎖定題目；`tHwSave` 亦會拒絕並回傳 `HWSTARTED`。名稱、對象和時間仍可更改，換題則用「複製」。

**兼容舊版草稿**：舊網頁以 `answers` 加 `hw:<功課編號>` 提交，沒有後台計時。後台只在 `ACCEPT_OLD_HW` 開啟時，接受未設定 `LateStart` 的舊功課以此方式提交，其餘回傳 `HWOLD`。前端收到後會保留作答，待學生打開該功課時填回，再以 `hwSubmit` 交卷。

### 老師權限

`TeachClasses` 填寫任教班別，以逗號分隔；`*` 代表全部，空白代表沒有。後台在每次請求時讀取，前端只負責顯示。功課只有發佈者和 `*` 帳戶可見。

## 6. 介面設計

### 原則

- 一個畫面只突出一個主要動作。
- 對錯不能只靠顏色表達，要配合文字或符號。
- 語氣鼓勵，不責備學生。
- 切換選項時，頁面不應跳回頂部。

### 顏色

所有顏色使用 CSS 變數，不直接寫色碼，夜間模式才會正確。書寫板例外，固定使用白底。

| 變數 | 日間 | 夜間 | 用途 |
|---|---|---|---|
| `--pri` | `#4f46e5` | `#8b83ff` | 主要按鈕、已選項目 |
| `--ok` | `#119a6b` | `#3ad29f` | 正確、完成 |
| `--bad` | `#e0425a` | `#ff6b82` | 錯誤、逾期 |
| `--bg` | `#eef0f8` | `#12142a` | 頁面背景 |
| `--card` | `#ffffff` | `#1c2040` | 卡片 |
| `--ink`／`--mut` | `#1b2140`／`#6b7194` | `#eceefb`／`#9aa0c8` | 正文／次要文字 |

三個課程範疇有固定顏色：數與代數 `--c-NA`、度量圖形與空間 `--c-MSS`、數據處理 `--c-DH`。

### 版面和文字

- 內容最闊 1100 px，820 px 或以下改為單欄。
- 使用系統字型，正文 16 px，題目 18 px。
- 常用元件：`.card`、`.btn`、`.btn.soft`、`.chip`、`.tile`、`.pillst`、`.tbl`。新功能應先沿用這些元件。
- 新增文字必須同時提供中文和英文。
- 題目數學式使用 `$...$` 或 `$$...$$`。

### 操作

- 測驗和練習支援鍵盤 A 至 D；測驗可用左右方向鍵轉題，練習作答後可用 Enter 或右方向鍵到下一題。
- 手機版以 390 px 闊檢查，不可出現整頁橫向捲動。

## 7. 修改和發佈

1. 在新分支修改，不直接推送到 `main`。
2. 按[驗證步驟](../.claude/skills/verify/SKILL.md)檢查。只使用虛構學生和模擬後台。
3. 向 `main` 開 pull request，描述須列出改動摘要、影響檔案、自測方式和已知假設。
4. 由 Antigravity 審查。收到 `[CHANGES_REQUESTED]` 時先修正所有 `Blocker`，推送到同一分支並留言說明；`Nit` 屬可選。
5. 收到 `[LGTM]` 後，由 Jacky 決定合併。合併後由 GitHub Pages 發佈。
6. 後台有改動時，在 Apps Script 編輯現有部署並選「新版本」，保持網址不變。
7. 前後台都有改動時，須在 pull request 寫明發佈次序，並確保過渡期間新舊版本可以同時運作。

## 8. 待設計項目

帳戶和保安方面的項目記錄在私人儲存庫。

- 畢業學生資料刪除
- 公開試答對率的資料來源和匯入方法（Questions 分頁的 `DSE_pct_correct` 欄，前端欄位為 `pct`）
- 解說影片的欄位、存放位置和載入方式
