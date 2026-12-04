// 列出這個 AWS 帳號在目前 region 能用、且支援圖片輸入的 Anthropic 模型：npm run models
// 不會印出任何憑證。
import { BedrockClient, ListFoundationModelsCommand, ListInferenceProfilesCommand } from '@aws-sdk/client-bedrock';

const region = process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1';
const client = new BedrockClient({ region });
console.log(`region: ${region}`);

try {
  const fm = await client.send(new ListFoundationModelsCommand({ byProvider: 'Anthropic' }));
  const models = (fm.modelSummaries || []).filter((m) => (m.inputModalities || []).includes('IMAGE'));
  console.log('\n支援圖片的 Anthropic 模型（model ID）：');
  for (const m of models) {
    console.log(`  ${m.modelId}  ${m.modelName}  [${(m.inferenceTypesSupported || []).join(', ')}]`);
  }
  if (!models.length) console.log('  （沒有找到，可能是這個 region 沒有提供，或帳號沒有權限）');

  try {
    const ip = await client.send(new ListInferenceProfilesCommand({}));
    const profiles = (ip.inferenceProfileSummaries || []).filter((p) => /anthropic|claude/i.test(p.inferenceProfileId));
    console.log('\n跨區推論設定檔（inference profile ID，模型標示 INFERENCE_PROFILE 時要用這個）：');
    for (const p of profiles) console.log(`  ${p.inferenceProfileId}  ${p.inferenceProfileName}`);
    if (!profiles.length) console.log('  （沒有找到）');
  } catch (e) {
    console.log(`\n（無法列出 inference profile：${e.name}）`);
  }
  console.log('\n把選好的 ID 填進 .env 的 BEDROCK_MODEL_ID，再執行 npm run check。');
} catch (e) {
  console.log(`✘ ${e.name}: ${e.message.slice(0, 300)}`);
  if (/Credentials|security token|ExpiredToken|UnrecognizedClient|InvalidClientTokenId/i.test(`${e.name} ${e.message}`)) {
    console.log('→ 憑證有問題：請確認 .env 裡的 AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_SESSION_TOKEN 是從 Workshop Studio 的「Get AWS CLI credentials」複製的，且沒有過期。');
  }
  process.exit(1);
}
