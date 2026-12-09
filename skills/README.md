# 本機防禦檢查

| Skill | 測試範圍 |
| --- | --- |
| [sanitization_csp](sanitization-csp/SKILL.md) | 留言編碼、文字預覽及 CSP |
| [httponly_cookie](httponly-cookie/SKILL.md) | Cookie 標頭與瀏覽器可讀性 |
| [csrf_protection](csrf-protection/SKILL.md) | 工作階段與 Token 驗證 |
| [rate_limit](rate-limit/SKILL.md) | Redis 固定視窗限流 |

從首頁執行單項或全部 Skill。也可以使用 JSON API 執行全部檢查。

```sh
curl -fsS http://127.0.0.1:8080/api/test/run-skills \
  -H 'Content-Type: application/json' -d '{}'
```

單項檢查可將 JSON 換成 `{"skills":["rate_limit"]}`。全部測試項目成立時回傳 `PASS`。任一項不成立或執行失敗時回傳 `WARN`。
