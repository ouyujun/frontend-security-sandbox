---
name: csrf-protection
description: 驗證本機個人資料更新的工作階段和 CSRF Token。
---

# csrf_protection

## 測試目標

確認個人資料更新要求有效工作階段及相符的 CSRF Token。

## 測試項目與通過標準

| 請求條件 | 預期 HTTP 狀態 | 儲存狀態 |
| --- | --- | --- |
| 缺少工作階段 Cookie | `401` | 無法存取測試工作階段 |
| 有工作階段，缺少 `X-CSRF-Token` | `403` | 顯示名稱維持原值 |
| 有工作階段，Token 錯誤 | `403` | 顯示名稱維持原值 |
| 有工作階段，Token 正確 | `200` | 從 Redis 讀回新的顯示名稱 |

Skill 使用獨立工作階段向本機 API 驗證回應，完成後清除該工作階段。
