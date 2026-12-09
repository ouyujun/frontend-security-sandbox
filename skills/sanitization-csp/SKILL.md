---
name: sanitization-csp
description: 驗證自有專案的文字輸出與 Content Security Policy（CSP）。用於審查使用者輸入如何渲染、判讀本機 HTTP 標頭，或執行專案既有的 Playwright 防禦回歸測試。
---

# 文字輸出與 CSP 驗證

## 找出驗證入口

1. 讀取目前 repo 的 README、前端輸出程式碼、CSP 設定與既有測試。從使用者或專案文件取得一個明確的本機測試入口和預期政策。
2. 沙盒範例使用 `http://127.0.0.1:8080/`。其他專案使用自己的本機開發頁面、測試資料和既有防禦測試。只使用回環位址，檢查固定頁面並確認回應仍來自該本機來源。
3. 若服務、測試資料或命令尚未就緒，完成可用的程式碼檢視，並列出缺少的執行證據。

## 選擇執行環境

先確認 Cline 實際執行命令的終端機和 Python 環境。原生 Windows PowerShell 使用 `.venv\Scripts`，macOS、Linux 或 VS Code 的 WSL 工作區使用 `.venv/bin`。同一台 Windows 電腦若是以 WSL 開啟專案，請選 WSL 指令，並從該終端機確認沙盒首頁可連線。虛擬環境需在所選系統內建立。

其他專案請沿用該 repo 的測試指令。只有在驗證本沙盒時，才用下方的 Playwright 範例。

## 驗證

| 項目 | 通過所需證據 |
| --- | --- |
| 文字輸出 | 既有測試能證明無害的標記字串在指定文字欄位中以文字呈現，且輸出區沒有生成對應 DOM 元素。可另指出程式碼使用的文字渲染或編碼位置。 |
| CSP | 實際 HTML 回應包含生效的 `Content-Security-Policy` 標頭，且指令符合該專案預期。若只有 `Content-Security-Policy-Report-Only`，記為 `WARN` 並說明它僅回報。 |
| 沙盒規格 | 首頁 CSP 包含 `script-src 'self'`、`object-src 'none'`、`frame-ancestors 'none'`。兩種留言預覽以文字顯示，安全模式提供 HTML 實體編碼結果。 |

在沙盒首頁可用且 Python Playwright 環境已準備好時，從沙盒 repo 根目錄執行：

### Windows PowerShell

```powershell
.\.venv\Scripts\python.exe skills/sanitization-csp/check.py
```

### macOS、Linux 或 WSL

```sh
.venv/bin/python skills/sanitization-csp/check.py
```

找不到該環境的 Python 或 Chromium 時，回報缺少的依賴並標為「未驗證」。

同資料夾的 [check.py](check.py) 使用沙盒專用的頁面和表單。執行一次會新增兩筆測試留言紀錄並消耗兩次留言額度。若遇 `429`，回報額度已滿，由操作者決定何時重跑。

## 回報

每項列出 `PASS`、`WARN` 或「未驗證」，附預期、實際證據及相關測試或檔案。實際執行符合預期才標 `PASS`，實際結果不符時標 `WARN`，缺少可執行環境或測試時標「未驗證」。分別說明程式碼檢視和瀏覽器實測的結果。
