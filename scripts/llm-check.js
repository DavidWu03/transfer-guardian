// 檢查 LLM 是否接通：npm run check
// 只印出 provider、延遲與結果，不會印出任何金鑰。
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { provider, llmJSON } from '../llm.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const p = provider();
console.log(`provider: ${p || 'none'}`);
if (p === 'bedrock') console.log(`model: ${process.env.BEDROCK_MODEL_ID}  region: ${process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1'}`);
if (p === 'anthropic') console.log(`model: ${process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5'}`);
if (!p) {
  if (process.env.AWS_ACCESS_KEY_ID) {
    console.log('已讀到 AWS 憑證，但還沒填 BEDROCK_MODEL_ID。請先執行 npm run models 找出可用的模型 ID。');
  } else {
    console.log('沒有設定 LLM。請在 .env 填入其中一組設定（記得刪掉行首的 #）。');
  }
  process.exit(1);
}

const system = '只輸出 JSON：{"ok":true,"saw":"一句話描述你收到的內容"}';

async function step(label, args) {
  const t0 = Date.now();
  try {
    const out = await llmJSON({ system, ...args });
    console.log(`✔ ${label}（${Date.now() - t0} ms）→ ${JSON.stringify(out)}`);
    return true;
  } catch (e) {
    console.log(`✘ ${label}（${Date.now() - t0} ms）→ ${e.name}: ${e.message.slice(0, 300)}`);
    return false;
  }
}

const okText = await step('文字', { user: '測試：這是一則測試訊息。' });
let okImg = false;
try {
  const png = await readFile(join(ROOT, 'public', 'samples', 'scam-shot.png'));
  okImg = await step('圖片', { user: '請描述這張截圖的內容。', imageDataUrl: `data:image/png;base64,${png.toString('base64')}` });
} catch (e) {
  console.log(`（略過圖片測試：${e.message}）`);
}
process.exit(okText && okImg ? 0 : 1);
