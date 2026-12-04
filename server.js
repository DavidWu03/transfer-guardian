import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, logUserDecision, getVerdict } from './agents/coordinator.js';
import { reassess } from './agents/judge.js';
import { SCENARIOS } from './data/scenarios.js';
import { CUSTOMERS, REPORTED_ACCOUNTS } from './data/mock.js';
import { provider } from './llm.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
// 預設只聽本機；要給別台機器存取（例如雲端預覽）才設 HOST=0.0.0.0
const HOST = process.env.HOST || '127.0.0.1';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Host 白名單：擋 DNS rebinding（偽造 Host 與 Origin 讓兩者相同）。雲端預覽請用 ALLOWED_HOSTS 加上自己的網域
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', ...String(process.env.ALLOWED_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean)]);
const hostOk = (req) => ALLOWED_HOSTS.has(String(req.headers.host || '').replace(/:\d+$/, '').toLowerCase());
const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);

// POST 防護：只收 JSON（其他網站無法用簡單表單跨站送出），且 Origin 必須是本站。
// 沒有 Origin 的請求（curl 等非瀏覽器）不會有跨站請求偽造的問題，所以放行，但仍受 Host 白名單與限流限制
function postGuard(req) {
  if (!String(req.headers['content-type'] || '').includes('application/json')) return '只接受 application/json';
  const origin = req.headers.origin;
  if (origin) {
    try { if (new URL(origin).host !== req.headers.host) return '來源不被允許'; } catch { return '來源不被允許'; }
  }
  return null;
}

// 依來源 IP 限流：分析（會呼叫付費 LLM）每分鐘 30 次，其他 POST 每分鐘 120 次；一個人打滿不會影響其他人
const buckets = new Map();
function rateLimited(req, kind, max) {
  const key = `${kind}:${req.socket.remoteAddress}`;
  const now = Date.now();
  const list = (buckets.get(key) || []).filter((t) => now - t < 60_000);
  if (list.length >= max) { buckets.set(key, list); return true; }
  list.push(now);
  buckets.set(key, list);
  if (buckets.size > 5000) buckets.clear();
  return false;
}

const CHOICES = new Set(['ok', 'cancel', 'cool', 'family', '165', 'human', 'report']);

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/api/scenarios') {
      // 讓前端的隱私說明顯示「實際」使用的服務與處理範圍，而不是寫死
      const p = provider();
      const profile = String(process.env.BEDROCK_MODEL_ID || '').split('.')[0];
      const llmInfo = p === 'bedrock'
        ? { provider: 'AWS Bedrock', scope: { us: '美國區域', eu: '歐洲區域', apac: '亞太區域', global: '全球任一 AWS 商業區域' }[profile] || '單一區域' }
        : p === 'anthropic' ? { provider: 'Anthropic API', scope: 'Anthropic 的伺服器' } : null;
      return send(res, 200, { scenarios: SCENARIOS, customers: CUSTOMERS, llm: p || 'none', llmInfo });
    }
    if (url.pathname.startsWith('/api/') && !hostOk(req)) return send(res, 403, { error: 'Host 不被允許' });
    if (req.method === 'POST') {
      const bad = postGuard(req);
      if (bad) return send(res, 403, { error: bad });
      if (url.pathname !== '/api/analyze' && rateLimited(req, 'post', 120)) return send(res, 429, { error: '請求太頻繁，請稍後再試' });
    }
    if (req.method === 'POST' && url.pathname === '/api/analyze') {
      if (rateLimited(req, 'analyze', 30)) return send(res, 429, { error: '請求太頻繁，請稍後再試' });
      const input = JSON.parse(await readBody(req));
      return send(res, 200, await analyze(input));
    }
    if (req.method === 'POST' && url.pathname === '/api/decision') {
      // 稽核欄位白名單：不接受任意 JSON
      const b = JSON.parse(await readBody(req, 10_000));
      const prev = getVerdict(b.id);
      if (!prev || !CHOICES.has(b.userChoice)) return send(res, 400, { error: '無效的紀錄' });
      await logUserDecision({ id: b.id, userChoice: b.userChoice, action: prev.action, risk: prev.score });
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/care') {
      // 數位關懷提問：依伺服器保存的裁決 + 使用者回答重新評估（只升不降、每筆只能回答一次、必須答完）
      const { id, answers } = JSON.parse(await readBody(req, 10_000));
      const prev = getVerdict(id);
      if (!prev) return send(res, 404, { error: '找不到這筆分析，請重新按「確認轉帳」' });
      if (prev.answered) return send(res, 409, { error: '這筆分析已回答過關懷提問' });
      const next = reassess(prev, answers);
      if (next.error) return send(res, 400, next);
      const from = prev.score;
      Object.assign(prev, { score: next.score, action: next.action, answered: true });
      await logUserDecision({ id, care: answers, from, to: next.score, action: next.action });
      return send(res, 200, next);
    }
    if (req.method === 'POST' && url.pathname === '/api/report') {
      // 模擬金融聯防：只有被判為冷靜期／暫停的交易可以回報，每筆一次。
      // 正式環境需多人回報、權重衰減與人工覆核，避免惡意灌報（見 README）。
      const { id } = JSON.parse(await readBody(req, 10_000));
      const prev = getVerdict(id);
      if (!prev?.payeeAccount) return send(res, 404, { error: '找不到這筆分析' });
      if (!['delay', 'block_and_notify'].includes(prev.action)) return send(res, 400, { error: '只有高風險交易可以回報' });
      if (prev.reported) return send(res, 409, { error: '這筆已回報過' });
      prev.reported = true;
      REPORTED_ACCOUNTS.add(prev.payeeAccount);
      await logUserDecision({ id, reported: prev.payeeAccount });
      return send(res, 200, { ok: true, account: prev.payeeAccount, total: REPORTED_ACCOUNTS.size });
    }
    if (req.method === 'POST' && url.pathname === '/api/reset') {
      // 清空聯防名單只允許本機（示範用），或明確設定 DEMO_RESET=1
      if (!isLoopback(req) && process.env.DEMO_RESET !== '1') return send(res, 403, { error: '只允許在本機重置示範資料' });
      REPORTED_ACCOUNTS.clear();
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? '/index.html' : url.pathname;
      const file = normalize(join(PUBLIC, rel));
      if (!file.startsWith(PUBLIC + sep)) return send(res, 403, 'forbidden', 'text/plain');
      try {
        return send(res, 200, await readFile(file), MIME[extname(file)] || 'application/octet-stream');
      } catch {
        return send(res, 404, 'not found', 'text/plain');
      }
    }
    send(res, 405, { error: 'method not allowed' });
  } catch (e) {
    send(res, 400, { error: String(e.message).slice(0, 200) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`轉帳守門員 http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}   LLM: ${provider() || 'none（純規則模式）'}`);
});
