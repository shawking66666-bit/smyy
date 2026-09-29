/**
 * 结构化产物 → 原型对话能直接吃的 HTML
 *
 * 为什么要单独一层：智能体给的是 JSON，站点那条对话吃的是 `<h4>/<p>/<ul>` 加
 * 一串产物卡片。这一层负责翻译，**并且只翻译** —— 不新增任何结论、不补数字、
 * 不把「候选路线」写成「已求解」。所有文案要么来自产物字段，要么是结构性标签
 * （「这一问要什么」这种小标题）。
 *
 * 两条纪律：
 *   1. 智能体给的每一个字符串都要 esc() —— 里面可能带 `<` 或 `&`。
 *   2. 缺字段时不编，就地省略该小节；整块都缺就返回 null，让上层回落内置剧本。
 */

import type {
  AnalysisOutcome,
  ContractTask,
  SolutionRoute,
  ProblemContract,
  AnalysisResult,
} from '@/modules/analysis/types'

export function esc(s: unknown): string {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export interface AnalysisArt {
  type: string
  title: string
  sub: string
  k?: string
}

/** pushMsg 能吃的一条消息 */
export interface AnalysisSlice {
  who: 'ai'
  step: number
  html: string
  arts: AnalysisArt[]
  chips?: string[]
  auto?: string
}

export interface AnalysisPick {
  name: string
  desc: string
  note: string
  reply: { step: number; html: string; arts: AnalysisArt[] }
}

/** 内容来源 —— 决定页内怎么标注 */
export type SliceSource = 'agent' | 'builtin'

function sourceNote(source: SliceSource, meta: { caseId?: string; status?: string; extra?: string } = {}): string {
  if (source === 'builtin') {
    return '<p class="src-note">本节为平台内置演示剧本（智能体分析未就绪时使用）。</p>'
  }
  const parts = ['本节由智能体实时生成']
  if (meta.caseId) parts.push('案例 ' + meta.caseId)
  if (meta.status) parts.push('状态 ' + meta.status)
  if (meta.extra) parts.push(meta.extra)
  return '<p class="src-note">' + esc(parts.join(' · ')) + '</p>'
}

/** 统一的「加粗短判断句 + 展开」条目 */
function li(label: string, body: string): string {
  const l = label ? '<b>' + esc(label) + '</b>' : ''
  const sep = label && body ? '：' : ''
  return '<li>' + l + sep + body + '</li>'
}

/**
 * 拼「题目动词 + 目标」。
 *
 * 契约里 task_verb 是「建立／提出」这类动词，objective 是一句话；
 * 但示例里 objective 已经自带动词（「提出总运输成本较低的配置方案」），
 * 直接拼会得到「提出提出…」。所以已经带了就不再加。
 */
function withVerb(verb: string, objective: string): string {
  const v = (verb || '').trim()
  const o = (objective || '').trim()
  if (!v) return o
  if (!o) return v
  return o.startsWith(v) ? o : v + o
}

function sec(title: string): string {
  return '<h3 style="font-size:14.5px;margin:14px 0 8px">' + esc(title) + '</h3>'
}

function ul(items: string[]): string {
  return items.length ? '<ul>' + items.join('') + '</ul>' : ''
}

function para(text: unknown, cls = ''): string {
  const t = String(text ?? '').trim()
  if (!t) return ''
  return '<p' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(t) + '</p>'
}

/** 产物里的数组元素形态很杂（字符串 / {name,unit} / {statement} / {symbol,name}），统一成一行文字 */
export function fmtItem(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (typeof v !== 'object') return String(v)
  const o = v as Record<string, unknown>
  const pick = (k: string): string => (typeof o[k] === 'string' ? (o[k] as string) : '')
  const unit = pick('unit') ? '（' + pick('unit') + '）' : ''
  if (pick('statement')) return pick('statement') + unit
  if (pick('name')) return pick('name') + unit
  if (pick('symbol')) return pick('symbol') + '：' + pick('name') + unit
  if (pick('description')) return pick('description') + unit
  if (pick('objective')) return pick('objective')
  if (pick('rationale')) return pick('rationale')
  try {
    return JSON.stringify(v)
  } catch {
    return ''
  }
}

export function fmtList(v: unknown): string[] {
  if (!Array.isArray(v)) return v == null ? [] : [fmtItem(v)]
  return v.map(fmtItem).filter((s) => !!s)
}

const ROLE_CN: Record<string, string> = {
  state: '状态量',
  input: '输入量',
  decision: '决策量',
  parameter: '参数',
  metric: '指标',
  unknown: '待定',
}

const STATUS_CN: Record<string, string> = {
  read: '已读取',
  partial: '部分读取',
  unread: '未读取',
  missing: '缺失',
}

function statusCn(s: string): string {
  return STATUS_CN[s] ?? s
}

/* ── 子问题排序：题面里的顺序就是 q01、q02…；拿不到就按数组顺序 ────────────── */

export function orderedTasks(contract: ProblemContract | null): ContractTask[] {
  const tasks = contract?.tasks ?? []
  return tasks.slice().sort((a, b) => String(a.question_id).localeCompare(String(b.question_id)))
}

export function orderedRoutes(map: { routes?: SolutionRoute[] } | null): SolutionRoute[] {
  const routes = map?.routes ?? []
  return routes.slice().sort((a, b) => String(a.question_id).localeCompare(String(b.question_id)))
}

/**
 * 第 qi 问（0 基）对应的任务与路线。
 *
 * 靠**位置**对齐（q01 对第 0 问），因为原型的四问没有 question_id 这套 id；
 * 数量不一致时宁可返回 null（回落内置剧本），也不硬把一个问题的内容贴到另一问上。
 */
export function locate(
  contract: ProblemContract | null,
  map: { routes?: SolutionRoute[] } | null,
  qi: number,
): { task: ContractTask | null; route: SolutionRoute | null; size: number } {
  const tasks = orderedTasks(contract)
  const routes = orderedRoutes(map)
  const size = Math.max(tasks.length, routes.length)
  if (size === 0 || qi >= size) return { task: null, route: null, size }
  return { task: tasks[qi] ?? null, route: routes[qi] ?? null, size }
}

/* ── 全局分析 ───────────────────────────────────────────────────────────── */

export interface RenderOpts {
  /** 四问的中文序号（一 / 二 / 三 / 四），来自原型 QUIZ */
  cnAt?: (qi: number) => string
  /** 步骤号 */
  step?: number
  /** 保留的演示卡片（现有内容：那张可视化演示） */
  keepArts?: AnalysisArt[]
}

export function renderGlobal(o: AnalysisOutcome, source: SliceSource, opts: RenderOpts = {}): AnalysisSlice | null {
  const c = o.contract
  if (!c && !o.result) return null

  const parts: string[] = []
  parts.push('<h4>全局分析 · 这道题在问什么</h4>')
  parts.push(sourceNote(source, { caseId: o.caseId, status: o.status }))

  const ro = c?.research_object
  if (ro?.description || ro?.background) {
    parts.push(sec('1. 研究对象'))
    parts.push(para(ro?.description))
    parts.push(para(ro?.background))
  }

  if (c?.sources?.length) {
    parts.push(sec('2. 题目给出的材料'))
    parts.push(
      ul(
        c.sources.map((s) =>
          li(s.name, '<span class="mono">' + esc(statusCn(s.status)) + '</span>' + (s.notes ? '　' + esc(s.notes) : '')),
        ),
      ),
    )
  }

  const facts = (c?.facts ?? []).filter((f) => f.evidence_type === 'explicit_fact')
  const inferences = (c?.facts ?? []).filter((f) => f.evidence_type !== 'explicit_fact')
  if (facts.length || inferences.length) {
    parts.push(sec('3. 题面明写的与推断出来的'))
    if (facts.length) parts.push(ul(facts.map((f) => li('', esc(f.statement) + refs(f.source_refs)))))
    if (inferences.length) {
      parts.push('<p>以下为<b>推断</b>，不是题面原话：</p>')
      parts.push(ul(inferences.map((f) => li('', esc(f.statement) + refs(f.source_refs)))))
    }
  }

  const tasks = orderedTasks(c)
  if (tasks.length) {
    parts.push(sec('4. 子问题与它们的关系'))
    parts.push(
      ul(
        tasks.map((t, i) => {
          const cn = opts.cnAt ? opts.cnAt(i) : String(i + 1)
          const outs = fmtList(t.outputs)
          return li(
            '问题' + cn,
            esc(withVerb(t.task_verb, t.objective)) + (outs.length ? '　输出：' + esc(outs.join('、')) : ''),
          )
        }),
      ),
    )
    if (c?.dependencies?.length) {
      parts.push(
        ul(
          c.dependencies.map((d) =>
            li('', esc(d.from_question_id + ' → ' + d.to_question_id + '（' + d.dependency_type + '）') + '　' + esc(d.rationale)),
          ),
        ),
      )
    }
  }

  const proposed = (c?.assumptions ?? []).filter((a) => a.status !== 'rejected')
  const blocking = (c?.unknowns ?? []).filter((u) => u.blocking)
  const softUnknowns = (c?.unknowns ?? []).filter((u) => !u.blocking)
  if (proposed.length || blocking.length || softUnknowns.length) {
    parts.push(sec('5. 关键假设与待确认项'))
    if (proposed.length) parts.push(ul(proposed.map((a) => li(a.assumption_id, esc(a.statement) + '　影响：' + esc(a.potential_impact)))))
    if (blocking.length) {
      parts.push('<p><b>阻断性缺项</b>（不补齐就无法往下求解）：</p>')
      parts.push(ul(blocking.map((u) => li(u.unknown_id, esc(u.description) + '　' + esc(u.impact)))))
    }
    if (softUnknowns.length) parts.push(ul(softUnknowns.map((u) => li(u.unknown_id, esc(u.description)))))
  }

  const da = o.result?.data_assessment
  if (da && (da.available?.length || da.missing?.length || da.recommendations?.length)) {
    parts.push(sec('6. 数据评估'))
    const av = fmtList(da.available)
    const ms = fmtList(da.missing)
    const rc = fmtList(da.recommendations)
    if (av.length) parts.push(ul([li('可用', esc(av.join('、')))]))
    if (ms.length) parts.push(ul([li('缺失', esc(ms.join('、')))]))
    if (rc.length) parts.push(ul(rc.map((r) => li('', esc(r)))))
  }

  if (c?.symbols?.length) {
    parts.push(sec('7. 本页记号'))
    parts.push(
      ul(
        c.symbols.slice(0, 12).map((s) =>
          li(s.symbol + '（' + (ROLE_CN[s.role] ?? s.role) + '）', esc(s.name) + (s.unit ? '　单位 ' + esc(s.unit) : '')),
        ),
      ),
    )
  }

  const evalPlan = fmtList(o.result?.evaluation_plan)
  if (evalPlan.length) {
    parts.push(sec('8. 打算怎么验收（尚未执行）'))
    parts.push(ul(evalPlan.map((p) => li('', esc(p)))))
  }

  const limits = fmtList(o.result?.limitations)
  const opens = fmtList(o.result?.open_questions)
  if (limits.length || opens.length) {
    parts.push(sec('9. 这份分析的局限'))
    if (limits.length) parts.push(ul(limits.map((p) => li('', esc(p)))))
    if (opens.length) {
      parts.push('<p><b>需要你补齐的信息</b>：</p>')
      parts.push(ul(opens.map((p) => li('', esc(p)))))
    }
  }

  parts.push('<p class="next">下一步：进入<b>问题一</b>，我会把这一问要定什么、矛盾在哪、候选路线逐条展开。</p>')

  return {
    who: 'ai',
    step: opts.step ?? 0,
    html: parts.filter(Boolean).join(''),
    arts: opts.keepArts ?? [],
    chips: ['进入问题一', '先把待确认项列清楚', '跳过问题一，直接进入问题二'],
  }
}

function refs(list: unknown): string {
  const arr = fmtList(list)
  return arr.length ? '　<span class="mono">来源 ' + esc(arr.join('、')) + '</span>' : ''
}

/* ── 单问分析 ───────────────────────────────────────────────────────────── */

export function renderQuestion(
  o: AnalysisOutcome,
  qi: number,
  source: SliceSource,
  opts: RenderOpts = {},
): AnalysisSlice | null {
  const { task, route } = locate(o.contract, o.solutionMap, qi)
  if (!task && !route) return null

  const cn = opts.cnAt ? opts.cnAt(qi) : String(qi + 1)
  const parts: string[] = []
  parts.push('<h4>问题' + esc(cn) + ' · ' + esc(task?.objective || route?.objective || '问题分析') + '</h4>')
  parts.push(sourceNote(source, { caseId: o.caseId, status: o.status }))

  if (task) {
    parts.push(sec('1. 这一问要什么'))
    const ins = fmtList(task.inputs)
    const outs = fmtList(task.outputs)
    parts.push(para(withVerb(task.task_verb, task.objective) + (task.problem_type ? '（题型：' + task.problem_type + '）' : '')))
    if (ins.length || outs.length) {
      parts.push(
        ul([
          ins.length ? li('输入', esc(ins.join('、'))) : '',
          outs.length ? li('输出', esc(outs.join('、'))) : '',
        ].filter(Boolean)),
      )
    }
  }

  if (route?.mechanism) {
    parts.push(sec('2. 机理与核心矛盾'))
    parts.push(para(route.mechanism))
  }

  if (task) {
    const cons = fmtList(task.constraints)
    const crit = fmtList(task.evaluation_criteria)
    const dlv = fmtList(task.deliverables)
    if (cons.length || crit.length || dlv.length) {
      parts.push(sec('3. 约束与完成判据'))
      if (cons.length) parts.push(ul([li('约束', esc(cons.join('、')))]))
      if (crit.length) parts.push(ul([li('完成判据', esc(crit.join('、')))]))
      if (dlv.length) parts.push(ul([li('交付物', esc(dlv.join('、')))]))
    }
  }

  const models = route?.candidate_models ?? []
  if (models.length) {
    parts.push(sec('4. 候选路线'))
    parts.push(
      ul(
        models.map((m) => {
          const adv = fmtList(m.advantages)
          const lim = fmtList(m.limitations)
          return li(
            m.name,
            esc(m.rationale) +
              (adv.length ? '　优点：' + esc(adv.join('；')) : '') +
              (lim.length ? '　局限：' + esc(lim.join('；')) : ''),
          )
        }),
      ),
    )
    const rec = route?.recommended_route
    if (rec) {
      const recName = models.find((m) => m.model_id === rec.model_id)?.name || rec.model_id || ''
      parts.push(para('推荐：' + recName + (rec.reason ? '。' + rec.reason : '') + (rec.status ? '（' + rec.status + '）' : '')))
    }
  }

  if (route) {
    const dv = fmtList(route.decision_variables)
    const pm = fmtList(route.parameters)
    const mt = fmtList(route.metrics)
    if (dv.length || pm.length || mt.length) {
      parts.push(sec('5. 变量与指标'))
      if (dv.length) parts.push(ul([li('决策变量', esc(dv.join('；')))]))
      if (pm.length) parts.push(ul([li('参数', esc(pm.join('；')))]))
      if (mt.length) parts.push(ul([li('指标', esc(mt.join('；')))]))
    }
  }

  const pre = fmtList(route?.data_preprocessing)
  const steps = fmtList(route?.solving_steps)
  if (pre.length || steps.length) {
    parts.push(sec('6. 数据预处理与求解步骤'))
    if (pre.length) parts.push(ul(pre.map((p) => li('', esc(p)))))
    if (steps.length) parts.push(ul(steps.map((p, i) => li(String(i + 1), esc(p)))))
  }

  const valid = fmtList(route?.validation_plan)
  const risks = fmtList(route?.risks)
  if (valid.length || risks.length) {
    parts.push(sec('7. 验证计划与风险（尚未执行）'))
    if (valid.length) parts.push(ul(valid.map((p) => li('', esc(p)))))
    if (risks.length) parts.push(ul(risks.map((p) => li('风险', esc(p)))))
  }

  parts.push('<p class="next">下一步：我会列出<b>问题' + esc(cn) + '的候选模型</b>，每个方案配一句取舍说明，由你选一个。</p>')

  return {
    who: 'ai',
    step: opts.step ?? qi + 1,
    html: parts.filter(Boolean).join(''),
    arts: opts.keepArts ?? [],
    chips: ['给我推荐几个可用的模型', '把方案对比一下', '跳过问题' + cn + '，直接进入下一问'],
  }
}

/* ── 候选模型（picks） ──────────────────────────────────────────────────── */

/**
 * 把 solution_map 的候选模型转成原型那套 picks。
 *
 * 只取前 4 个：卡片布局是按 3 张设计的，超过 4 张会挤成一列；
 * 而且候选过多本身就说明路线没收敛，宁可少给几个、让用户先选。
 */
export function buildPicks(o: AnalysisOutcome, qi: number, opts: RenderOpts = {}): AnalysisPick[] | null {
  const { task, route } = locate(o.contract, o.solutionMap, qi)
  const models = route?.candidate_models ?? []
  if (!models.length) return null

  const cn = opts.cnAt ? opts.cnAt(qi) : String(qi + 1)
  const rec = route?.recommended_route
  const step = opts.step ?? qi + 1

  return models.slice(0, 4).map((m) => {
    const adv = fmtList(m.advantages)
    const lim = fmtList(m.limitations)
    const isRec = !!rec && rec.model_id === m.model_id

    const note = isRec
      ? '推荐：' + (rec?.reason || '与题目目标最匹配')
      : lim.length
        ? '注意：' + lim[0]
        : m.applicability || ''

    const replyHtml = [
      '<h4>已采用：' + esc(m.name) + '</h4>',
      sourceNote('agent', { caseId: o.caseId }),
      para(m.rationale),
      ul(
        [
          adv.length ? li('优点', esc(adv.join('；'))) : '',
          lim.length ? li('局限', esc(lim.join('；'))) : '',
          m.applicability ? li('适用条件', esc(m.applicability)) : '',
        ].filter(Boolean),
      ),
      '<p>接下来先确认参数设定，再在当前页面运行代码。代码这一步仍走平台内置通道，编码类智能体接上之后再换成实际生成。</p>',
      '<p class="next">下一步：设定参数并在当前页面运行代码。</p>',
    ]
      .filter(Boolean)
      .join('')

    return {
      name: m.name,
      desc: m.rationale,
      note,
      reply: { step, html: replyHtml, arts: [] },
    }
  })
}

/** picks 卡片上方的来源标注（让用户知道候选不是写死的） */
export function picksNote(): string {
  return '<p class="src-note">以下候选路线由智能体根据题面与附件清单生成，请你拍板。</p>'
}

/* ── 产物抽屉里的「真实分析」文档 ──────────────────────────────────────── */

export type LiveScope = { kind: 'global' | 'question'; qi: number }

/**
 * 抽屉里显示实际产物。
 *
 * 与对话里那条消息的区别：这里给的是**可留档**的完整文档 —— 全局分析，
 * 加上四个问题逐节展开，末尾附产物文件路径，方便对照。
 *
 * ⚠️ 刻意**不按「当前走到哪一屏」裁剪**：产物是一份文件，不是一屏内容。
 *    若按当前进度裁剪，用户回头点早先那张卡，抽屉里会出现别的问题的分析 ——
 *    这种口径错位比「多显示了一些」严重得多。有几问就展开几问。
 */
export function renderLiveDoc(o: AnalysisOutcome): string {
  const head =
    '<div class="card"><div class="card-h">' +
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#12A594" stroke-width="2" stroke-linecap="round"><path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>' +
    '<h3>题目分析 · 智能体生成</h3><div class="grow"></div>' +
    '<span class="tag-c" style="font-size:11px">' + esc(o.status) + '</span></div><div class="card-b">'

  const files = o.artifacts.length
    ? '<div class="doc" style="padding:0"><h3>产物文件</h3><ul>' +
      o.artifacts.map((p) => '<li><span class="mono">' + esc(p) + '</span></li>').join('') +
      '</ul></div>'
    : '<div class="doc" style="padding:0"><p>本次没有读到产物文件，只有对话输出。</p></div>'

  return head + liveGlobalBody(o) + liveAllQuestions(o) + files + '</div></div>'
}

/** 四个问题逐节展开；有几问渲染几问（取契约与路线图的较大值） */
function liveAllQuestions(o: AnalysisOutcome): string {
  const n = Math.max(orderedTasks(o.contract).length, o.solutionMap?.routes?.length ?? 0)
  const parts: string[] = []
  for (let qi = 0; qi < n; qi += 1) {
    const { task } = locate(o.contract, o.solutionMap, qi)
    const body = liveQuestionBody(o, qi)
    /* liveQuestionBody 自带「q01 目标」标题；缺目标时补一个，免得两问粘在一起 */
    parts.push(task ? body : '<div class="doc" style="padding:0"><h3>问题' + cnNum(qi) + '</h3></div>' + body)
  }
  return parts.join('')
}

function cnNum(i: number): string {
  return ['一', '二', '三', '四', '五'][i] ?? String(i + 1)
}

function liveGlobalBody(o: AnalysisOutcome): string {
  const c = o.contract
  const parts: string[] = ['<div class="doc" style="padding:0">']
  if (c?.research_object?.description) parts.push('<h3>研究对象</h3>' + para(c.research_object.description))
  const facts = (c?.facts ?? []).filter((f) => f.evidence_type === 'explicit_fact')
  if (facts.length) parts.push('<h3>题面事实</h3>' + ul(facts.map((f) => li(f.item_id, esc(f.statement) + refs(f.source_refs)))))
  const tasks = orderedTasks(c)
  if (tasks.length) {
    parts.push(
      '<h3>子问题</h3>' +
        ul(tasks.map((t) => li(t.question_id + ' ' + t.objective, esc(t.task_verb)))),
    )
  }
  const syms = c?.symbols ?? []
  if (syms.length) {
    parts.push(
      '<h3>符号</h3>' +
        ul(syms.map((s) => li(s.symbol, esc(s.name) + (s.unit ? '（' + esc(s.unit) + '）' : '')))),
    )
  }
  parts.push('</div>')
  return parts.join('')
}

function liveQuestionBody(o: AnalysisOutcome, qi: number): string {
  const { task, route } = locate(o.contract, o.solutionMap, qi)
  const parts: string[] = ['<div class="doc" style="padding:0">']
  if (task) {
    parts.push('<h3>' + esc(task.question_id) + '　' + esc(task.objective) + '</h3>')
    parts.push(para(task.task_verb))
  }
  if (route?.mechanism) parts.push('<h3>机理</h3>' + para(route.mechanism))
  const models = route?.candidate_models ?? []
  if (models.length) {
    parts.push(
      '<h3>候选模型</h3>' +
        ul(models.map((m) => li(m.model_id + ' ' + m.name, esc(m.rationale)))),
    )
  }
  const steps = fmtList(route?.solving_steps)
  if (steps.length) parts.push('<h3>求解步骤</h3>' + ul(steps.map((s, i) => li(String(i + 1), esc(s)))))
  const valid = fmtList(route?.validation_plan)
  if (valid.length) parts.push('<h3>验证计划（未执行）</h3>' + ul(valid.map((s) => li('', esc(s)))))
  parts.push('</div>')
  return parts.join('')
}

/** 分析状态为 PARTIAL/BLOCKED 时的页内提示（不能把 PARTIAL 说成完成） */
export function statusHint(o: AnalysisOutcome): string {
  if (o.status === 'COMPLETED') return ''
  const opens = fmtList(o.result?.open_questions)
  const limits = fmtList(o.result?.limitations)
  const why = opens.length ? opens[0] : limits.length ? limits[0] : '部分材料未能读取。'
  return '<p class="src-note">智能体这次给出的是 <b>' + esc(o.status) + '</b>（不是完整分析）：' + esc(why) + '</p>'
}

export type { ProblemContract, AnalysisResult }
