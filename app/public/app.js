'use strict';

const byId = (id) => document.getElementById(id);
const definitions = {
  sanitization_csp: {
    title: '留言文字與 CSP',
    scope: '編碼函式與首頁 HTTP 標頭。可用 Playwright 另驗瀏覽器的留言 DOM。',
    goal: '確認留言以文字顯示，並檢查首頁 CSP。',
    items: ['無害 HTML 標記轉為實體編碼', '腳本來源僅限同源', '禁止物件及頁面嵌入'],
  },
  httponly_cookie: {
    title: '工作階段 Cookie',
    scope: '登入回應的 Set-Cookie 屬性。',
    goal: '確認工作階段與介面提示 Cookie 的讀取權限。',
    items: ['sim_session 設有 HttpOnly', 'sim_ui_hint 可供介面讀取'],
  },
  csrf_protection: {
    title: '保護個人資料更新',
    scope: '本機個人資料 API 回應與獨立測試工作階段的 Redis 資料。',
    goal: '確認個人資料更新同時需要工作階段與正確 Token。',
    items: ['缺少工作階段回傳 401', '缺少或錯誤 Token 回傳 403', '正確 Token 回傳 200', '驗證每次回應後的 Redis 資料'],
  },
  rate_limit: {
    title: '留言額度與等待時間',
    scope: '隔離的 Redis 計數規則與 TTL。',
    goal: '確認 Redis 固定視窗限制每 60 秒最多 30 筆留言。',
    items: ['前 30 次通過', '第 31 次受限', '計數器具有效期限'],
  },
};
const cards = new Map();
const results = new Map();
let csrfToken;
let running = false;
let refreshing = false;
const timeFormat = new Intl.DateTimeFormat('zh-TW', { timeStyle: 'medium' });
const statusLabels = { PASS: 'PASS', WARN: 'WARN', UNVERIFIED: '未驗證' };

function formatTiming(startedAt, finishedAt, durationMs) {
  const start = '開始 ' + timeFormat.format(new Date(startedAt));
  if (!finishedAt) return start;
  const finish = '完成 ' + timeFormat.format(new Date(finishedAt));
  return `${start} · ${finish} · ${durationMs} ms`;
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

async function request(route, body, headers = {}, signal) {
  const response = await fetch(route, body === undefined ? {} : {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`HTTP ${response.status} · ${data.error}`);
  return data;
}

for (const [name, definition] of Object.entries(definitions)) {
  const card = element('article');
  const title = element('h3', definition.title);
  const badge = element('span', '待執行');
  badge.className = 'badge';
  badge.setAttribute('role', 'status');
  title.append(badge);

  const details = element('details');
  details.open = true;
  const list = element('ul');
  for (const item of definition.items) list.append(element('li', item));
  details.append(element('summary', '測試說明'), element('h4', '測試目標'),
    element('p', definition.goal), element('h4', '測試項目'), list);

  const button = element('button', '執行此檢查');
  button.setAttribute('aria-label', `執行${definition.title}`);
  button.addEventListener('click', () => runSkills([name]));
  const id = element('code', name);
  id.className = 'check-id';
  const scope = element('p', definition.scope);
  scope.className = 'check-scope';
  const timing = element('p');
  timing.className = 'check-timing';
  timing.hidden = true;
  const checks = element('div');
  checks.hidden = true;
  card.append(title, id, scope, details, button, timing, checks);
  byId('skill-list').append(card);
  cards.set(name, { badge, details, button, timing, checks });
}

function diagnosticResults() {
  return [...results.values()].filter(({ status }) => status === 'PASS' || status === 'WARN');
}

function renderResult(card, result) {
  const { status, startedAt, finishedAt, durationMs, evidence, reason } = result;
  card.badge.textContent = statusLabels[status];
  card.badge.className = `badge ${status.toLowerCase()}`;
  card.timing.textContent = formatTiming(startedAt, finishedAt, durationMs);
  if (status === 'UNVERIFIED') {
    card.checks.replaceChildren(element('p', reason));
  } else {
    const list = element('ul');
    list.className = 'check-evidence';
    for (const { label, expected, actual, passed } of evidence) {
      const item = element('li');
      item.append(element('strong', `${passed ? '通過' : '待確認'} · ${label}`),
        element('span', `預期 ${expected}`), element('span', `實際 ${actual}`));
      list.append(item);
    }
    card.checks.replaceChildren(list);
  }
  card.checks.hidden = false;
}

async function runOne(name) {
  const startedAt = new Date().toISOString();
  const timer = performance.now();
  const card = cards.get(name);
  card.badge.textContent = '執行中';
  card.badge.className = 'badge running';
  card.timing.textContent = formatTiming(startedAt);
  card.timing.hidden = false;
  try {
    const data = await request('/api/test/run-skills', { skills: [name] }, {}, AbortSignal.timeout(15000));
    const result = data.results?.[0];
    if (result?.name !== name || !Object.hasOwn(statusLabels, result.status) ||
        !Number.isFinite(Date.parse(result.startedAt)) || !Number.isFinite(Date.parse(result.finishedAt)) ||
        !Number.isFinite(result.durationMs) || !Array.isArray(result.evidence)) {
      throw new Error('沒有收到這項檢查的執行結果。');
    }
    return result;
  } catch (error) {
    return { name, status: 'UNVERIFIED', startedAt, finishedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - timer),
      reason: error.name === 'TimeoutError' ? '本機檢查逾時。' : error.message };
  }
}

async function runSkills(names) {
  if (running) return;
  running = true;
  byId('run-all').disabled = true;
  byId('diagnose').disabled = true;
  byId('analysis').hidden = true;

  const progress = byId('progress-bar');
  const status = byId('runner-status');
  progress.max = names.length;
  progress.value = 0;
  byId('run-progress').hidden = false;
  for (const [name, card] of cards) {
    card.button.disabled = true;
    if (names.includes(name)) {
      results.delete(name);
      card.badge.textContent = '排隊中';
      card.badge.className = 'badge';
      card.timing.hidden = true;
      card.checks.hidden = true;
    }
  }

  const count = { PASS: 0, WARN: 0, UNVERIFIED: 0 };
  try {
    for (const [index, name] of names.entries()) {
      status.textContent = `已結束 ${index} / ${names.length} · 正在執行${definitions[name].title}`;
      const result = await runOne(name);
      results.set(name, result);
      renderResult(cards.get(name), result);
      count[result.status] += 1;
      progress.value = index + 1;
    }
    status.textContent = `已結束 ${names.length} / ${names.length} · ${count.PASS} 通過 · ${count.WARN} 待確認 · ${count.UNVERIFIED} 未驗證`;
  } finally {
    running = false;
    byId('run-all').disabled = false;
    byId('diagnose').disabled = diagnosticResults().length === 0;
    for (const card of cards.values()) card.button.disabled = false;
  }
}

byId('run-all').addEventListener('click', () => runSkills([...cards.keys()]));
byId('collapse').addEventListener('click', () => {
  for (const card of cards.values()) card.details.open = false;
});
byId('expand').addEventListener('click', () => {
  for (const card of cards.values()) card.details.open = true;
});
byId('diagnose').addEventListener('click', async () => {
  const button = byId('diagnose');
  const output = byId('analysis');
  button.disabled = true;
  output.hidden = false;
  output.textContent = '診斷中…';
  try {
    const data = await request('/api/ai/analyze', { results: diagnosticResults() });
    output.textContent = data.analysis;
  } catch (error) {
    output.textContent = error.message;
  } finally {
    button.disabled = running || diagnosticResults().length === 0;
  }
});

async function refreshAudit() {
  if (refreshing) return;
  refreshing = true;
  try {
    const { redis, rate, entries } = await request('/api/test/audit');
    byId('redis-status').textContent = `Redis ${redis} · 留言計數 ${rate.count} / ${rate.limit} · 剩餘 ${rate.ttl} 秒`;
    const rows = entries.map(({ at, mode, status, text }) => {
      const row = element('tr');
      const time = new Date(at).toLocaleString('zh-TW');
      row.append(...[time, mode, status, text].map((value) => element('td', String(value))));
      return row;
    });
    if (!rows.length) {
      const row = element('tr');
      const cell = element('td', '目前無留言紀錄');
      cell.colSpan = 4;
      row.append(cell);
      rows.push(row);
    }
    byId('audit-rows').replaceChildren(...rows);
  } catch (error) {
    byId('redis-status').textContent = error.message;
  } finally {
    refreshing = false;
  }
}
byId('refresh').addEventListener('click', refreshAudit);
byId('reset').addEventListener('click', async () => {
  try {
    await request('/api/test/reset-rate', {});
    byId('reset-status').textContent = '已重置留言速率計數器。';
    await refreshAudit();
  } catch (error) {
    byId('reset-status').textContent = error.message;
  }
});

function handleForm(id, output, submit) {
  byId(id).addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    const status = byId(output);
    button.disabled = true;
    status.textContent = '處理中…';
    try {
      status.textContent = await submit(Object.fromEntries(new FormData(form)));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

handleForm('comment', 'comment-output', async (data) => {
  try {
    const result = await request('/api/comment', data);
    return result.output;
  } finally {
    refreshAudit();
  }
});
handleForm('login', 'login-output', async (data) => {
  const result = await request('/api/session/login', data);
  csrfToken = result.csrfToken;
  const cookieNames = document.cookie.split(';').map((cookie) => cookie.trim().split('=')[0]);
  return `以 ${result.username} 登入。介面可讀 Cookie：${cookieNames.join('、') || '無'}`;
});
handleForm('profile', 'profile-output', async ({ displayName, token }) => {
  const value = token === 'wrong' ? 'invalid' : token === 'valid' ? csrfToken : undefined;
  const headers = value ? { 'X-CSRF-Token': value } : {};
  const result = await request('/api/profile/update', { displayName }, headers);
  return `HTTP 200 · 顯示名稱已更新為 ${result.displayName}`;
});
refreshAudit();
setInterval(refreshAudit, 2000);
