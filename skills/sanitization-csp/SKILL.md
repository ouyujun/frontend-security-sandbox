---
name: sanitization-csp
description: 驗證本機留言的 HTML 實體編碼、文字預覽與 CSP。
---

# sanitization_csp

## 測試目標

確認安全模式的輸出編碼與瀏覽器的文字渲染，並檢查首頁的 CSP 標頭。

## 測試項目與通過標準

| 項目 | 通過標準 |
| --- | --- |
| 輸出編碼 | `secure` 將無害 HTML 標記轉成實體編碼 |
| 文字預覽 | 瀏覽器顯示編碼結果與原始來源，兩種預覽皆無對應的 HTML 元素 |
| CSP | 首頁回傳 `script-src 'self'`、`object-src 'none'` 與 `frame-ancestors 'none'` |

網頁上的 Skill 檢查共用的編碼函式與實際首頁標頭。獨立 Playwright 腳本另透過留言表單驗證 DOM。它會新增兩筆 audit 紀錄並消耗兩次留言額度。若計數已滿，可在頁面重置後再執行。

```sh
python skills/sanitization-csp/check.py
```
