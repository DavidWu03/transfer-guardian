// 可抽換的 LLM 客戶端。三種模式：
//   1. AWS Bedrock (Converse API，支援圖片)  —— 設定 BEDROCK_MODEL_ID（或 LLM_PROVIDER=bedrock）
//   2. Anthropic API                          —— 設定 ANTHROPIC_API_KEY
//   3. none                                   —— 沒有金鑰時，各 agent 退回純規則（Demo 仍可完整運作）
// LLM 只負責「語意判斷與白話說明」；是否放行／攔阻一律由確定性程式碼決定。

// 每次 LLM 呼叫的逾時；逾時就丟出錯誤，由各 agent 退回規則判斷，Demo 不會卡住
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 15000;

export function provider() {
  const FORCE = (process.env.LLM_PROVIDER || '').toLowerCase();
  if (FORCE === 'none') return null;
  if (FORCE === 'mock') return 'mock'; // 測試用：回傳 MOCK_LLM_RESPONSE，並記錄送出的 prompt
  if (FORCE === 'bedrock' || (!FORCE && process.env.BEDROCK_MODEL_ID)) return 'bedrock';
  if (FORCE === 'anthropic' || (!FORCE && process.env.ANTHROPIC_API_KEY)) return 'anthropic';
  return null;
}

function parseJSON(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('LLM 沒有回傳 JSON');
  return JSON.parse(m[0]);
}

function splitDataUrl(dataUrl) {
  const m = /^data:(image\/[a-z+.-]+);base64,(.+)$/i.exec(dataUrl || '');
  if (!m) return null;
  return { mediaType: m[1].toLowerCase(), data: m[2] };
}

async function viaAnthropic({ system, user, image }) {
  const content = [];
  if (image) {
    content.push({ type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } });
  }
  content.push({ type: 'text', text: user });
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      max_tokens: 800,
      system,
      messages: [{ role: 'user', content }],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  return json.content.map((b) => b.text || '').join('');
}

let bedrockClient;
async function viaBedrock({ system, user, image }) {
  const sdk = await import('@aws-sdk/client-bedrock-runtime');
  bedrockClient ||= new sdk.BedrockRuntimeClient({ region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1' });
  const content = [];
  if (image) {
    const format = image.mediaType.split('/')[1].replace('jpg', 'jpeg');
    content.push({ image: { format, source: { bytes: Buffer.from(image.data, 'base64') } } });
  }
  content.push({ text: user });
  const out = await bedrockClient.send(
    new sdk.ConverseCommand({
      modelId: process.env.BEDROCK_MODEL_ID,
      system: [{ text: system }],
      messages: [{ role: 'user', content }],
      // 新一代 Claude 模型已不接受 temperature 參數，只設定輸出上限
      inferenceConfig: { maxTokens: 1200 },
    }),
    { abortSignal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  return out.output.message.content.map((b) => b.text || '').join('');
}

/** 呼叫 LLM 並解析 JSON。沒有可用 provider 時回傳 null（呼叫端須自行退回規則）。 */
export async function llmJSON({ system, user, imageDataUrl }) {
  const p = provider();
  if (!p) return null;
  if (p === 'mock') {
    (globalThis.__llmCalls ||= []).push({ system, user, hasImage: Boolean(imageDataUrl) });
    return JSON.parse(process.env.MOCK_LLM_RESPONSE || '{}');
  }
  const image = splitDataUrl(imageDataUrl);
  const text = p === 'bedrock'
    ? await viaBedrock({ system, user, image })
    : await viaAnthropic({ system, user, image });
  return parseJSON(text);
}
