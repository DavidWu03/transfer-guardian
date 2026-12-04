import { appendFile } from 'node:fs/promises';
import { statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { contentAgent } from './content.js';
import { urlAgent } from './url.js';
import { accountAgent } from './account.js';
import { judgeAgent, fallbackJudge } from './judge.js';
import { provider } from '../llm.js';

const AUDIT = join(dirname(fileURLToPath(import.meta.url)), '..', 'logs', 'audit.jsonl');
// 稽核紀錄大小上限 5MB：避免被大量請求灌爆磁碟（正式環境應改用集中式日誌與輪替）
const AUDIT_MAX = 5 * 1024 * 1024;
let auditBytes = 0;
try { auditBytes = statSync(AUDIT).size; } catch { /* 尚未建立 */ }
function appendAudit(obj) {
  const line = JSON.stringify(obj) + '\n';
  const size = Buffer.byteLength(line);
  if (auditBytes + size > AUDIT_MAX) return Promise.resolve();
  auditBytes += size;
  return appendFile(AUDIT, line).catch(() => {});
}

async function timed(id, name, fn, input) {
  const t0 = Date.now();
  try {
    const r = await fn(input);
    return { ...r, ms: Date.now() - t0 };
  } catch (e) {
    // 單一 agent 失敗不得讓整個守門員失效：標示為失敗，裁決時至少升到「關懷提問」（fail-safe）
    return {
      agent: id, name, score: 0, failed: true, source: 'error', ms: Date.now() - t0,
      summary: `此 agent 執行失敗：${String(e.message).slice(0, 80)}`,
      findings: [{ label: '此 agent 執行失敗', detail: '資訊不足，建議人工覆核', severity: 'warn' }],
    };
  }
}

/** 協調者：平行派工給三個專家 agent，再交給裁決 agent。系統只產生建議與處置，不執行真實轉帳。 */
export async function analyze(input, { audit = true } = {}) {
  const t0 = Date.now();
  const [content, urlFromText, account] = await Promise.all([
    timed('content', '內容分析 Agent', contentAgent, input),
    timed('url', '連結分析 Agent', urlAgent, input),
    timed('account', '帳戶與交易 Agent', accountAgent, input),
  ]);
  // 多模態回饋：內容 agent 從截圖轉錄出的網址，再交給連結 agent 檢查一次，兩邊證據合併
  let url = urlFromText;
  if (content.extractedText) {
    const fromShot = await timed('url', '連結分析 Agent', urlAgent, { message: { text: content.extractedText } });
    if (fromShot.score > url.score) {
      url = { ...fromShot, findings: [...fromShot.findings, ...(url.findings || [])], source: 'rules（網址取自截圖）', ms: url.ms + fromShot.ms };
    }
  }
  const t1 = Date.now();
  let judge;
  try {
    // 內容分析已經很慢（>8 秒）就跳過裁決的 LLM 說明，改用模板，避免兩次呼叫串起來拖太久
    judge = { ...(await judgeAgent(input, content, url, account, { skipLLM: t1 - t0 > 8000 })), ms: Date.now() - t1 };
  } catch {
    judge = { ...fallbackJudge(content, url, account, input.channel === 'atm' ? 'atm' : 'app'), ms: Date.now() - t1 };
  }
  const id = randomUUID();
  remember(id, {
    score: judge.score, action: judge.action, careIds: (judge.care || []).map((c) => c.id),
    customerId: input.customerId, payeeAccount: input.transfer?.payeeAccount,
    answered: false, reported: false, channel: judge.channel || 'app',
  });
  const result = { id, content, url, account, judge, llm: provider() || 'none', totalMs: Date.now() - t0 };

  if (audit) {
    const entry = {
      ts: new Date().toISOString(),
      id,
      customerId: input.customerId,
      channel: judge.channel || 'app',
      amount: input.transfer?.amount,
      payee: input.transfer?.payeeAccount,
      scores: { content: content.score, url: url.score, account: account.score },
      risk: judge.score,
      action: judge.action,
      review: (judge.review || []).map((r) => r.label),
      llm: result.llm,
    };
    appendAudit(entry);
  }
  return result;
}

// 伺服器端保存每次裁決：關懷提問與回報只能引用 id，前端無法改寫分數。
// 注意：這是示範，系統沒有真實的轉帳授權閘門；正式環境應由核心系統依此裁決放行或攔阻。
const VERDICTS = new Map();
function remember(id, v) {
  VERDICTS.set(id, v);
  if (VERDICTS.size > 500) VERDICTS.delete(VERDICTS.keys().next().value);
}
export const getVerdict = (id) => (typeof id === 'string' ? VERDICTS.get(id) : undefined);

export async function logUserDecision(entry) {
  await appendAudit({ ts: new Date().toISOString(), userDecision: entry });
}
