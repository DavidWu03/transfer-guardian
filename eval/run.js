// 用法：node eval/run.js         （純規則模式，可重現）
//       node eval/run.js --llm   （啟用 LLM，需設定金鑰）
import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const useLlm = process.argv.includes('--llm');
if (!useLlm) process.env.LLM_PROVIDER = 'none';
const { analyze } = await import('../agents/coordinator.js');
const { CASES, HARD_CASES, STRUCT_CASES } = await import('./cases.js');
const { SCENARIOS } = await import('../data/scenarios.js');

const RANK = { allow: 0, confirm: 1, delay: 2, block_and_notify: 3 };
const ge = (r, a) => RANK[r.action] >= a;
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : '—');
const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : '—');

async function score(cases) {
  // LLM 模式下並行 6 筆，避免逐筆等待
  const rows = new Array(cases.length);
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const i = next++;
      const r = await analyze(cases[i], { audit: false });
      rows[i] = { ...cases[i], score: r.judge.score, action: r.judge.action, llmUsed: String(r.content.source).startsWith('llm') };
    }
  };
  await Promise.all(Array.from({ length: useLlm ? 6 : 1 }, worker));
  return rows;
}

// 以「詐騙」為正類；分別用「介入（二次確認以上）」與「強力介入（冷靜期以上）」當預測為正的門檻
function prf(rows, level) {
  const tp = rows.filter((r) => r.label === 'scam' && ge(r, level)).length;
  const fn = rows.filter((r) => r.label === 'scam' && !ge(r, level)).length;
  const fp = rows.filter((r) => r.label === 'legit' && ge(r, level)).length;
  const tn = rows.filter((r) => r.label === 'legit' && !ge(r, level)).length;
  const precision = tp / (tp + fp);
  const recall = tp / (tp + fn);
  const f1 = (2 * precision * recall) / (precision + recall);
  return { tp, fn, fp, tn, precision, recall, f1 };
}

function section(title, note, rows) {
  const scams = rows.filter((r) => r.label === 'scam');
  const legit = rows.filter((r) => r.label === 'legit');
  const m1 = prf(rows, 1);
  const m2 = prf(rows, 2);
  const missed = scams.filter((r) => !ge(r, 1)).map((r) => `${r.id}(${r.score})`);
  const fpList = legit.filter((r) => ge(r, 1)).map((r) => `${r.id}(${r.action},${r.score})`);
  const fallbacks = useLlm ? rows.filter((r) => !r.llmUsed && r.message?.text).length : 0;
  return `## ${title}

${note}（詐騙 ${scams.length} 筆、正常 ${legit.length} 筆）

| 門檻 | 詐騙被抓到（recall） | 正常被打擾 | precision | F1 |
|---|---|---|---|---|
| 介入（二次確認以上） | ${m1.tp}/${scams.length}（${pct(m1.tp, scams.length)}） | ${m1.fp}/${legit.length}（${pct(m1.fp, legit.length)}） | ${f2(m1.precision)} | ${f2(m1.f1)} |
| 強力介入（冷靜期以上） | ${m2.tp}/${scams.length}（${pct(m2.tp, scams.length)}） | ${m2.fp}/${legit.length}（${pct(m2.fp, legit.length)}） | ${f2(m2.precision)} | ${f2(m2.f1)} |

漏網詐騙：${missed.join('、') || '無'}
被打擾的正常案例：${fpList.join('、') || '無'}
${useLlm ? `LLM 呼叫失敗而退回規則的案例：${fallbacks} 筆\n` : ''}`;
}

const base = await score(CASES);
const hard = await score(HARD_CASES);
const struct = await score(STRUCT_CASES);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const demo = [];
for (const s of SCENARIOS) {
  const input = structuredClone(s);
  if (s.mode) input.channel = s.mode;
  if (s.message.imageUrl) {
    const png = await readFile(join(ROOT, 'public', s.message.imageUrl));
    input.message.imageDataUrl = `data:image/png;base64,${png.toString('base64')}`;
  }
  const r = await analyze(input, { audit: false });
  demo.push(`| ${s.title} | ${s.badge} | ${r.judge.score} | ${r.judge.action} |`);
}

// 記錄產生條件：模型、程式版本、時間，讓結果可以被追溯
const { execSync } = await import('node:child_process');
let commit = 'unknown';
try {
  commit = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim();
  if (execSync('git status --porcelain', { cwd: ROOT }).toString().trim()) commit += '（含未提交的修改）';
} catch { /* 非 git 環境 */ }
const model = useLlm ? (process.env.BEDROCK_MODEL_ID || process.env.ANTHROPIC_MODEL || '（未設定）') : '（不使用 LLM）';

const md = `# 合成評估結果（${useLlm ? 'LLM + 規則' : '純規則'}）

- 產生時間：${new Date().toISOString()}
- 程式版本：${commit}
- 模型：${model}

> 三組資料集都是我們自己撰寫的合成案例，**不代表真實世界的準確率**；LLM 結果為單次執行，重跑會有些微差異。
> - 基本集：詐騙文字與規則關鍵字出自同一份認知，全數正確「在預期內」，只能證明流程接通；且詐騙多為陌生大額、正常多為熟人小額，帳戶訊號單獨就能分開。
> - 困難集：改寫過的詐騙話術＋含嚇人字眼的正常訊息（補規則前已被我們看過）。
> - 結構對調集：正常但「首次收款／金額偏大」、以及「小額」的詐騙，用來檢查是否只靠金額與收款人分類。

${section('基本集', '流程接通檢查', base)}
${section('困難集', '改寫話術／嚇人字眼的正常訊息', hard)}
${section('結構對調集', '正常的新對象大額轉帳、小額詐騙', struct)}
## Demo 情境

| 情境 | 類型 | 風險分數 | 處置 |
|---|---|---|---|
${demo.join('\n')}
`;
console.log(md);
await writeFile(join(ROOT, 'eval', useLlm ? 'results-llm.md' : 'results.md'), md, 'utf8');
