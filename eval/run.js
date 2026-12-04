// 用法：node eval/run.js         （純規則模式，可重現）
//       node eval/run.js --llm   （啟用 LLM，需設定金鑰）
import { writeFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const useLlm = process.argv.includes('--llm');
if (!useLlm) process.env.LLM_PROVIDER = 'none';
const { analyze } = await import('../agents/coordinator.js');
const { CASES, HARD_CASES } = await import('./cases.js');
const { SCENARIOS } = await import('../data/scenarios.js');

const RANK = { allow: 0, confirm: 1, delay: 2, block_and_notify: 3 };
const ge = (r, a) => RANK[r.action] >= a;
const pct = (n, d) => `${((100 * n) / d).toFixed(1)}%`;

async function score(cases) {
  // LLM 模式下並行 6 筆，避免逐筆等待
  const rows = new Array(cases.length);
  let next = 0;
  const worker = async () => {
    while (next < cases.length) {
      const i = next++;
      const r = await analyze(cases[i], { audit: false });
      rows[i] = { ...cases[i], score: r.judge.score, action: r.judge.action, llmUsed: r.content.source.startsWith('llm') };
    }
  };
  await Promise.all(Array.from({ length: useLlm ? 6 : 1 }, worker));
  const scams = rows.filter((r) => r.label === 'scam');
  const legit = rows.filter((r) => r.label === 'legit');
  return {
    scams, legit,
    intervened: scams.filter((r) => ge(r, 1)).length,
    strong: scams.filter((r) => ge(r, 2)).length,
    fpAny: legit.filter((r) => ge(r, 1)).length,
    fpStrong: legit.filter((r) => ge(r, 2)).length,
    llmFallbacks: rows.filter((r) => useLlm && !r.llmUsed && r.message?.text).length,
    missed: scams.filter((r) => !ge(r, 1)).map((r) => r.id),
    fpList: legit.filter((r) => ge(r, 1)).map((r) => `${r.id}(${r.action})`),
  };
}

function section(title, note, s) {
  return `## ${title}

${note}

| 指標 | 結果 |
|---|---|
| 詐騙案例被介入（二次確認以上） | ${s.intervened}/${s.scams.length}（${pct(s.intervened, s.scams.length)}） |
| 詐騙案例被強力介入（冷靜期／暫停） | ${s.strong}/${s.scams.length}（${pct(s.strong, s.scams.length)}） |
| 正常案例被打擾（二次確認以上） | ${s.fpAny}/${s.legit.length}（${pct(s.fpAny, s.legit.length)}） |
| 正常案例被強力介入（冷靜期／暫停） | ${s.fpStrong}/${s.legit.length}（${pct(s.fpStrong, s.legit.length)}） |

漏網詐騙：${s.missed.join('、') || '無'}
被打擾的正常案例：${s.fpList.join('、') || '無'}
${useLlm ? `LLM 呼叫失敗而退回規則的案例：${s.llmFallbacks} 筆\n` : ''}`;
}

const base = await score(CASES);
const hard = await score(HARD_CASES);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const demo = [];
for (const s of SCENARIOS) {
  const input = structuredClone(s);
  if (s.message.imageUrl) {
    const png = await readFile(join(ROOT, 'public', s.message.imageUrl));
    input.message.imageDataUrl = `data:image/png;base64,${png.toString('base64')}`;
  }
  const r = await analyze(input, { audit: false });
  demo.push(`| ${s.title} | ${s.badge} | ${r.judge.score} | ${r.judge.action} |`);
}

const md = `# 合成評估結果（${useLlm ? 'LLM + 規則' : '純規則'}）

> 兩組資料集都是我們自己撰寫的合成案例，**不代表真實世界的準確率**。
> 基本集的詐騙文字與規則關鍵字出自同一份認知，100% 是「預期內」的結果，只能證明流程接通。
> 困難集刻意改寫詐騙話術、並放入含嚇人字眼的正常訊息，才是檢視極限的地方。

${section('基本集', `詐騙 ${base.scams.length} 筆、正常 ${base.legit.length} 筆`, base)}
${section('困難集（改寫話術／嚇人字眼的正常訊息）', `詐騙 ${hard.scams.length} 筆、正常 ${hard.legit.length} 筆`, hard)}
## Demo 情境

| 情境 | 類型 | 風險分數 | 處置 |
|---|---|---|---|
${demo.join('\n')}
`;
console.log(md);
await writeFile(join(dirname(fileURLToPath(import.meta.url)), useLlm ? 'results-llm.md' : 'results.md'), md, 'utf8');
