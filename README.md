# 前端防禦驗證沙盒

用 **Agent Skill** 檢查自有專案的文字輸出與 CSP，也可以啟動本機沙盒，讓團隊在瀏覽器操作。沙盒另示範 HttpOnly Cookie、CSRF 與 Redis 限流。

## 依作業系統開始

- [Windows 使用者](#windows-使用者) · PowerShell + Docker Compose · [安裝 Skill](#windows-手動安裝-skill) · [Playwright](#windows-playwright)
- [macOS 使用者](#macos-使用者) · 本機 Redis 或 Docker Compose · [安裝 Skill](#macos-手動安裝-skill) · [Playwright](#macos-playwright)

| 你想做什麼 | 從哪裡開始 |
| --- | --- |
| 在 Cline 使用 Skill | [安裝 Skill](#安裝-skill) |
| 用畫面實測給團隊看 | [啟動沙盒](#啟動沙盒) |
| 執行瀏覽器自動檢查 | [執行 Playwright](#執行-playwright) |

## 安裝 Skill

先在 VS Code 開啟要驗證的 repo，確認 Cline 已裝好。在該 repo 的終端機執行以下命令。使用 `npx skills` 需要 Node.js 22.20 以上。

```sh
npx skills add https://github.com/ouyujun/frontend-security-sandbox --skill sanitization-csp -a cline
```

如果 repo 需要登入，可在已取得權限的 clone 旁使用本機路徑，例如 `npx skills add ../frontend-security-sandbox --skill sanitization-csp -a cline`。安裝後，在 Cline 開新對話。可從斜線選單選擇 `/sanitization-csp`，再輸入以下指令：

> 請使用 sanitization-csp Skill 驗證目前專案的文字輸出和 CSP。先讀 README 與既有測試。依照專案的本機測試入口執行，回報預期、實際證據與 PASS／WARN／未驗證。這次只驗證，請保留原有程式碼與設定。

如果 Cline 的 Skills 清單沒有出現這一項，可以在目前專案使用 Cline 的工作區目錄手動安裝。以下假設沙盒 clone 在旁邊的資料夾。若你正在沙盒 repo 內，來源改成 `skills/sanitization-csp`。

### Windows 手動安裝 Skill

在要驗證的專案根目錄開啟 PowerShell：

```powershell
New-Item -ItemType Directory -Force .cline/skills
Copy-Item -Recurse -Force ../frontend-security-sandbox/skills/sanitization-csp .cline/skills/
```

### macOS 手動安裝 Skill

在要驗證的專案根目錄開啟終端機。Linux 或 WSL 也可使用這組指令。

```sh
mkdir -p .cline/skills
cp -R ../frontend-security-sandbox/skills/sanitization-csp .cline/skills/
```

第一次想對照範例，可以直接用這個沙盒 repo，先依下文啟動服務與準備 Playwright。在其他 repo 使用時，提供該專案的本機頁面、預期 CSP 和既有防禦測試指令。若某個項目缺少實測條件，結果會列為「未驗證」。[Skill 定義](skills/sanitization-csp/SKILL.md)

安裝後，Windows PowerShell 請用 [Windows Playwright](#windows-playwright)。macOS、Linux 或 WSL 請用 [macOS Playwright](#macos-playwright) 的命令。若從 WSL 使用，請在 WSL 內建立虛擬環境，並先確認同一終端機可連到本機沙盒。

## 啟動沙盒

先下載專案並進入根目錄。已經 clone 的話，直接進入原有目錄並更新即可。

```sh
git clone https://github.com/ouyujun/frontend-security-sandbox.git
cd frontend-security-sandbox
```

### Windows 使用者

先開啟 Docker Desktop，等 Docker 引擎就緒。接著用 PowerShell 進入專案根目錄執行：

```powershell
docker compose version
docker compose up -d --build
docker compose ps
```

確認 `web-target` 顯示運行中後，開啟 [沙盒網頁](http://127.0.0.1:8080/)。用完在同一個目錄執行：

```powershell
docker compose down
```

要執行瀏覽器自動檢查，請跳到 [Windows Playwright](#windows-playwright)。

### macOS 使用者

#### 本機 Redis

需要 Node.js 22 以上。若已用 Homebrew 安裝 Redis，在第一個終端機啟動它；Redis 已在 `127.0.0.1:6379` 執行時可直接進到下一步。

```sh
redis-server --bind 127.0.0.1 --port 6379
```

保留 Redis 視窗，在第二個終端機的專案根目錄執行：

```sh
./start.sh --local
```

看到 `Listening at http://127.0.0.1:8080` 後開啟網頁。結束時在各自的終端機按 Ctrl+C。

#### Docker Compose

Docker 引擎啟動後，先確認 `docker compose version` 能印出版本，再從 repo 根目錄執行：

```sh
./start.sh
```

Docker 將網頁繫結到主機的 `127.0.0.1:8080`，Redis 透過容器網路連線。結束時執行 `./stop.sh`，容器內的暫存測試資料會清除。

要執行瀏覽器自動檢查，請跳到 [macOS Playwright](#macos-playwright)。

### 第一次操作

1. 開啟 [http://127.0.0.1:8080/](http://127.0.0.1:8080/)，點「執行全部沙盒檢查」，查看整體進度及各卡片結果。
2. 在「手動測試」的留言表單，分別以 `secure` 和 `vulnerable` 送出預填的無害標記。比較編碼後字串與原始來源。兩個預覽都以文字顯示。
3. 在「模擬工作階段」登入，再用「更新個人資料」比較缺少、錯誤與正確 Token 的回應。預期依序是 `403`、`403`、`200`。

網頁按鈕呼叫 Express 的本機檢查 API。完整測試清單及 API 用法見 [沙盒檢查說明](skills/README.md)。

## 團隊情境與驗收

跑全部檢查時，進度條依已結束的檢查項目更新，卡片會標示等待、執行中與結果。執行條件缺失或檢查無法完成時，查看「未驗證」的原因。進度完成表示所選檢查都已結束，請再確認各卡片結果。

| 使用者情境 | 怎麼操作 | 驗收證據 |
| --- | --- | --- |
| 住戶的個人資料應由符合驗證條件的操作變更 | 跑 CSRF 檢查，或模擬登入後在手動測試依序選擇省略、錯誤及正確 Token | 省略或錯誤時回傳 `403`，正確時回傳 `200`。以檢查卡列出的儲存狀態確認拒絕時維持原值，允許時確實更新。 |
| 留言額度用完時，使用者知道何時重試 | 先跑限流檢查。也可重置沙盒留言計數後，從留言表單觀察計數與剩餘時間 | 檢查卡驗證隔離的 Redis 計數器前 30 次通過、第 31 次受限及 TTL。留言 API 的 `429` 與 `Retry-After` 屬於另一層 HTTP 證據，可在本機瀏覽器的 Network 面板確認。 |
| 公告裡的符號應保持原樣 | 在兩種留言模式送同一段無害標記，再跑 Playwright | 比對畫面文字，並確認 DOM 未生成該標記對應的元素。網頁的編碼與 CSP 檢查會另外顯示伺服器端結果。 |

以上是沙盒測試資料。套用到其他專案時，請使用該專案的本機測試頁面、測試帳號與既有測試。

## 執行 Playwright

沙盒啟動後，在專案根目錄執行。這個腳本會開啟 Chromium，操作兩種留言模式、比對畫面文字、查 DOM 及首頁 CSP。

### macOS Playwright

以下命令同樣適用於 Linux 或 WSL 的終端機。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m playwright install chromium
.venv/bin/python skills/sanitization-csp/check.py
```

### Windows Playwright

在 PowerShell 使用已安裝的 Python：

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m playwright install chromium
.\.venv\Scripts\python.exe skills/sanitization-csp/check.py
```

預期輸出 `PASS · sanitization_csp`。若收到 `429`，可在網頁重置速率計數器後重跑。已有可用 Chromium 時，可設定 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指向其執行檔。

## 常見啟動問題

| 畫面 | 怎麼處理 |
| --- | --- |
| `docker: unknown command: docker compose` | 啟用 Docker Desktop 的 Compose，或用 `./start.sh --local` |
| `ECONNREFUSED 127.0.0.1:6379` | 啟動本機 Redis，確認 `redis-cli -h 127.0.0.1 -p 6379 ping` 回傳 `PONG` |
| `Cannot find module 'express'` | 從根目錄跑 `./start.sh --local`，腳本會先執行 `npm ci` |
| 本機首頁連不上 | 保留啟動視窗並確認有印出 `Listening at http://127.0.0.1:8080` |

## AI 診斷

在 Docker 模式可於根目錄的 `.env` 設定 `AI_API_KEY`，亦可指定 `AI_BASE_URL` 及 `AI_MODEL`，再重新啟動。在本機模式，將相同設定匯出到啟動 Node 的 shell。執行網頁檢查後點選「AI 診斷目前結果」。伺服器僅送出 Skill 名稱與 PASS／WARN 結果。
