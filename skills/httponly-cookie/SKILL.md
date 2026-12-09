---
name: httponly-cookie
description: 驗證本機模擬工作階段 Cookie 的 HttpOnly 屬性。
---

# httponly_cookie

## 測試目標

確認瀏覽器限制 JavaScript 讀取工作階段 ID，同時允許介面讀取登入提示。

## 測試項目與通過標準

| 項目 | 通過標準 |
| --- | --- |
| 工作階段 Cookie | 真實登入回應的 `sim_session` 有 `HttpOnly` |
| 介面提示 Cookie | 同一回應包含 `sim_ui_hint`，且沒有 `HttpOnly` |
| 瀏覽器手動確認 | 建立工作階段後，畫面的可讀 Cookie 名稱只列出本沙盒的 `sim_ui_hint` |

Skill 使用獨立工作階段並在結束後清理測試資料。
