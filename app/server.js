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

class SkillUnavailable extends Error {}

async function withTestSession(check) {
  const login = await localPost('/api/session/login', { username: 'skill-check' });
  if (!login.ok) {
    await login.text();
    throw new SkillUnavailable(`模擬登入回傳 HTTP ${login.status}。`);
  }
  const cookies = login.headers.getSetCookie();
  const session = cookies.find((cookie) => cookie.startsWith('sim_session='));
  const cookie = session?.split(';')[0];
  const key = cookie && `session:${cookie.slice('sim_session='.length)}`;
  try {
    return await check({ cookies, session, cookie, key, ...(await login.json()) });
  } finally {
    if (key) await redis.del(key);
  }
}

function observation(label, expected, actual, passed = actual === expected) {
  return { label, expected, actual, passed };
}

async function readTestProfile(key) {
  const stored = await redis.get(key);
  if (!stored) throw new SkillUnavailable('測試工作階段無法讀取。');
  return JSON.parse(stored).displayName ?? null;
}

const markup = '<b>Sandbox</b>';
const skills = {
  async sanitization_csp() {
    const response = await fetch(base, { signal: AbortSignal.timeout(5000) });
    const header = response.headers.get('Content-Security-Policy');
    const directives = header?.split(';').map((item) => item.trim()) ?? [];
    await response.text();
    if (!response.ok) throw new SkillUnavailable(`首頁回傳 HTTP ${response.status}。`);
    return [
      observation('HTML 標記已編碼', '&lt;b&gt;Sandbox&lt;/b&gt;', encodeHtml(markup)),
      observation('首頁限制腳本來源', "script-src 'self'",
        directives.find((item) => item.startsWith('script-src ')) ?? '缺少 script-src'),
      observation('禁止物件及外部嵌入', "object-src 'none'；frame-ancestors 'none'",
        ['object-src', 'frame-ancestors'].map((name) =>
          directives.find((item) => item.startsWith(name + ' ')) ?? `缺少 ${name}`).join('；')),
    ];
  },
  httponly_cookie() {
    return withTestSession(({ cookies, session }) => {
      const hasHttpOnly = (value) => /;\s*HttpOnly(?:;|$)/i.test(value);
      const hint = cookies.find((value) => value.startsWith('sim_ui_hint='));
      return [
        observation('工作階段 Cookie 具 HttpOnly', 'Set-Cookie 包含 HttpOnly',
          session ? (hasHttpOnly(session) ? 'Set-Cookie 包含 HttpOnly' : 'Set-Cookie 缺少 HttpOnly') :
            '未收到 sim_session'),
        observation('介面提示 Cookie 可讀', 'Set-Cookie 未設定 HttpOnly',
          hint ? (hasHttpOnly(hint) ? 'Set-Cookie 包含 HttpOnly' : 'Set-Cookie 未設定 HttpOnly') :
            '未收到 sim_ui_hint'),
      ];
    });
  },
  csrf_protection() {
    return withTestSession(async ({ cookie, key, csrfToken }) => {
      if (!key || !csrfToken) throw new SkillUnavailable('模擬登入未提供工作階段或 CSRF Token。');
      let previousName = await readTestProfile(key);
      const showName = (value) => value ?? '尚未設定';
      const cases = [
        { label: '缺少工作階段', status: 401, headers: {} },
        { label: '缺少 Token', status: 403, headers: { cookie } },
        { label: '錯誤 Token', status: 403, headers: { cookie, 'X-CSRF-Token': 'invalid' } },
        { label: '正確 Token', status: 200, headers: { cookie, 'X-CSRF-Token': csrfToken } },
      ];
      const evidence = [];
      for (const testCase of cases) {
        // Use a different value for each attempt so a previous write cannot mask a later failure.
        const displayName = `Skill check · ${testCase.label}`;
        const response = await localPost('/api/profile/update', { displayName }, testCase.headers);
        await response.text();
        if (response.status >= 500) {
          throw new SkillUnavailable(`個人資料 API 回傳 HTTP ${response.status}。`);
        }
        const stored = await readTestProfile(key);
        const expectedName = testCase.status === 200 ? displayName : previousName;
        previousName = stored;
        evidence.push(
          observation(`${testCase.label}回傳 ${testCase.status}`,
            `HTTP ${testCase.status}`, `HTTP ${response.status}`),
          observation(`${testCase.label}後的 Redis 顯示名稱`,
            showName(expectedName), showName(stored), stored === expectedName),
        );
      }
      return evidence;
    });
  },
  async rate_limit() {
    const key = `rate:skill:${randomUUID()}`;
    try {
      const attempts = [];
      for (let index = 0; index <= limit; index += 1) {
        attempts.push(await consumeRate(key));
      }
      const allowed = attempts.slice(0, limit).filter((result) => result.allowed).length;
      const ttls = attempts.map(({ ttl }) => ttl);
      return [
        observation('前 30 次允許', '30 / 30 次允許', `${allowed} / 30 次允許`),
        observation('第 31 次受限', '拒絕', attempts[limit].allowed ? '允許' : '拒絕'),
        observation('計數器具有 60 秒有效期限', '每筆 TTL 大於 0 且不超過 60 秒',
          `實測 TTL 範圍 ${Math.min(...ttls)}–${Math.max(...ttls)} 秒`,
          ttls.every((ttl) => ttl > 0 && ttl <= windowSeconds)),
      ];
    } finally {
      await redis.del(key);
    }
  },
};

async function runSkill(name) {
  const startedAt = new Date().toISOString();
  const timer = performance.now();
  let result;
  try {
    const evidence = await skills[name]();
    const checks = Object.fromEntries(evidence.map(({ label, passed }) => [label, passed]));
    result = { status: evidence.every(({ passed }) => passed) ? 'PASS' : 'WARN', checks, evidence };
  } catch (error) {
    console.error('Skill check failed:', name, error.message);
    const reason = error instanceof SkillUnavailable ? error.message : '本機服務或測試所需資源無法使用。';
    result = { status: 'UNVERIFIED', checks: {}, evidence: [], reason };
  }
  return { name, startedAt, finishedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - timer), ...result };
}

app.post('/api/test/run-skills', async (req, res) => {
  const names = req.body?.skills ?? Object.keys(skills);
  if (!Array.isArray(names) || !names.length || names.length > 4 ||
      names.some((name) => typeof name !== 'string' || !Object.hasOwn(skills, name))) {
    return res.status(400).json({ error: '請指定有效的 Skill。' });
  }
  const results = await Promise.all([...new Set(names)].map(runSkill));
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
