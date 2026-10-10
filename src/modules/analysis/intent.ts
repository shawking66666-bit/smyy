/**
 * 意图路由 —— 把用户在对话区随手打的一句话，判成三类之一：
 *   · **流程指令**（开始演易 / 分析问题N / 开始解答 / 确认无误 / 生成论文…）
 *   · **题目相关问答**（交给智能体答）
 *   · **无关话题**（一句拒答并拉回题目）
 *
 * 为什么单独一层、且必须是纯函数：
 *   1. 对话区（core.ts 的 userTurn，生成物）要拿它分流；
 *   2. 指令卡按钮点下去发的是**规范指令文本**，同一套判据要能把那句话再认回来 ——
 *      点按钮与手打关键字因此走同一条路，不会长出两套行为；
 *   3. 探针要能直接 import 它对判据做断言，不依赖 DOM、不依赖登录态。
 *
 * 判据口径：**宽进严出**
 *   - 只有明确的流程动词才判成指令；
 *   - 「无关话题」只在命中明确无关的特征词、且没有任何题目相关特征词时才成立；
 *   - 其余一律当题目相关交给智能体（它那边还有一层拒答，见
 *     `workspace/agents/数学建模解答助手/AGENTS.md` 的「意图路由」节）。
 *   宁可多问一次智能体，也不要把一道赛题相关的问题冷冰冰拒掉。
 */

/** 站点认识的流程指令。core 的按阶段分流仍然是执行者，这里只负责「认出来」。 */
export type FlowCommand =
  /** 开始演易 / 开始全局分析 */
  | 'start'
  /** 分析问题N（缺 q = 当前这一步） */
  | 'analyzeQ'
  /** 开始解答问题N —— 出解题代码 */
  | 'solveQ'
  /** 确认无误（分析/运行结果没问题，往下走） */
  | 'confirm'
  /** 生成论文初稿 */
  | 'makePaper'
  /** 跳过这一步 */
  | 'skip'
  /** 继续 / 下一步 */
  | 'next'

export type Intent =
  | { kind: 'command'; command: FlowCommand; q?: number; text: string }
  | { kind: 'question' }
  | { kind: 'offtopic' }

/* ── 序数 ─────────────────────────────────────────────────────────────────── */

const CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九']
/** 中文/阿拉伯数字字符（1..9）。题目最多到「问题九」，再大按未识别处理。 */
const NUM = '[0-9一二三四五六七八九]'

function toNo(ch: string): number | null {
  const i = CN.indexOf(ch)
  if (i > 0) return i
  const n = Number(ch)
  return Number.isInteger(n) && n >= 1 && n <= 9 ? n : null
}

/** 0 基问号 → 中文序数（写指令文案用） */
export function cnOf(qi: number): string {
  return CN[qi + 1] ?? String(qi + 1)
}

/**
 * 从一句话里取问号（**1 基**）。取不到返回 null。
 * 认：`问题一` / `第1问` / `问题3` / `q2` / `Q4` / `1问`
 */
export function parseQuestionNo(text: string): number | null {
  const s = String(text ?? '').replace(/[\s　]+/g, '')
  const pats = [
    new RegExp(`(?:问题|第)(${NUM})`),
    new RegExp(`q(${NUM})`, 'i'),
    new RegExp(`(${NUM})问`),
  ]
  for (const p of pats) {
    const m = s.match(p)
    if (m) {
      const n = toNo(m[1])
      if (n) return n
    }
  }
  return null
}

/* ── 特征词 ───────────────────────────────────────────────────────────────── */

/** 明确的流程动词。命中顺序即优先级（见 parseIntent）。 */
const RE_PAPER = /生成论文|写论文|出论文|做论文|开始论文|论文初稿|写初稿|成文/
const RE_SOLVE = /解答|解题|求解代码|写代码|生成代码|出代码|代码实现|开始编程|编码实现/
const RE_ANALYZE = /分析|审题|读题|研究一下|建模思路|解题思路/
const RE_WHOLE = /全局|整体|整题|全部|所有问题|总体|整道题/
const RE_START = /开始演易|演易|开始分析|开始吧|开跑|开题|启动|开始$|^开始|动起来/
const RE_CONFIRM = /确认|无误|没问题|对的|正确|可以了|就这样|同意|满意|OK|^ok$/i
const RE_SKIP = /跳过|略过|先不做|不用了|先不管|先放着/
const RE_NEXT = /继续|下一步|接着|往下|然后呢|接下来/

/** 题目相关特征词 —— 命中就绝不当成「无关话题」 */
const RE_TOPIC =
  /题目|题面|题意|赛题|数据|附件|文件|模型|算法|方法|公式|符号|变量|参数|约束|目标函数|假设|灵敏度|稳健|求解|代码|脚本|论文|摘要|图表|动画|可视化|结果|答案|结论|建模|数学|矩阵|优化|预测|分类|回归|概率|统计|单位|量纲|方案|路线|思路|步骤|流程|沙箱|运行|报错|输出|附件|结构|排版|评价/

/**
 * 明确无关的话题特征词。
 *
 * 刻意收得很窄：只放「放进数学建模对话里一定不搭界」的那些。
 * 像「股票 / 游戏 / 优化」这种**可能**出现在赛题里的词一个都不放 —— 误拒的代价
 * 比多问一次模型大得多。
 */
const RE_OFFTOPIC =
  /天气|穿什么|吃什么|晚饭|午饭|外卖|影评|电影|电视剧|综艺|追剧|王者|原神|手游|恋爱|相亲|脱单|结婚|笑话|讲故事|唱首歌|写首诗|星座|算命|彩票|八卦|明星|歌手|球迷|世界杯|去哪玩|减肥|健身|食谱|你是谁|你叫什么|你是什么模型|介绍一下你自己/

/* ── 主判据 ───────────────────────────────────────────────────────────────── */

function cmd(command: FlowCommand, text: string, q?: number): Intent {
  return { kind: 'command', command, q, text }
}

/**
 * 判一句话的意图。
 *
 * 顺序即优先级，两处刻意安排：
 *   - 「生成论文」在「分析」之前 —— 「开始论文」里没有分析，但「生成论文初稿」容易被后续规则抢走；
 *   - 「解答」在「分析」之前 —— 站点的「确认无误，开始解答」要落在出代码那一步，
 *     而不是被当成「再看一遍分析」。
 */
export function parseIntent(text: string): Intent {
  const raw = String(text ?? '').trim()
  if (!raw) return { kind: 'question' }
  const s = raw.replace(/[\s　]+/g, '')
  const q = parseQuestionNo(s) ?? undefined

  /* 1. 论文 */
  if (RE_PAPER.test(s)) return cmd('makePaper', '生成论文初稿')

  /* 2. 解答（出代码）—— 「开始解答问题一」这类 */
  if (RE_SOLVE.test(s)) {
    return cmd('solveQ', q ? `开始解答问题${cnOf(q - 1)}` : '开始解答', q)
  }

  /* 3. 分析 —— 说了「全局/整体」就是开跑，否则是某一问（或当前这一问） */
  if (RE_ANALYZE.test(s)) {
    if (RE_WHOLE.test(s)) return cmd('start', '开始全局分析')
    return cmd('analyzeQ', q ? `分析问题${cnOf(q - 1)}` : '分析当前问题', q)
  }

  /* 4. 开始 */
  if (RE_START.test(s)) return cmd('start', '开始全局分析')

  /* 5. 确认 / 跳过 / 继续 */
  if (RE_CONFIRM.test(s)) return cmd('confirm', '确认无误', q)
  if (RE_SKIP.test(s)) return cmd('skip', '跳过这一步')
  if (RE_NEXT.test(s)) return cmd('next', '继续')

  /* 6. 无关话题：必须「没有题目相关特征词」且「命中无关特征词」 */
  if (RE_OFFTOPIC.test(s) && !RE_TOPIC.test(s)) return { kind: 'offtopic' }

  /* 7. 其余一律当题目相关问答，交给智能体 */
  return { kind: 'question' }
}

/* ── 指令卡文案 ───────────────────────────────────────────────────────────── */

/**
 * 无关话题的答复。**不烧模型调用** —— 这类话没有题目上下文可谈，
 * 交给模型只是多花一次调用换一句同样的「我们聊题目吧」。
 */
export const OFFTOPIC_REPLY =
  '<h4>这个先放一放</h4><p>我在这里只聊这道题：题面怎么理解、数据能怎么用、该选什么模型、代码怎么改、论文怎么写。换个跟题目有关的问题，我马上接。</p>'

/**
 * 当前阶段该给哪几个「规范指令」按钮。
 *
 * 三条纪律：
 *   - 返回的每一句都必须是 `parseIntent` 认得到的**指令**（否则点下去会被当成
 *     问答发给模型，按钮就变成了噪音）；
 *   - 拿不准的阶段返回空数组 —— 宁可只有原型自带的那颗「跳过」，也不给错按钮
 *     （例如 `picking`：那一步必须点候选卡片，给任何按钮都是误导）；
 *   - 文案与用户手打的口语同义，点下去就是「替用户说了这句话」。
 */
export function chipsFor(phase: string, qi: number): string[] {
  const q = Number.isFinite(qi) && qi >= 0 ? qi : 0
  switch (phase) {
    case 'intro':
      return ['开始全局分析']
    case 'needAnalysis':
      return [`分析问题${cnOf(q)}`]
    case 'needPicks':
      return ['继续']
    case 'needResultAngle':
      return ['继续']
    case 'needSatisfaction':
      return ['满意，继续下一问']
    case 'needPaper':
    case 'needPaperStyle':
      return ['生成论文初稿']
    default:
      return []
  }
}
