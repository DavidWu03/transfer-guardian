// 全部為「合成的示範資料」，不含任何真實個資、帳號或詐騙集團資訊。

export const CUSTOMERS = {
  C001: {
    id: 'C001',
    name: '王淑芬',
    age: 72,
    avgTransfer: 2500,
    maxTransfer: 15000,
    knownPayees: [
      { account: '700-12-345678', name: '王小明（兒子）' },
      { account: '013-5566-0001', name: '臺北自來水事業處' },
      { account: '700-88-200200', name: '大安社區管委會' },
    ],
    family: { name: '王小明（兒子）', phone: '09xx-xxx-123' },
  },
  C002: {
    id: 'C002',
    name: '陳柏翰',
    age: 24,
    avgTransfer: 1800,
    maxTransfer: 12000,
    knownPayees: [
      { account: '700-55-111222', name: '房東 林先生' },
      { account: '822-0033-4455', name: '室友 張同學' },
    ],
    family: { name: '陳媽媽', phone: '09xx-xxx-456' },
  },
};

// 模擬「警示帳戶」清單（實務上來自警政／聯徵等通報）
export const WARNING_ACCOUNTS = new Set([
  '812-0012-3456',
  '013-8800-1122',
  '822-333-4445',
]);

// 模擬「虛擬資產交易所入金專戶」（虛構名稱，非真實業者）。
// 依遠東銀行統計，近 4 成詐騙贓款轉入交易所，且平均 6.29 分鐘即轉走一半；假投資也常要求被害人先到交易所買幣。
export const EXCHANGE_ACCOUNTS = {
  '807-0099-1001': '（模擬）虛擬資產交易所 A 入金專戶',
  '812-7700-2002': '（模擬）虛擬資產交易所 B 入金專戶',
};

// 模擬「金融聯防」：其他客戶在守門員中回報的可疑帳戶（存在記憶體，重啟即清空）
export const REPORTED_ACCOUNTS = new Set();

// 官方網域（用來比對仿冒）
export const OFFICIAL_DOMAINS = [
  'hncb.com.tw',
  '165.npa.gov.tw',
  'line.me',
  'post.gov.tw',
  'esunbank.com',
  'cathaybk.com.tw',
  'ctbcbank.com',
  'taishinbank.com.tw',
  'fubon.com',
  'momoshop.com.tw',
  'shopee.tw',
];

// 品牌關鍵字：網域含這些字，但不是官方網域 → 疑似冒用。
// 長品牌名用「標籤包含」比對（cathaybk-tw、esunbank-login、hncbsecure 都能抓到）；
// 短而容易誤判的字（line、post、gov、momo、165）只比對完整標籤（避免 airline、washingtonpost 誤判）。
export const BRAND_LONG = ['hncb', 'huanan', 'cathay', 'esun', 'ctbc', 'taishin', 'fubon', 'shopee', 'linepay', 'momoshop'];
export const BRAND_KEYWORDS = [
  'hncb', 'huanan', 'line', '165', 'post', 'esun', 'cathay',
  'ctbc', 'taishin', 'fubon', 'momo', 'shopee', 'gov',
];

export const SHORTENERS = [
  'bit.ly', 'reurl.cc', 'tinyurl.com', 'pse.is', 'lihi.cc', 't.ly',
  'cutt.ly', 'is.gd', 'shorturl.at',
];

export const RISKY_TLDS = [
  'top', 'xyz', 'vip', 'icu', 'cc', 'cfd', 'sbs', 'click', 'shop',
  'work', 'live', 'buzz', 'site', 'online',
];

// 模擬黑名單與網域註冊天數（實務上接 165 反詐騙／WHOIS 服務）
export const BLACKLIST_DOMAINS = new Set([
  'hncb-secure.top',
  'invest-vip168.com',
  'line-gov.cc',
  'verify-login.top',
]);

export const DOMAIN_AGE_DAYS = {
  'hncb-secure.top': 3,
  'invest-vip168.com': 9,
  'line-gov.cc': 5,
  'verify-login.top': 2,
};
