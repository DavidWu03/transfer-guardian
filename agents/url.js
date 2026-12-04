import {
  OFFICIAL_DOMAINS, BRAND_KEYWORDS, BRAND_LONG, SHORTENERS, RISKY_TLDS, BLACKLIST_DOMAINS, DOMAIN_AGE_DAYS,
} from '../data/mock.js';

// 網址字元限定 ASCII：中文訊息常把網址和中文黏在一起（「請點https://x.top完成認證」），遇到第一個非 ASCII 字元就截斷
const URL_CHARS = "[A-Za-z0-9\\-._~:/?#@!$&*+,;=%]";
const URL_RE = new RegExp(
  `https?://${URL_CHARS}+|\\b(?:[a-z0-9-]+\\.)+(?:com|net|org|top|xyz|vip|icu|cc|tw|me|cfd|sbs|click|shop|work|live|buzz|site|online)\\b(?:/${URL_CHARS}*)?`,
  'gi',
);

export function extractUrls(text) {
  return [...new Set((text.match(URL_RE) || []).map((u) => u.replace(/[.,;:!?]+$/, '')))];
}

// 官方網域：完全相同或為其子網域；.gov.tw 為政府限定註冊，一律視為官方
const isOfficial = (host) => OFFICIAL_DOMAINS.some((o) => host === o || host.endsWith(`.${o}`)) || host.endsWith('.gov.tw');

function hostOf(u) {
  try {
    return new URL(/^https?:\/\//i.test(u) ? u : `http://${u}`).hostname.toLowerCase();
  } catch {
    return u.toLowerCase();
  }
}

function regDomain(host) {
  const p = host.split('.');
  if (p.length >= 3 && ['com', 'org', 'gov', 'net', 'edu'].includes(p[p.length - 2]) && p[p.length - 1] === 'tw') {
    return p.slice(-3).join('.');
  }
  return p.slice(-2).join('.');
}

function lev(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

export function analyzeUrl(raw) {
  const host = hostOf(raw);
  const reg = regDomain(host);
  const tld = host.split('.').pop();
  const findings = [];
  let score = 0;
  const add = (pts, label, detail, severity = 'warn') => { score += pts; findings.push({ label, detail, severity }); };

  if (isOfficial(host)) {
    return { url: raw, host, score: 0, findings: [{ label: '官方網域', detail: `${host} 屬於官方網域`, severity: 'info' }] };
  }
  if (BLACKLIST_DOMAINS.has(reg)) add(95, '命中黑名單', `${reg} 在（模擬）詐騙網域黑名單中`, 'danger');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) add(60, 'IP 位址當網址', host, 'danger');
  if (SHORTENERS.includes(reg)) add(35, '短網址，無法判斷真實目的地', reg);
  if (host.includes('xn--') || raw.includes('@')) add(40, '網址含可疑編碼／@ 符號', raw, 'danger');

  // 品牌比對用「完整標籤」而非子字串：hncb-secure.top 會命中 hncb，airline.com 不會命中 line
  const tokens = host.split(/[.-]/);
  const brand = BRAND_LONG.find((b) => tokens.some((t) => t.includes(b))) || BRAND_KEYWORDS.find((b) => tokens.includes(b));
  if (brand) {
    add(70, '疑似冒用品牌網域', `網址含「${brand}」，但註冊網域是 ${reg}，不是官方網域`, 'danger');
  } else {
    // 與官方網域只差 1–2 個字元；短網域（如 line.me）只看差 1 個字元且同後綴，並降低權重，避免誤判
    for (const o of OFFICIAL_DOMAINS) {
      const oreg = regDomain(o);
      const d = lev(reg, oreg);
      if (oreg.length >= 9 && d >= 1 && d <= 2) { add(70, '與官方網域極度相似', `${reg} 與 ${oreg} 只差幾個字元`, 'danger'); break; }
      if (oreg.length < 9 && d === 1 && reg.split('.').pop() === oreg.split('.').pop()) { add(40, '與官方網域相似', `${reg} 與 ${oreg} 只差 1 個字元`); break; }
    }
  }
  if (RISKY_TLDS.includes(tld)) add(25, '高風險網域後綴', `.${tld}`);
  if ((host.match(/-/g) || []).length >= 2 || host.length > 35) add(15, '網域結構可疑', '連字號過多或網域過長');
  if (DOMAIN_AGE_DAYS[reg] !== undefined && DOMAIN_AGE_DAYS[reg] < 30) add(30, '新註冊網域', `僅註冊 ${DOMAIN_AGE_DAYS[reg]} 天（模擬 WHOIS）`, 'danger');
  if (raw.startsWith('http://')) add(10, '未使用 HTTPS', raw);

  return { url: raw, host, score: Math.min(100, score), findings };
}

export async function urlAgent(input) {
  const text = `${input.message?.text || ''} ${input.message?.imageOcrHint || ''} ${input.message?.url || ''}`;
  const urls = extractUrls(text);
  if (!urls.length) {
    return { agent: 'url', name: '連結分析 Agent', score: 0, summary: '訊息中未偵測到連結。', findings: [], source: 'none' };
  }
  const results = urls.map(analyzeUrl);
  const worst = results.reduce((a, b) => (b.score > a.score ? b : a));
  return {
    agent: 'url',
    name: '連結分析 Agent',
    score: worst.score,
    summary: worst.score >= 50 ? `連結 ${worst.host} 高度可疑` : worst.score >= 25 ? `連結 ${worst.host} 有疑點` : '連結未發現明顯風險',
    findings: results.flatMap((r) => r.findings.map((f) => ({ ...f, detail: `${f.detail}（${r.host}）` }))),
    source: 'rules',
  };
}
