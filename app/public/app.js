'use strict';

const byId = (id) => document.getElementById(id);
const definitions = {
  sanitization_csp: {
    goal: '確認留言以文字顯示，並檢查首頁 CSP。',
    items: ['無害 HTML 標記轉為實體編碼', '腳本來源僅限同源', '禁止物件及頁面嵌入'],
  },
  httponly_cookie: {
    goal: '確認工作階段與介面提示 Cookie 的讀取權限。',
    items: ['sim_session 設有 HttpOnly', 'sim_ui_hint 可供介面讀取'],
  },
  csrf_protection: {
    goal: '確認個人資料更新同時需要工作階段與正確 Token。',
    items: ['缺少工作階段回傳 401', '缺少或錯誤 Token 回傳 403', '正確 Token 回傳 200'],
  },
  rate_limit: {
    goal: '確認 Redis 固定視窗限制每 60 秒最多 30 筆留言。',
    items: ['前 30 次通過', '第 31 次受限', '計數器具有效期限'],
  },
};
const cards = new Map();
const results = new Map();
let csrfToken;
let running = false;
let refreshing = false;

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

async function request(route, body, headers = {}) {
  const response = await fetch(route, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(`HTTP ${response.status} · ${data.error}`);
  return data;
}

for (const [name, definition] of Object.entries(definitions)) {
  const card = element('article');
  const title = element('h3', name);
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

  const button = element('button', '執行此 Skill');
  button.setAttribute('aria-label', `執行 ${name}`);
  button.addEventListener('click', () => runSkills([name]));
  const checks = element('ul');
  checks.hidden = true;
  card.append(title, details, button, checks);
  byId('skill-list').append(card);
  cards.set(name, { badge, details, button, checks });
}

async function runSkills(names) {
  if (running) return;
  running = true;
  byId('run-all').disabled = true;
  byId('diagnose').disabled = true;
  byId('analysis').hidden = true;
  byId('runner-status').textContent = '執行中…';
  for (const [name, card] of cards) {
    card.button.disabled = true;
    if (names.includes(name)) {
      results.delete(name);
      card.badge.textContent = '執行中';
      card.badge.className = 'badge';
      card.checks.hidden = true;
    }
  }
  try {
    const data = await request('/api/test/run-skills', { skills: names });
    for (const result of data.results) {
      const card = cards.get(result.name);
      results.set(result.name, result);
      card.badge.textContent = result.status;
      card.badge.className = `badge ${result.status.toLowerCase()}`;
      card.checks.replaceChildren(...Object.entries(result.checks).map(([check, passed]) =>
        element('li', `${passed ? '通過' : '待確認'} · ${check}`)));
      card.checks.hidden = false;
    }
    byId('runner-status').textContent = `已完成 ${data.results.length} 項檢查。`;
  } catch (error) {
    byId('runner-status').textContent = error.message;
    for (const name of names) {
      const { badge } = cards.get(name);
      badge.textContent = 'WARN';
      badge.className = 'badge warn';
    }
  } finally {
    running = false;
    byId('run-all').disabled = false;
    byId('diagnose').disabled = results.size === 0;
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
    const data = await request('/api/ai/analyze', { results: [...results.values()] });
    output.textContent = data.analysis;
  } catch (error) {
    output.textContent = error.message;
  } finally {
    button.disabled = running || results.size === 0;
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
