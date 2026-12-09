'use strict';

const express = require('express');
const { createClient } = require('redis');
const { randomUUID, randomBytes } = require('node:crypto');
const path = require('node:path');

const app = express();
const port = 8080;
const base = 'http://127.0.0.1:8080';
const redis = createClient({
  socket: {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: Number(process.env.REDIS_PORT || 6379),
  },
  disableOfflineQueue: true,
});
redis.on('error', (error) => console.error('Redis:', error.message));

const csp = "default-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  if (req.get('host') !== '127.0.0.1:8080' ||
      (req.get('origin') && req.get('origin') !== base)) {
    return res.status(403).json({ error: '只接受本機同源請求。' });
  }
  if (req.method === 'POST' && !req.is('application/json')) {
    return res.status(415).json({ error: '請使用 application/json。' });
  }
  next();
});
app.use(express.json({ limit: '16kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const rateKey = 'rate:comments';
const auditKey = 'audit:inputs';
const limit = 30;
const windowSeconds = 60;
const rateScript = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {count, redis.call('TTL', KEYS[1])}
`;

async function consumeRate(key) {
  const [count, ttl] = await redis.eval(rateScript, {
    keys: [key],
    arguments: [String(windowSeconds)],
  });
  return { count, ttl, allowed: count <= limit };
}

function encodeHtml(value) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

app.post('/api/comment', async (req, res) => {
  const { mode = 'secure', text } = req.body ?? {};
  if (!['secure', 'vulnerable'].includes(mode) || typeof text !== 'string' ||
      !text.trim() || text.length > 1000) {
    return res.status(400).json({ error: '請輸入 1 到 1000 字並選擇有效模式。' });
  }
  const rate = await consumeRate(rateKey);
  const entry = { at: new Date().toISOString(), mode, text, status: rate.allowed ? 200 : 429 };
  await redis.multi().lPush(auditKey, JSON.stringify(entry)).lTrim(auditKey, 0, 199).exec();
  if (!rate.allowed) {
    res.set('Retry-After', String(Math.max(1, rate.ttl)));
    return res.status(429).json({ error: '已達留言上限，請在視窗結束後重試。' });
  }
  // Both representations are JSON strings. The browser displays them as text.
  res.json({ mode, text, output: mode === 'secure' ? encodeHtml(text) : text });
});

const sessionSeconds = 1800;
const sessionCookie = { sameSite: 'strict', path: '/', maxAge: sessionSeconds * 1000 };
app.post('/api/session/login', async (req, res) => {
  const username = req.body?.username;
  if (typeof username !== 'string' || !username.trim() || username.length > 80) {
    return res.status(400).json({ error: '請輸入 1 到 80 字的測試名稱。' });
  }
  const id = randomUUID();
  const csrfToken = randomBytes(32).toString('hex');
  await redis.set(`session:${id}`, JSON.stringify({ username: username.trim(), csrfToken }), {
    EX: sessionSeconds,
  });
  res.cookie('sim_session', id, { ...sessionCookie, httpOnly: true });
  res.cookie('sim_ui_hint', 'signed-in', sessionCookie);
  res.json({ username: username.trim(), csrfToken });
});

app.post('/api/profile/update', async (req, res) => {
  const id = req.get('cookie')?.match(/(?:^|;\s*)sim_session=([a-f0-9-]{36})(?:;|$)/)?.[1];
  const key = id && `session:${id}`;
  const stored = key && await redis.get(key);
  if (!stored) return res.status(401).json({ error: '請先建立模擬工作階段。' });
  const session = JSON.parse(stored);
  if (req.get('X-CSRF-Token') !== session.csrfToken) {
    return res.status(403).json({ error: 'CSRF Token 缺漏或錯誤。' });
  }
  const displayName = req.body?.displayName ?? session.username;
  if (typeof displayName !== 'string' || !displayName.trim() || displayName.length > 80) {
    return res.status(400).json({ error: '顯示名稱須為 1 到 80 字。' });
  }
  session.displayName = displayName.trim();
  const updated = await redis.set(key, JSON.stringify(session), { XX: true, KEEPTTL: true });
  if (!updated) return res.status(401).json({ error: '工作階段已到期。' });
  res.json({ username: session.username, displayName: session.displayName });
});

app.post('/api/test/reset-rate', async (_req, res) => {
  await redis.del(rateKey);
  res.json({ count: 0 });
});
app.get('/api/test/audit', async (_req, res) => {
  const [ping, count, ttl, entries] = await redis.multi()
    .ping().get(rateKey).ttl(rateKey).lRange(auditKey, 0, 199).exec();
  res.json({ redis: ping, rate: { count: Number(count), ttl: Math.max(0, ttl), limit },
    entries: entries.map((entry) => JSON.parse(entry)) });
});

function localPost(route, body, headers = {}) {
  return fetch(base + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
}

async function withTestSession(check) {
  const login = await localPost('/api/session/login', { username: 'skill-check' });
  if (!login.ok) throw new Error(`模擬登入回傳 HTTP ${login.status}`);
  const cookies = login.headers.getSetCookie();
  const session = cookies.find((cookie) => cookie.startsWith('sim_session='));
  if (!session) throw new Error('缺少 sim_session Cookie。');
  const cookie = session.split(';')[0];
  try {
    return await check({ cookies, session, cookie, ...(await login.json()) });
  } finally {
    await redis.del(`session:${cookie.slice('sim_session='.length)}`);
  }
}

const markup = '<b>Sandbox</b>';
const skills = {
  async sanitization_csp() {
    const response = await fetch(base, { signal: AbortSignal.timeout(5000) });
    const directives = response.headers.get('Content-Security-Policy')?.split(';').map((item) => item.trim());
    await response.text();
    return {
      'HTML 標記已編碼': encodeHtml(markup) === '&lt;b&gt;Sandbox&lt;/b&gt;',
      '首頁限制腳本來源': response.ok && directives?.includes("script-src 'self'") === true,
      '禁止物件及外部嵌入': directives?.includes("object-src 'none'") === true &&
        directives?.includes("frame-ancestors 'none'") === true,
    };
  },
  httponly_cookie() {
    return withTestSession(({ cookies, session }) => ({
      '工作階段 Cookie 具 HttpOnly': /;\s*HttpOnly(?:;|$)/i.test(session),
      '介面提示 Cookie 可讀': cookies.some((value) => value.startsWith('sim_ui_hint=') &&
        !/;\s*HttpOnly(?:;|$)/i.test(value)),
    }));
  },
  csrf_protection() {
    return withTestSession(async ({ cookie, csrfToken }) => {
      const body = { displayName: 'Skill check' };
      const [anonymous, missing, wrong, valid] = await Promise.all([
        localPost('/api/profile/update', body),
        localPost('/api/profile/update', body, { cookie }),
        localPost('/api/profile/update', body, { cookie, 'X-CSRF-Token': 'invalid' }),
        localPost('/api/profile/update', body, { cookie, 'X-CSRF-Token': csrfToken }),
      ]);
      const statuses = [anonymous.status, missing.status, wrong.status, valid.status];
      await Promise.all([anonymous, missing, wrong, valid].map((response) => response.text()));
      return {
        '缺少工作階段回傳 401': statuses[0] === 401,
        '缺少 Token 回傳 403': statuses[1] === 403,
        '錯誤 Token 回傳 403': statuses[2] === 403,
        '正確 Token 回傳 200': statuses[3] === 200,
      };
    });
  },
  async rate_limit() {
    const key = `rate:skill:${randomUUID()}`;
    try {
      const attempts = [];
      for (let index = 0; index <= limit; index += 1) {
        attempts.push(await consumeRate(key));
      }
      return {
        '前 30 次允許': attempts.slice(0, limit).every((result) => result.allowed),
        '第 31 次受限': !attempts[limit].allowed,
        '計數器具有 60 秒有效期限': attempts.every(({ ttl }) => ttl > 0 && ttl <= windowSeconds),
      };
    } finally {
      await redis.del(key);
    }
  },
};

app.post('/api/test/run-skills', async (req, res) => {
  const names = req.body?.skills ?? Object.keys(skills);
  if (!Array.isArray(names) || !names.length || names.length > 4 ||
      names.some((name) => typeof name !== 'string' || !Object.hasOwn(skills, name))) {
    return res.status(400).json({ error: '請指定有效的 Skill。' });
  }
  const results = await Promise.all([...new Set(names)].map(async (name) => {
    try {
      const checks = await skills[name]();
      return { name, status: Object.values(checks).every(Boolean) ? 'PASS' : 'WARN', checks };
    } catch (error) {
      console.error('Skill check failed:', name, error.message);
      return { name, status: 'WARN', checks: { '檢查執行失敗': false } };
    }
  }));
  res.json({ results });
});

app.post('/api/ai/analyze', async (req, res) => {
  const key = process.env.AI_API_KEY;
  if (!key) return res.status(503).json({ error: '請先設定 AI_API_KEY。' });
  const input = req.body?.results;
  if (!Array.isArray(input) || !input.length || input.length > 4 ||
      input.some((item) => !item || typeof item.name !== 'string' ||
        !Object.hasOwn(skills, item.name) || !['PASS', 'WARN'].includes(item.status))) {
    return res.status(400).json({ error: '請先執行 Skill 並提供有效結果。' });
  }
  const results = input.map(({ name, status }) => ({ name, status }));
  try {
    const endpoint = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const upstream = await fetch(endpoint + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: process.env.AI_MODEL || 'gpt-4.1-mini',
        messages: [
          { role: 'system', content: '以繁體中文摘要本機前端防禦檢查結果。對 WARN 建議查核項目。只根據提供的結果回答。' },
          { role: 'user', content: JSON.stringify(results) },
        ],
      }),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (!upstream.ok) return res.status(502).json({ error: `AI 服務回傳 HTTP ${upstream.status}。` });
    const data = await upstream.json();
    const analysis = data.choices?.[0]?.message?.content;
    if (typeof analysis !== 'string') return res.status(502).json({ error: 'AI 服務回應格式錯誤。' });
    res.json({ analysis: analysis.replaceAll(key, '[已遮蔽]') });
  } catch {
    res.status(502).json({ error: '無法取得 AI 診斷，請檢查 AI 服務設定。' });
  }
});

app.use((error, _req, res, _next) => {
  const status = error.status >= 400 && error.status < 500 ? error.status : 503;
  if (status === 503) console.error('Request failed:', error.message);
  res.status(status).json({ error: status === 503 ? '服務暫時無法使用。' : '請求格式錯誤。' });
});

redis.connect().then(() => {
  // Docker needs an internal listener. Compose publishes only host loopback.
  const host = process.env.SANDBOX_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1';
  app.listen(port, host, () => console.log(`Listening at ${base}`));
}).catch((error) => {
  console.error('Startup failed:', error.message);
  process.exitCode = 1;
});
