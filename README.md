# 前端防禦驗證沙盒

在本機驗證留言輸出、CSP、HttpOnly Cookie、CSRF 與 Redis 限流。使用 Docker Compose v2 與 curl 啟動。Docker 只將 Web 服務發布到主機的 `127.0.0.1:8080`，Redis 留在 Compose 網路內。

```sh
./start.sh
```

開啟 [前端防禦驗證沙盒](http://127.0.0.1:8080/)，點選「一鍵執行全部 Skill」。留言表單提供 `secure` 的 HTML 實體編碼與 `vulnerable` 的原始來源預覽。兩種輸出皆以文字顯示。模擬登入接受測試名稱，CSRF Token 由網頁保存在當前頁面記憶體。Audit 會記錄有效格式的留言請求，包括受限請求，請使用測試資料。

## Playwright

```sh
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m playwright install chromium
python skills/sanitization-csp/check.py
```

已有可用的 Chromium 時，可設定 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指向其執行檔。其他檢查與 API 指令見 [Skill 說明](skills/README.md)。

## AI 診斷

在專案根目錄建立 `.env` 並設定 `AI_API_KEY`。可選填 `AI_BASE_URL` 與 `AI_MODEL`，預設是 `https://api.openai.com/v1` 和 `gpt-4.1-mini`。重新執行 `./start.sh` 後，執行 Skill 並點選「AI 診斷目前結果」。伺服器僅傳送 Skill 名稱及 PASS／WARN 結果。API Key 用於伺服器的上游請求授權。

## 停止

```sh
./stop.sh
```

Redis 使用容器內的暫存狀態，停止並移除容器時會清除目前的測試記錄。
