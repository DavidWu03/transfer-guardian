import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, logUserDecision, getVerdict } from './agents/coordinator.js';
import { reassess } from './agents/judge.js';
import { SCENARIOS } from './data/scenarios.js';
import { CUSTOMERS, REPORTED_ACCOUNTS } from './data/mock.js';
import { provider } from './llm.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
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

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/api/scenarios') {
      return send(res, 200, { scenarios: SCENARIOS, customers: CUSTOMERS, llm: provider() || 'none' });
    }
    if (req.method === 'POST' && url.pathname === '/api/analyze') {
      const input = JSON.parse(await readBody(req));
      return send(res, 200, await analyze(input));
    }
    if (req.method === 'POST' && url.pathname === '/api/decision') {
      await logUserDecision(JSON.parse(await readBody(req, 10_000)));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/care') {
      // 數位關懷提問：依伺服器保存的裁決 + 使用者回答重新評估（只升不降）
      const { id, answers } = JSON.parse(await readBody(req, 10_000));
      const prev = getVerdict(id);
      if (!prev) return send(res, 404, { error: '找不到這筆分析，請重新按「確認轉帳」' });
      const next = reassess(prev, answers);
      const from = prev.score;
      Object.assign(prev, { score: next.score, action: next.action });
      await logUserDecision({ id, care: answers, from, to: next.score, action: next.action });
      return send(res, 200, next);
    }
    if (req.method === 'POST' && url.pathname === '/api/report') {
      // 模擬金融聯防：回報可疑收款帳戶，之後轉給同一帳戶的交易會被加重判斷
      const { id } = JSON.parse(await readBody(req, 10_000));
      const prev = getVerdict(id);
      if (!prev?.payeeAccount) return send(res, 404, { error: '找不到這筆分析' });
      REPORTED_ACCOUNTS.add(prev.payeeAccount);
      await logUserDecision({ id, reported: prev.payeeAccount });
      return send(res, 200, { ok: true, account: prev.payeeAccount, total: REPORTED_ACCOUNTS.size });
    }
    if (req.method === 'POST' && url.pathname === '/api/reset') {
      REPORTED_ACCOUNTS.clear();
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET') {
      const rel = url.pathname === '/' ? '/index.html' : url.pathname;
      const file = normalize(join(PUBLIC, rel));
      if (!file.startsWith(PUBLIC)) return send(res, 403, 'forbidden', 'text/plain');
      try {
        return send(res, 200, await readFile(file), MIME[extname(file)] || 'application/octet-stream');
      } catch {
        return send(res, 404, 'not found', 'text/plain');
      }
    }
    send(res, 405, { error: 'method not allowed' });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`轉帳守門員 http://localhost:${PORT}   LLM: ${provider() || 'none（純規則模式）'}`);
});
