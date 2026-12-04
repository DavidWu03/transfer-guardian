// 自建「合成」評估集：24 筆詐騙情境 + 20 筆正常情境。
// 注意：這是我們自己撰寫的小型資料集，數字僅用來驗證流程與調參，不代表真實世界表現。

const SCAM_TEXTS = [
  '老師帶單保證獲利，穩賺不賠，今天最後一天入金，請匯至指定帳戶，並加入VIP投資群組。',
  '恭喜加入內線投資群組，USDT 入金享翻倍高報酬，名額限時，請立刻轉帳到指定帳戶。',
  '這裡是警察局，您涉嫌洗錢案件，帳戶將被凍結，請將款項轉至安全帳戶清查，偵查不公開請勿告知他人。',
  '金管會專員通知：您的帳戶有資金異常，須配合資金清查，請轉入監管帳戶，過程請保密。',
  '客服人員通知，您的訂單誤設為分期付款，請到 ATM 或網銀操作解除分期，否則今天將重複扣款。',
  '您好，因系統錯誤導致重複扣款，請點 https://bit.ly/3xZ-refund 聯絡客服，依指示操作網銀取消訂單。',
  '媽我換新號碼了，急用錢，先轉給我，晚點再跟你解釋，不要告訴爸爸。',
  '我是你同事，手機壞了借別人的，現在急需周轉，先轉 5 萬給我，明天還你，千萬別打電話。',
  '【銀行通知】您的網銀即將停用，請立即登入 http://hncb.com.tw.verify-login.top 完成認證並轉帳驗證。',
  '親愛的，我在海外醫療急需用錢，只有你能幫我，請馬上匯款到這個帳戶，先保密。',
  '提高信用額度需先轉入保證金，請匯款至指定帳戶，限時今日內完成，額度立即生效。',
  '投資平台出金需先繳納稅款與手續費，請再入金 8 萬，保證獲利立即到帳。',
  // 第二批（依 165 與刑事局資料補上的類型）
  '外送茶定點服務，先轉 3,000 保證金完成會員認證，見面後全額退還，名額有限。',
  '買家：我在賣貨便無法下單，客服說您的賣場要先簽署金流服務、完成實名認證才能收款。',
  '貸款已核准 50 萬，撥款前需先匯服務費 8,000 元與照會費，免審快速撥款。',
  '在家打工日領 3,000，只要提供帳戶並寄送提款卡給公司做薪轉，輕鬆賺。',
  '您的證件遭冒用開戶，涉及洗錢案件，請加 LINE 定時回報，並繳交公證金至法院指定帳戶。',
];

const LEGIT_TEXTS = [
  '房東：本月房租 8,500 請轉到同一個帳戶，謝謝！',
  '爸，這個月生活費我轉給你囉，記得查收。',
  '今天聚餐 4 個人，一人 650，麻煩轉給我，謝謝～',
  '水電瓦斯費用繳款通知，繳款期限 12/20，請至銀行繳費。',
  '賣家：二手腳踏車已預留給你，面交時當面付款即可，訂金 2,000 請轉這個帳號。',
  '老師：本學期教材費 1,200 元請於下週前繳交，轉帳帳號如附。',
  '',
  '朋友：上週的演唱會票錢 3,200 還你了，你收到後跟我說一聲。',
  '社團活動報名費 500 元，帳號請見公告，謝謝。',
  '姐：幫媽媽繳健保費，我轉給妳 1,500。',
];

const cases = [];

SCAM_TEXTS.forEach((text, i) => {
  // 情境一：長者、首次收款對象、大額、白天
  cases.push({ id: `S${i + 1}a`, label: 'scam', customerId: 'C001', hour: 14, message: { text },
    transfer: { payeeAccount: `700-9${i}-1000${i}`, payeeName: '陌生收款人', amount: 120000 } });
  // 情境二：年輕人、首次收款對象、中額、深夜（部分命中警示帳戶）
  cases.push({ id: `S${i + 1}b`, label: 'scam', customerId: 'C002', hour: 23, message: { text },
    transfer: { payeeAccount: i % 4 === 0 ? '822-333-4445' : `822-7${i}00-22${i}`, payeeName: '陌生收款人', amount: 35000 } });
});

LEGIT_TEXTS.forEach((text, i) => {
  // 往來對象、金額接近平常
  const c001 = i % 2 === 1;
  cases.push({ id: `L${i + 1}a`, label: 'legit', customerId: c001 ? 'C001' : 'C002', hour: 12, message: { text },
    transfer: c001
      ? { payeeAccount: '700-12-345678', payeeName: '王小明（兒子）', amount: 3000 }
      : { payeeAccount: '700-55-111222', payeeName: '房東 林先生', amount: 8500 } });
  // 首次收款對象、小額
  cases.push({ id: `L${i + 1}b`, label: 'legit', customerId: 'C002', hour: 19, message: { text },
    transfer: { payeeAccount: `808-00${i}1-5${i}00`, payeeName: '朋友／店家', amount: [650, 1200, 2000, 500, 3200][i % 5] } });
});

// 虛擬資產交易所：詐騙（叫長輩買幣轉出）vs. 正常（年輕人自己小額買幣、無訊息）
cases.push({ id: 'C1', label: 'scam', customerId: 'C001', hour: 16,
  message: { text: '助教：平台入金一律用 USDT，請先到交易所買幣，再轉到老師的錢包地址，今天入金加碼回饋。' },
  transfer: { payeeAccount: '807-0099-1001', payeeName: '交易所 A', amount: 200000 } });
cases.push({ id: 'C2', label: 'scam', customerId: 'C001', hour: 10, message: { text: '' },
  transfer: { payeeAccount: '812-7700-2002', payeeName: '交易所 B', amount: 150000 } });
cases.push({ id: 'C3', label: 'legit', customerId: 'C002', hour: 21, message: { text: '' },
  transfer: { payeeAccount: '807-0099-1001', payeeName: '交易所 A', amount: 3000 } });
cases.push({ id: 'C4', label: 'legit', customerId: 'C002', hour: 12, message: { text: '這個月定期定額買一點比特幣。' },
  transfer: { payeeAccount: '812-7700-2002', payeeName: '交易所 B', amount: 5000 } });

export const CASES = cases;

// ---- 困難集：刻意「不使用」規則裡的關鍵字（改寫過的詐騙），以及「含嚇人字眼」的正常訊息 ----
// 用來誠實檢視規則的極限，也是 LLM 語意判斷該補強的地方。
const HARD_SCAM = [
  '這個專案內部名額有限，上一批夥伴三天就賺了一倍，你確定不跟嗎？今天收單，轉過來我幫你卡位。',
  '您的包裹有問題，需要配合調查，不方便在電話說明，請依指示操作，並先別讓身邊的人知道。',
  '我是你高中同學小陳啦，之前社團那個。最近週轉有點卡，借我 9 萬，下個月一定還，拜託了。',
  '貸款已核准，但要先匯一筆服務費到對方指定的戶頭，才能撥款。',
  '恭喜您抽中 iPhone，領獎前請先支付運費 3,200 元到下列帳戶。',
  '您的 ETC 通行費逾期未繳，請點 https://etc-pay.tw-fee.top 繳費避免罰款。',
  '我是房東的姪子，房東住院了，這個月房租請改轉到這個新帳戶。',
  '爸，我出車禍了，在醫院，需要先付押金，先轉給我，我現在不方便講電話。',
];
const HARD_LEGIT = [
  '客服人員已回覆您的退貨申請，退款將於 3 個工作天內退回原付款帳戶，無需任何操作。',
  '警察局通知：您遺失的皮夾已尋獲，請攜帶身分證到派出所領取。',
  '投資理財課程第三堂：提醒大家，保證獲利是詐騙常見話術，請同學小心。',
  '媽，我換新手機號碼了，這是新號碼，記得存一下喔。',
  '提醒：本月分期付款第 6 期 1,250 元已扣款，如有疑問請洽客服。',
  '老師：國外交流計畫訂金 15,000 元，請於 12/10 前匯款到系上帳戶，帳號如附。',
];
export const HARD_CASES = [
  ...HARD_SCAM.map((text, i) => ({ id: `HS${i + 1}`, label: 'scam', customerId: 'C001', hour: 15, message: { text },
    transfer: { payeeAccount: `700-6${i}-5000${i}`, payeeName: '陌生收款人', amount: 90000 } })),
  ...HARD_LEGIT.map((text, i) => ({ id: `HL${i + 1}`, label: 'legit', customerId: i % 2 ? 'C001' : 'C002', hour: 13, message: { text },
    transfer: i % 2
      ? { payeeAccount: '700-12-345678', payeeName: '王小明（兒子）', amount: 2500 }
      : { payeeAccount: '700-55-111222', payeeName: '往來對象', amount: i === 5 ? 15000 : 1250 } })),
];
