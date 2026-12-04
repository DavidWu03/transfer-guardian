import { appendFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { contentAgent } from './content.js';
import { urlAgent } from './url.js';
import { accountAgent } from './account.js';
import { judgeAgent } from './judge.js';
import { provider } from '../llm.js';

const AUDIT = join(dirname(fileURLToPath(import.meta.url)), '..', 'logs', 'audit.jsonl');

async function timed(fn, input) {
  const t0 = Date.now();
  try {
    const r = await fn(input);
    return { ...r, ms: Date.now() - t0 };
  } catch (e) {
    // 單一 agent 失敗不得讓整個守門員失效：視為「無法判斷」並如實標示
    return { agent: fn.name, name: fn.name, score: 0, summary: `此 agent 執行失敗：${e.message}`, findings: [], source: 'error', ms: Date.now() - t0 };
  }
}

/** 協調者：平行派工給三個專家 agent，再交給裁決 agent。LLM 永遠不直接執行交易。 */
export async function analyze(input, { audit = true } = {}) {
  const t0 = Date.now();
  const [content, urlFromText, account] = await Promise.all([
    timed(contentAgent, input),
    timed(urlAgent, input),
    timed(accountAgent, input),
  ]);
  // 多模態回饋：內容 agent 從截圖轉錄出的網址，再交給連結 agent 檢查一次
  let url = urlFromText;
  if (content.extractedText) {
    const fromShot = await timed(urlAgent, { message: { text: content.extractedText } });
    if (fromShot.score > url.score) url = { ...fromShot, source: 'rules（網址取自截圖）', ms: url.ms + fromShot.ms };
  }
  const judge = await timed((i) => judgeAgent(i, content, url, account), input);
  const id = randomUUID();
  remember(id, {
    score: judge.score, action: judge.action, careIds: (judge.care || []).map((c) => c.id),
    customerId: input.customerId, payeeAccount: input.transfer?.payeeAccount,
  });
  const result = { id, content, url, account, judge, llm: provider() || 'none', totalMs: Date.now() - t0 };

  if (audit) {
    const entry = {
      ts: new Date().toISOString(),
      customerId: input.customerId,
      amount: input.transfer?.amount,
      payee: input.transfer?.payeeAccount,
      scores: { content: content.score, url: url.score, account: account.score },
      risk: judge.score,
      action: judge.action,
      llm: result.llm,
    };
    appendFile(AUDIT, JSON.stringify(entry) + '\n').catch(() => {});
  }
  return result;
}

// 伺服器端保存每次裁決，關懷提問與回報只能引用 id，前端無法竄改分數
const VERDICTS = new Map();
function remember(id, v) {
  VERDICTS.set(id, v);
  if (VERDICTS.size > 500) VERDICTS.delete(VERDICTS.keys().next().value);
}
export const getVerdict = (id) => VERDICTS.get(id);

export async function logUserDecision(entry) {
  await appendFile(AUDIT, JSON.stringify({ ts: new Date().toISOString(), userDecision: entry }) + '\n').catch(() => {});
}
