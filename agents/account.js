import { CUSTOMERS, WARNING_ACCOUNTS, REPORTED_ACCOUNTS, EXCHANGE_ACCOUNTS } from '../data/mock.js';

const fmt = (n) => `NT$${Number(n).toLocaleString('en-US')}`;

// 帳號正規化：只留數字，避免加空格、少連字號、把銀行代碼分開填就繞過名單
export const normAcct = (s) => String(s || '').normalize('NFKC').replace(/\D/g, ''); // NFKC：全形數字轉半形
const inSet = (set, keys) => [...set].some((a) => keys.includes(normAcct(a)));
const findIn = (obj, keys) => Object.entries(obj).find(([a]) => keys.includes(normAcct(a)))?.[1];

export async function accountAgent(input) {
  const t = input.transfer || {};
  const c = CUSTOMERS[input.customerId];
  const findings = [];
  let score = 0;
  const add = (pts, label, detail, severity = 'warn') => { score += pts; findings.push({ label, detail, severity }); };

  if (!c) {
    return { agent: 'account', name: '帳戶與交易 Agent', score: 0, summary: '查無客戶資料，略過行為比對。', findings: [], source: 'rules' };
  }

  const amount = Number(t.amount) || 0;
  // 同時比對「帳號本身」與「銀行代碼＋帳號」兩種寫法
  const acct = normAcct(t.payeeAccount);
  const bank = normAcct(t.payeeBank);
  const keys = [acct, bank && !acct.startsWith(bank) ? bank + acct : acct].filter(Boolean);
  const warningAccount = inSet(WARNING_ACCOUNTS, keys);
  if (warningAccount) {
    add(70, '收款帳戶為警示帳戶', `${t.payeeAccount} 在（模擬）警示帳戶清單中`, 'danger');
  } else if (inSet(REPORTED_ACCOUNTS, keys)) {
    add(45, '其他客戶已回報此帳戶可疑', '金融聯防回報，待查證（模擬）', 'danger');
  }
  const known = c.knownPayees.some((p) => keys.includes(normAcct(p.account)));
  if (!known) add(20, '首次轉帳的收款對象', `${t.payeeName || t.payeeAccount} 不在常用／約定帳戶中`);
  else findings.push({ label: '常用收款對象', detail: `${t.payeeName || t.payeeAccount} 在往來名單中`, severity: 'info' });

  const ratio = amount / c.avgTransfer;
  if (ratio >= 10) add(25, '金額遠高於平常', `${fmt(amount)} 是平均單筆 ${fmt(c.avgTransfer)} 的 ${ratio.toFixed(0)} 倍`, 'danger');
  else if (ratio >= 4) add(15, '金額明顯高於平常', `${fmt(amount)} 是平均單筆的 ${ratio.toFixed(1)} 倍`);
  if (amount > c.maxTransfer) add(10, '超過歷史單筆最高', `歷史最高 ${fmt(c.maxTransfer)}`);
  if (amount >= 100000) add(10, '大額轉帳', fmt(amount));

  // 收款方是虛擬資產交易所：買幣本身合法，所以只在「首次／大額／高齡」時加權，避免誤傷一般投資人
  const exchange = findIn(EXCHANGE_ACCOUNTS, keys);
  if (exchange) {
    const why = [];
    let pts = 10;
    if (!known) { pts += 10; why.push('首次入金'); }
    if (amount >= 50000 || ratio >= 4) { pts += 10; why.push('金額偏高'); }
    if (c.age >= 65) { pts += 10; why.push('高齡客戶'); }
    add(pts, '收款方為虛擬資產交易所', `${exchange}${why.length ? `（${why.join('、')}）` : ''}；贓款轉成虛擬資產後極難追回`, why.length >= 2 ? 'danger' : 'warn');
  }

  // ATM 通路：假客服、解除分期等詐騙最常引導被害人到 ATM 操作；轉給非約定帳戶時加權
  let atmRisky = false;
  if (input.channel === 'atm' && !known) {
    add(10, '在 ATM 轉給非約定帳戶', 'ATM 是詐團最常電話指示被害人操作的通路');
    if (amount >= 10000) {
      atmRisky = true;
      findings.push({ label: 'ATM 非約定大額轉帳', detail: '不依賴答題，直接暫停並建議改到臨櫃或撥 165', severity: 'danger' });
    }
  }

  const hour = Number.isFinite(input.hour) ? input.hour : new Date().getHours();
  if (hour >= 0 && hour < 6) add(10, '深夜時段交易', `${hour}:00 前後`);
  if (c.age >= 65 && score > 0) add(5, '高齡客戶加權', `${c.age} 歲，詐騙高風險族群`, 'info');

  score = Math.min(100, score);
  return {
    agent: 'account',
    name: '帳戶與交易 Agent',
    score,
    warningAccount,
    cryptoExchange: Boolean(exchange),
    atmRisky,
    summary: score >= 60 ? '這筆交易與客戶習慣、收款帳戶風險嚴重不符' : score >= 30 ? '這筆交易與平常行為有落差' : '交易行為大致符合客戶習慣',
    findings,
    source: 'rules',
  };
}
