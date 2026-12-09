# 本機防禦檢查

| Skill | 測試範圍 |
| --- | --- |
| [sanitization_csp](sanitization-csp/SKILL.md) | 留言編碼、文字預覽及 CSP |
| [httponly_cookie](httponly-cookie/SKILL.md) | Cookie 回應標頭的 HttpOnly 屬性 |
| [csrf_protection](csrf-protection/SKILL.md) | 工作階段、Token 與儲存結果 |
| [rate_limit](rate-limit/SKILL.md) | Redis 固定視窗限流 |

從首頁執行單項或全部 Skill。也可以使用 JSON API 執行全部檢查。

```sh
curl -fsS http://127.0.0.1:8080/api/test/run-skills \
  -H 'Content-Type: application/json' -d '{}'
```

單項檢查可將 JSON 換成 `{"skills":["rate_limit"]}`。全部測試項目成立時回傳 `PASS`。已完成的驗證有任一項不符合預期時回傳 `WARN`。服務或測試資源不可用而無法完成時回傳 `UNVERIFIED`。回應也包含開始時間、結束時間、耗時，以及各項的預期與實際值。
