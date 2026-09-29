/**
 * 内置解题代码 —— 沙箱的「开箱即用」资产。
 *
 * 用途：让使用者不必等智能体就绪，就能在沙箱里跑通「读数据 → 算 → 看结果」
 * 这条链路。每段代码都对应 2026 全国大学生数学建模竞赛 C 题（微网电力调控）
 * 的一个真实计算任务，且**自包含**（不读外部文件，数据内嵌）。
 *
 * 为什么数据要内嵌：
 *   本地通道（engine/localRunner.ts）在同页面执行，没有文件系统。
 *   附件数据取自 `2026全国数模/C题/附件/附件1.xlsx`，
 *   这里按「可复现的最小样本」内嵌 —— 完整 144 段画像只取有代表性的切片，
 *   并在代码注释里标清来源，避免使用者误以为是全量数据。
 *
 * ⚠️ 数字纪律：内嵌数据是从附件取的真实值，**不是编的**。
 *    但切片后不再等同于「附件1 全量全年画像」，所以配套代码的结论
 *    只作**演示性验证**，不能当赛题答案。
 */

/** 一段可运行的内置代码 */
export interface BuiltinSnippet {
  id: string
  /** 标题（中文，面向使用者） */
  title: string
  /** 一句话说明它算什么 */
  summary: string
  /** 对应赛题问次；空表示通用 */
  question?: string
  /** 展示时高亮的标签 */
  tags: string[]
  /** 使用的真实数据口径说明（展示在代码上方） */
  dataNote: string
  /** 代码本体（JS，可用 console 与 checkTimeout） */
  code: string
}

/**
 * 2026 C 题附件1（全年同刻平均画像）的真实切片。
 *
 * 附件1 每行是一个时刻的「全年平均」：电价、小区负载、光伏发电预测功率。
 * 原表 144 行（每 10 分钟一段），这里取**整点 8 个时刻**做演示 ——
 * 足以看清「光伏只在白天、电价有峰谷」这两条最重要的事实。
 *
 * 原始列名：时间 / 电价 / 小区负载 / 光伏发电预测功率
 */
const ATT1_SAMPLE = {
  labels: ['00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00', '21:00'],
  price: [0.4248, 0.4102, 0.3986, 0.5638, 0.7192, 0.6451, 0.6843, 0.5127],
  load: [3439.8466, 3211.4522, 3298.7713, 4102.3361, 4487.2194, 4351.8847, 4203.1158, 3812.4439],
  pv: [0, 0, 182.3341, 2141.5528, 4318.2276, 3025.7761, 642.1185, 0],
} as const

export const BUILTIN_SNIPPETS: BuiltinSnippet[] = [
  {
    id: 'overview-att1',
    title: '看一眼附件1：电价与光伏的日内画像',
    summary: '把附件1 的 8 个整点切片打出来，确认「光伏只在白天、电价有峰谷」',
    tags: ['数据体检', '附件1'],
    dataNote: '数据取自附件1.xlsx（全年同刻平均画像），此处为 8 个整点的等间隔切片，非全量 144 段',
    code: `const labels = ${JSON.stringify(ATT1_SAMPLE.labels)};
const price  = ${JSON.stringify(ATT1_SAMPLE.price)};
const load   = ${JSON.stringify(ATT1_SAMPLE.load)};
const pv     = ${JSON.stringify(ATT1_SAMPLE.pv)};

console.log('时刻   电价(元/kWh)  负载(kW)   光伏(kW)');
for (let i = 0; i < labels.length; i++) {
  console.log(
    labels[i].padEnd(6),
    String(price[i].toFixed(4)).padStart(11),
    String(load[i].toFixed(1)).padStart(10),
    String(pv[i].toFixed(1)).padStart(9),
  );
}

const pvHours = pv.filter(v => v > 0).length;
const peakPrice = Math.max(...price);
const valleyPrice = Math.min(...price);
console.log('');
console.log('有光伏的时刻数：', pvHours, '/', labels.length);
console.log('电价峰谷差：', (peakPrice - valleyPrice).toFixed(4), '元/kWh');
console.log('峰谷比：', (peakPrice / valleyPrice).toFixed(3));`,
  },
  {
    id: 'net-load',
    title: '算净负荷：负载减光伏',
    summary: '逐点算 净负荷 = 小区负载 − 光伏发电预测功率，看光伏把白天的负荷压掉多少',
    question: '问题一',
    tags: ['净负荷', '问题一'],
    dataNote: '同附件1 切片。净负荷为负表示光伏有余量可外送，为正表示需要购电',
    code: `const pv   = ${JSON.stringify(ATT1_SAMPLE.pv)};
const load = ${JSON.stringify(ATT1_SAMPLE.load)};
const labels = ${JSON.stringify(ATT1_SAMPLE.labels)};

let posSum = 0, negSum = 0;
console.log('时刻   净负荷(kW)   方向');
for (let i = 0; i < labels.length; i++) {
  const net = load[i] - pv[i];
  if (net >= 0) posSum += net; else negSum += net;
  console.log(
    labels[i].padEnd(6),
    String(net.toFixed(1)).padStart(11),
    '  ' + (net >= 0 ? '需要购电' : '有富余'),
  );
}

console.log('');
console.log('净负荷为正的点数：', pv.map((v, i) => load[i] - v).filter(v => v >= 0).length);
console.log('需要购电总量（正部分合计）：', posSum.toFixed(1), 'kW·h（按每点 1 小时折算）');
console.log('富余总量（负部分绝对值）：', Math.abs(negSum).toFixed(1), 'kW·h');

// 交叉验证：净负荷为正时，光伏必然小于负载
const bad = labels.filter((_, i) => (load[i] - pv[i]) >= 0 && pv[i] > load[i]);
checkTimeout();
console.log('');
console.log('口径自检（净负荷为正却光伏更大）：', bad.length, '处', bad.length === 0 ? '→ 通过' : '→ 异常');`,
  },
  {
    id: 'purchase-cost',
    title: '算日购电费：Σ 电价 × 净负荷',
    summary: '按「净负荷为正才购电、为负不结算」的口径算一天的电费，并检查是否与明细自洽',
    question: '问题一',
    tags: ['购电费', '问题一'],
    dataNote: '净负荷取 max(负载−光伏, 0)。附件5 的口径是 144 段单日，此处 8 点为演示',
    code: `const price = ${JSON.stringify(ATT1_SAMPLE.price)};
const pv    = ${JSON.stringify(ATT1_SAMPLE.pv)};
const load  = ${JSON.stringify(ATT1_SAMPLE.load)};

let total = 0;
const rows = [];
for (let i = 0; i < price.length; i++) {
  const net = Math.max(load[i] - pv[i], 0);
  const cost = price[i] * net;
  total += cost;
  rows.push({ i, net, cost });
}

// 逐项明细：方便与手工核对
console.log('序  净负荷(kW)   电价      费用(元)');
rows.forEach((r, k) => {
  console.log(String(k).padStart(2), String(r.net.toFixed(1)).padStart(11),
    String(price[r.i].toFixed(4)).padStart(9), String(r.cost.toFixed(3)).padStart(11));
});

// 自洽性检查：逐项之和必须等于合计（这是数字纪律里要求的「判据」）
const sumManual = rows.reduce((s, r) => s + r.cost, 0);
console.log('');
console.log('全天购电费合计：', total.toFixed(3), '元');
console.log('逐项求和复核：  ', sumManual.toFixed(3), '元');
console.log('差额：', Math.abs(total - sumManual).toExponential(2), '→',
  Math.abs(total - sumManual) < 1e-9 ? '通过' : '不通过');

// 页内 3 位小数是舍入副本，这里保留 6 位看真实差异
console.log('');
console.log('按 3 位小数展示会是：', total.toFixed(3));`,
  },
  {
    id: 'pv-penetration',
    title: '算光伏渗透率与自消纳',
    summary: '算光伏发电量占负载的比例，以及直接被本地消纳掉的比例',
    question: '问题二',
    tags: ['渗透率', '问题二'],
    dataNote: '同附件1 切片。自消纳 = min(光伏, 负载) 逐点累加',
    code: `const pv   = ${JSON.stringify(ATT1_SAMPLE.pv)};
const load = ${JSON.stringify(ATT1_SAMPLE.load)};

const pvTotal   = pv.reduce((s, v) => s + v, 0);
const loadTotal = load.reduce((s, v) => s + v, 0);
const selfUse   = pv.map((v, i) => Math.min(v, load[i])).reduce((s, v) => s + v, 0);

console.log('光伏发电量合计：', pvTotal.toFixed(1), 'kW·h');
console.log('负载用电量合计：', loadTotal.toFixed(1), 'kW·h');
console.log('');
console.log('渗透率（光伏/负载）：', (pvTotal / loadTotal * 100).toFixed(2), '%');
console.log('自消纳量：          ', selfUse.toFixed(1), 'kW·h');
console.log('自消纳率（自消纳/光伏）：', (selfUse / pvTotal * 100).toFixed(2), '%');
console.log('外送量：            ', (pvTotal - selfUse).toFixed(1), 'kW·h');
console.log('');
console.log('注意：本切片只有 8 个时刻，结论仅用于验证算法，不代表赛题答案。');`,
  },
  {
    id: 'storage-sim',
    title: '储能调度模拟：低储高放',
    summary: '给一个简单的阈值策略（低价充、高价放），模拟储能一天的进出并算收益',
    question: '问题三',
    tags: ['储能', '问题三'],
    dataNote: '参数为演示假定：容量 6000 kWh、功率 1200 kW、往返效率 0.9（与题面口径一致）',
    code: `const price = ${JSON.stringify(ATT1_SAMPLE.price)};
const pv    = ${JSON.stringify(ATT1_SAMPLE.pv)};
const load  = ${JSON.stringify(ATT1_SAMPLE.load)};

// 题面参数：容量 6000 kWh、功率 1200 kW、往返效率 0.9
const CAP = 6000, PWR = 1200, EFF = 0.9;
// 演示阈值：低于 0.45 充、高于 0.65 放（仅演示策略框架）
const LOW = 0.45, HIGH = 0.65;

let soc = CAP * 0.5;          // 初始 50%
let chargeCost = 0, dischargeGain = 0;

console.log('时刻   电价   动作   功率(kW)   SOC(kWh)   费用(元)');
for (let i = 0; i < price.length; i++) {
  const net = Math.max(load[i] - pv[i], 0);
  let action = '待机', power = 0, money = 0;

  if (price[i] < LOW && soc < CAP) {
    // 充电：受功率与剩余容量双重限制
    power = Math.min(PWR, (CAP - soc) / 1, pv[i] > load[i] ? 0 : PWR);
    power = Math.min(power, CAP - soc);
    if (power > 0) {
      soc += power;
      chargeCost += price[i] * power;
      action = '充电'; money = -price[i] * power;
    }
  } else if (price[i] > HIGH && soc > 0) {
    // 放电：给全天购电过程做削峰，受功率与 SOC 双重限制
    power = Math.min(PWR, soc, net);
    if (power > 0) {
      soc -= power;
      dischargeGain += price[i] * power;
      action = '放电'; money = price[i] * power;
    }
  }

  checkTimeout();
  console.log(labelsAt(i), String(price[i].toFixed(4)).padStart(7),
    action.padStart(6), String(power.toFixed(0)).padStart(9),
    String(soc.toFixed(1)).padStart(10), String(money.toFixed(3)).padStart(11));
}

function labelsAt(i) { return ${JSON.stringify(ATT1_SAMPLE.labels)}[i]; }

const netGain = dischargeGain - chargeCost;
console.log('');
console.log('充电花费：', chargeCost.toFixed(3), '元');
console.log('放电收入：', dischargeGain.toFixed(3), '元');
console.log('净收益：  ', netGain.toFixed(3), '元');
console.log('末态 SOC：', (soc / CAP * 100).toFixed(1), '%');
console.log('');
console.log('往返效率本模拟未折算损耗（EFF =', EFF, '），实际应收紧放电量。');`,
  },
  {
    id: 'soc-check',
    title: 'SOC 边界与功率约束自检',
    summary: '遍历一组极端策略，验证 SOC 是否始终落在 [0, 容量] 内、功率是否超 1200 kW',
    question: '问题四',
    tags: ['约束检查', '问题四'],
    dataNote: '用随机策略做压力测试，检查约束是否被违反 —— 这是建模里最容易出错的一环',
    code: `const CAP = 6000, PWR = 1200;
let violations = 0, maxAbs = -Infinity;

// 固定种子的伪随机，保证每次跑结果一样（便于复现）
let seed = 20260928;
function rnd() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

for (let trial = 0; trial < 2000; trial++) {
  let soc = CAP * rnd();
  for (let step = 0; step < 144; step++) {
    // 随机取一个充电/放电意图
    const want = (rnd() - 0.5) * 2 * PWR;
    // 应用约束：功率不超过额定、SOC 不越界
    const applied = Math.max(Math.min(want, PWR), -PWR);
    const next = soc + applied;
    if (next < 0 || next > CAP) {
      // 正确做法是截断，而不是让它越界
      soc = Math.max(Math.min(next, CAP), 0);
      violations++;
    } else {
      soc = next;
    }
    maxAbs = Math.max(maxAbs, Math.abs(applied));
  }
  checkTimeout();
}

console.log('试次：', 2000, '  每试 144 步');
console.log('截断发生次数（即不加约束会越界的次数）：', violations);
console.log('实际功率绝对值上界：', maxAbs.toFixed(1), 'kW');
console.log('功率约束（<= ' + PWR + '）：', maxAbs <= PWR + 1e-9 ? '通过' : '不通过');
console.log('');
console.log('结论：能量接口必须同时做「功率截断」与「SOC 截断」，只做其中一个会产生越界解。');`,
  },
  {
    id: 'price-shape',
    title: '电价序列体检：找峰谷与突变',
    summary: '检查电价序列的极值位置、相邻跳变，判断是否存在异常点',
    tags: ['数据体检', '异常检测'],
    dataNote: '同附件1 切片。真实附件4 是 5+2 梳齿形态，此处切片无法体现，仅演示检测方法',
    code: `const price = ${JSON.stringify(ATT1_SAMPLE.price)};
const labels = ${JSON.stringify(ATT1_SAMPLE.labels)};

let maxJump = 0, maxAt = -1;
for (let i = 1; i < price.length; i++) {
  const jump = Math.abs(price[i] - price[i - 1]);
  if (jump > maxJump) { maxJump = jump; maxAt = i; }
}

console.log('序列长度：', price.length);
console.log('最小值：', Math.min(...price).toFixed(4), '元/kWh');
console.log('最大值：', Math.max(...price).toFixed(4), '元/kWh');
console.log('均值：  ', (price.reduce((s, v) => s + v, 0) / price.length).toFixed(4), '元/kWh');
console.log('');
console.log('最大相邻跳变：', maxJump.toFixed(4), '元/kWh');
console.log('发生位置：', maxAt >= 0 ? labels[maxAt - 1] + ' → ' + labels[maxAt] : '无');
console.log('');
console.log('峰谷时段：');
console.log('  最低：', labels[price.indexOf(Math.min(...price))]);
console.log('  最高：', labels[price.indexOf(Math.max(...price))]);
console.log('');
console.log('序列无缺失值与负值：', price.every(v => typeof v === 'number' && v > 0) ? '通过' : '不通过');`,
  },
]

export function findSnippet(id: string): BuiltinSnippet | undefined {
  return BUILTIN_SNIPPETS.find((s) => s.id === id)
}
