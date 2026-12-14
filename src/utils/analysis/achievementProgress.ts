/**
 * 「我的成果」进度百分比 —— 里程碑达成数 / 7。
 *
 * <p>旧口径（2026-11-05）按「阶段序号 / 6」算：台账 `phase=S5` 就直接给到 99%，
 * 于是「进行中 99%」和「已完成 100%」只差 1 个点；产物侧又按文件后缀拍档
 * （.md=25 / .py=70 / .docx=90），刚建的任务靠 `commandPhase` 拿 20%。
 * 三条信号都在猜，且都比事实乐观。</p>
 *
 * <p>现在每格都对应一个**可指认的产物**（见 AGENTS.md 第五节状态机），
 * 未交付最多 6/7=86%，与「已完成 100%」一眼可分。</p>
 */

/** 里程碑总数：整题解析 / 逐问 / 动画 / 代码 / 论文框架 / 论文成稿 / 交付 */
export const MILESTONE_TOTAL = 7

export interface ProgressFile {
  path: string
}

function norm(path: string): string {
  return String(path || '').replace(/\\/g, '/')
}

/**
 * 产物 → 已完成里程碑数（0~6）。交付那一格只由 `nextAction=DONE` 给。
 *
 * <p>逐问（S1b）按 4 问折算成 0~1 格，只做了一半的问题不该算整格。</p>
 */
export function milestoneFromFiles(files: ReadonlyArray<ProgressFile>): number {
  const questions = new Set<number>()
  let analysis = false
  let animation = false
  let code = false
  let outline = false
  let paper = false
  for (const file of files) {
    const path = norm(file.path)
    /* 开题时站点预上传的原件（input/）不算任何阶段成果 */
    if (/(?:^|\/)input\//i.test(path)) continue
    if (/\/(?:truth|analysis)\//i.test(path)) analysis = true
    if (/\/animation\//i.test(path) || /\/analysis\/scene_map\.json$/i.test(path)) animation = true
    if (/\/code\//i.test(path)) code = true
    const question = /\/questions\/q0?([1-4])(?:\/|$)/i.exec(path)
    if (question) questions.add(Number(question[1]))
    if (/\/paper\/[^/]*(?:outline|draft_spec)/i.test(path)) outline = true
    /* 成稿：docx/pdf/tex 一律算；md 要排除大纲稿 */
    if (/\/paper\/(?!.*outline)[^/]*\.(?:docx|pdf|tex)$/i.test(path)
      || /\/paper\/(?!.*outline)[^/]*\.md$/i.test(path)) paper = true
  }
  let cells = analysis || questions.size ? 1 : 0
  if (questions.size) cells += Math.min(4, questions.size) / 4
  /* 后段产物自带「前面已经做过」的含义，取最大而不是累加 */
  if (animation) cells = Math.max(cells, 3)
  if (code) cells = Math.max(cells, 4)
  if (outline) cells = Math.max(cells, 5)
  if (paper) cells = Math.max(cells, 6)
  return cells
}

/**
 * 台账阶段 → 该阶段**之前**已完成的里程碑数。
 *
 * <p>`phase` 是智能体自报的「当前所处阶段」，不是「已完成到这里」，所以
 * S5 只折算 4 格（前面四格完成，论文两格还没落产物）。</p>
 */
const STAGE_CELLS: Record<string, number> = {
  S0: 0, S1: 1, S1A: 1, S1B: 2, S2: 3, S3: 4, S5: 4,
}

/** 从 phase / progressLine 里认阶段标记；认不出返回 null（不编） */
export function achievementStage(text?: string): string | null {
  const matched = /(?:^|[^a-z0-9])S\s*([0-5])\s*([ab])?(?![a-z0-9])/i.exec(text || '')
  if (!matched) return null
  const suffix = (matched[2] ?? '').toUpperCase()
  /* S1 无后缀按 S1A 处理（阶段标记里 S1 泛指整题解析） */
  const key = `S${matched[1]}${suffix || (matched[1] === '1' ? 'A' : '')}`
  const cells = STAGE_CELLS[key]
  return cells == null ? null : key
}

export function milestoneFromStageText(text: string): number | null {
  const stage = achievementStage(text)
  return stage ? STAGE_CELLS[stage] : null
}

/** 成果进度百分比：0~86（未交付） 或 100（已交付） */
export function achievementPercent(input: {
  done: boolean
  phase?: string
  progressLine?: string
  files: ReadonlyArray<ProgressFile>
}): number {
  if (input.done) return 100
  const cells = Math.max(
    milestoneFromFiles(input.files),
    milestoneFromStageText(input.phase ?? '') ?? 0,
    milestoneFromStageText(input.progressLine ?? '') ?? 0,
  )
  if (cells <= 0) return 0
  return Math.min(99, Math.round((cells / MILESTONE_TOTAL) * 100))
}
