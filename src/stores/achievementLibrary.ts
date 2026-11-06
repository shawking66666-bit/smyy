import { ref, shallowRef, watch } from 'vue'
import { fetchSessionProgress, listSessions, setSessionTitle, type SessionInfo } from '@/api/session'
import { fetchArtifactTree } from '@/api/artifact'
import type { ArtifactNode } from '@/types/sandbox'
import { taskScope } from '@/stores/taskScope'
import { readWorkbenchBundle, writeAchievementShare, writeWorkbench } from '@/api/workbenchStore'
import { builtinProblem } from '@/data/problemStatement'
import { clearSession } from '@/api/taskSync'
import { flushRemote, patchTask, removeTask, tasks as workTasks } from '@/stores/tasks'
import { forgetSessions } from '@/stores/analysis'

export type AchievementKind = 'analysis' | 'animation' | 'code' | 'paper' | 'other'
export const achievementLabels: Record<AchievementKind, string> = {
  analysis: '分析', animation: '动画', code: '代码', paper: '论文', other: '其他文件',
}
export interface AchievementFile extends ArtifactNode { kind: AchievementKind }
export interface AchievementSession extends SessionInfo {
  files: AchievementFile[]
  error: string
  /** 分享开关：存会话扩展 KV（isPublic，与泰迪快课同款），切设备不丢 */
  share: boolean
  /** 题目来源标签（原型卡片的 tag）：内置题号 / 平台案例 / 自建任务 */
  sourceTag: string
  /** 进度台账 progressLine（如「阶段 S5 · 交付」），拉不到时为空串 */
  progressLine: string
  /** 进度阶段标记（S0/S1a/…），progressLine 为空时兜底展示 */
  phase: string
  /** 是否已完整交付：进度台账 nextAction=DONE。进行中的任务也展示（对齐原型/泰迪快课） */
  done: boolean
  /** 进度百分比（0~100）：多信号兜底计算，见 achievementPercent() */
  percent: number
  /** 阶段进度（对齐原型「进行中 3/6」徽章）：phase 映射到固定阶段序列的序号，未知为 null */
  stageNow: number | null
  stageTotal: number | null
  /** 题型方法关键词（对齐原型「题型：MILP / …」行），非内置题为空数组 */
  keywords: string[]
}

export function extractAchievementTitle(problem: string, fallback: string | null): string {
  const lines = problem.split(/\r?\n/).map(line => line.replace(/^\s*#{1,6}\s*/, '').trim()).filter(Boolean)
  const explicit = lines.find(line => /^(?:题目|赛题|题目名称|赛题名称)\s*[:：]|^[A-FＡ-Ｆ]\s*题\s*\S/i.test(line))
  const candidate = explicit || lines.find(line => line.length <= 120 &&
    !/^(?:请|帮我|分析以下|分析下面|以下是|附件|已上传)|(?:数学建模竞赛|数学建模比赛)$/.test(line))
  return (candidate || fallback || '未命名赛题').replace(/^(?:题目|赛题|题目名称|赛题名称)\s*[:：]\s*/, '').trim() || '未命名赛题'
}

export function collectAchievementFiles(nodes: ArtifactNode[]): AchievementFile[] {
  const files = new Map<string, AchievementFile>()
  function visit(items: ArtifactNode[]) {
    for (const node of items) {
      if (node.type === 'dir') visit(node.children ?? [])
      else files.set(node.path, { ...node, kind: classify(node.path) })
    }
  }
  visit(nodes)
  return [...files.values()].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.path.localeCompare(b.path))
}

function classify(path: string): AchievementKind {
  const name = path.toLowerCase()
  if (/\.(html?|gif|mp4|webm|mov|svg)$/.test(name)) return 'animation'
  if (/\.(py|ipynb|js|ts|tsx|jsx|java|r|m|cpp|c|h|sql|sh|css|vue)$/.test(name)) return 'code'
  if (/\.(docx?|pdf|tex|bib)$/.test(name) || /(?:paper|论文)[^/]*\.(md|markdown|txt)$/.test(name)) return 'paper'
  if (/\.(md|markdown|txt|json|csv|tsv|xlsx?|png|jpe?g|webp)$/.test(name)) return 'analysis'
  return 'other'
}

/**
 * 阶段序列与平台进度台账口径一致（SessionProgress.phase 注释：S0/S1a/S1b/S2/S3/S5）。
 * 进行中徽章显示「进行中 x/6」——x 是当前所处阶段（1 起）。
 */
const STAGE_ORDER = ['S0', 'S1A', 'S1B', 'S2', 'S3', 'S5']

function stageProgress(phase: string | undefined): { now: number; total: number } | null {
  const index = STAGE_ORDER.indexOf((phase ?? '').trim().toUpperCase())
  return index < 0 ? null : { now: index + 1, total: STAGE_ORDER.length }
}

/** 命令阶段 → 百分比（工作台 commandPhase 兜底，5 个阶段均分） */
const COMMAND_PHASE_PERCENT: Record<string, number> = {
  题目分析: 20, 动画生成: 40, 代码生成: 60, 论文初稿: 80, 最终论文: 100,
}

/** 产物类型 → 该阶段产出后至少能估算到的百分比 */
const KIND_PERCENT: Partial<Record<AchievementKind, number>> = {
  analysis: 25, animation: 50, code: 70, paper: 90,
}

/** 从任意文本里识别 S0/S1a/S1b/S2/S3/S5 阶段标记（用于 progressLine 兜底） */
function percentFromStageText(text: string): number | null {
  const matched = /(?:^|[^a-z0-9])S\s*([0-5])\s*([ab])?(?![a-z0-9])/i.exec(text || '')
  if (!matched) return null
  const raw = `S${matched[1]}${(matched[2] ?? '').toUpperCase()}`
  const key = raw === 'S1' ? 'S1A' : raw
  const index = STAGE_ORDER.indexOf(key)
  if (index < 0) return null
  return Math.round(((index + 1) / STAGE_ORDER.length) * 100)
}

/**
 * 成果进度百分比 —— 多信号取最大，保证「有进展就有百分比」。
 *
 * 现实中进度台账的 `phase` 经常是空的（老会话、智能体没打进度行），
 * 只认它会让所有卡片永远 0%。按可靠性从高到低取：
 *   进度台账 phase → progressLine 里的阶段标记 → 快照 commandPhase →
 *   快照 step（0~6 步）→ 已有产物类型（分析 25 / 动画 50 / 代码 70 / 论文 90）。
 * 未交付的统一封顶 99%，避免和「已完成 100%」混淆。
 */
function achievementPercent(input: {
  done: boolean
  stageNow: number | null
  stageTotal: number | null
  phase: string
  progressLine: string
  commandPhase?: string
  step: number
  files: AchievementFile[]
}): number {
  if (input.done) return 100
  const signals: number[] = []
  if (input.stageNow && input.stageTotal) {
    signals.push(Math.round((input.stageNow / input.stageTotal) * 100))
  }
  const fromPhase = percentFromStageText(input.phase)
  if (fromPhase !== null) signals.push(fromPhase)
  const fromLine = percentFromStageText(input.progressLine)
  if (fromLine !== null) signals.push(fromLine)
  const fromCommand = input.commandPhase ? COMMAND_PHASE_PERCENT[input.commandPhase] : undefined
  if (fromCommand !== undefined) signals.push(fromCommand)
  if (input.step > 0) signals.push(Math.round((Math.min(6, input.step) / 6) * 100))
  for (const file of input.files) {
    /* 开题自带的输入件（input/、input_manifest.json）不代表任何阶段成果，别拿来充进度 */
    if (/(?:^|\/)input(?:\/|_manifest\.json$)/i.test(file.path)) continue
    const pct = KIND_PERCENT[file.kind]
    if (pct !== undefined) signals.push(pct)
  }
  if (!signals.length) return 0
  return Math.max(1, Math.min(99, Math.max(...signals)))
}

export function createAchievementLibrary() {
  const sessions = shallowRef<AchievementSession[]>([])
  const loading = ref(false)
  const error = ref('')
  const deletingId = ref('')
  let controller: AbortController | null = null

  async function refresh() {
    controller?.abort()
    sessions.value = []
    error.value = ''
    if (!taskScope.value) { loading.value = false; return }
    const request = controller = new AbortController()
    const agentId = taskScope.value.agentId
    loading.value = true
    try {
      const allSessions = await listSessions(agentId, true, { signal: request.signal })
      if (request.signal.aborted) return
      /* 只列主会话：sub-* 是智能体派发的子会话，没有扩展端点（拉快照必 404），
         且它的产物已合并进父会话的产物树——单独成卡只会重复并制造 404 噪音 */
      const list = allSessions.filter(session => !session.sessionId.startsWith('sub-'))
      // 每批四条，避免历史会话多时一次发出所有文件请求。
      for (let i = 0; i < list.length && !request.signal.aborted; i += 4) {
        const batch = await Promise.all(list.slice(i, i + 4).map(async (session): Promise<AchievementSession | null> => {
          try {
            const [tree, bundle, progress] = await Promise.all([
              fetchArtifactTree(agentId, session.sessionId, request.signal),
              readWorkbenchBundle(session.sessionId, () => !request.signal.aborted),
              fetchSessionProgress(agentId, session.sessionId).catch(() => null),
            ])
            const snapshot = bundle.snapshot
            const problem = snapshot?.fromDetail && snapshot.protoId ? builtinProblem(snapshot.protoId) : null
            /* 标题优先级：手工重命名（session.title 非空）> 题面提取 > 自动标题 ——
               用户显式起的名字必须赢过任何自动推导，否则「重命名」看起来无效 */
            const manualTitle = session.title?.trim() || ''
            /* 非手工命名的标题追加「（我的解答）」——对齐原型卡片标题样式；
               手工重命名是用户显式起的名字，保持原样 */
            const autoTitle = problem?.title ||
              extractAchievementTitle(snapshot?.title || '', session.title)
            const title = manualTitle ||
              (autoTitle.endsWith('（我的解答）') ? autoTitle : `${autoTitle}（我的解答）`)
            /* 来源标签与原型卡片的 tag 对齐：真题带题号，平台案例/自建任务按快照来源区分 */
            const sourceTag = snapshot?.fromDetail && snapshot.protoId
              ? snapshot.protoId
              : snapshot?.caseId ? '平台案例' : '自建任务'
            /* 进度台账（泰迪快课同款）：拉不到不阻塞列表，只少一行进度文案 */
            /* 口径对齐原型与泰迪快课「我的教材」：**只要会话记录存在就展示**，
               产物为空也列出（空跑/失败的会话同样是历史记录，用户要能看见并进去继续）。
               之前 `if (!files.length) return null` 会把这类会话整条丢掉，
               表现为「有记录但我的成果为空」，已按用户口径移除。 */
            const files = collectAchievementFiles(tree)
            const stage = stageProgress(progress?.phase)
            const done = progress?.nextAction === 'DONE'
            const progressLine = progress?.progressLine ?? ''
            const phase = progress?.phase ?? ''
            const percent = achievementPercent({
              done, stageNow: stage?.now ?? null, stageTotal: stage?.total ?? null,
              phase, progressLine, commandPhase: snapshot?.commandPhase,
              step: snapshot?.step ?? 0, files,
            })
            return {
              ...session, title, files, error: '', share: bundle.share, sourceTag,
              progressLine, phase, done, percent,
              stageNow: stage?.now ?? null, stageTotal: stage?.total ?? null,
              keywords: problem?.keywords ?? [],
            }
          } catch (cause) {
            if (!request.signal.aborted) error.value = '部分任务的完成状态读取失败，请刷新重试'
            return null
          }
        }))
        if (request.signal.aborted) return
        sessions.value = [...sessions.value, ...batch.filter((item): item is AchievementSession => item !== null)]
      }
    } catch (cause) {
      if (!request.signal.aborted) error.value = cause instanceof Error ? cause.message : '成果读取失败'
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  }

  /**
   * 删除成果 = 删除会话（与重命名同一个后台，不另开后端）。
   *
   * 调用 agent-platform 现成的 `POST …/sessions/{sid}/clear`（工作台「删除任务」同款）：
   * 墓碑 + 停 run + 清产物目录/状态行/扩展/事件，**不可逆**。
   * 成功后同步清本地任务索引与 caseId→threadId 映射，避免工作台留下指向墓碑的空任务。
   */
  async function remove(sessionId: string): Promise<boolean> {
    if (!taskScope.value || deletingId.value) return false
    deletingId.value = sessionId
    error.value = ''
    try {
      await clearSession(sessionId)
      const task = workTasks.value.find(item => item.threadId === sessionId)
      if (task) removeTask(task.id)
      forgetSessions([sessionId])
      sessions.value = sessions.value.filter(session => session.sessionId !== sessionId)
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '删除失败，请重试'
      return false
    } finally { deletingId.value = '' }
  }

  /**
   * 切换成果分享开关。
   *
   * 先写后端再改本地：写失败时不翻转开关——界面显示「公开中」而别人其实看不到，
   * 比反过来危险得多。写成功后本地即时更新，不等下一次 refresh。
   */
  async function setShare(sessionId: string, share: boolean): Promise<boolean> {
    if (!taskScope.value) return false
    try {
      await writeAchievementShare(sessionId, share)
      if (controller?.signal.aborted) return false
      sessions.value = sessions.value.map(session =>
        session.sessionId === sessionId ? { ...session, share } : session)
      error.value = ''
      return true
    } catch (cause) {
      if (!controller?.signal.aborted) {
        error.value = cause instanceof Error ? cause.message : '分享状态保存失败，请重试'
      }
      return false
    }
  }

  /**
   * 重命名成果（= 会话标题，泰迪快课同款交互）。
   *
   * <p>后端是 UPDATE agent_session_owners，会话不存在时静默影响 0 行——
   * 成果列表里的会话必然已落库，不用担心改了个寂寞。</p>
   */
  async function rename(sessionId: string, title: string): Promise<boolean> {
    const next = title.trim()
    if (!taskScope.value || !next) return false
    try {
      await setSessionTitle(taskScope.value.agentId, sessionId, next)
      /* 同步本地任务标题（工作台任务切换器读 displayTitle）：
         有本地任务就 patch 并推送，没有就把快照里的 displayTitle 一起写回后端 */
      const task = workTasks.value.find(item => item.threadId === sessionId)
      if (task) {
        patchTask(task.id, { displayTitle: next })
        await flushRemote()
      } else {
        const bundle = await readWorkbenchBundle(sessionId)
        if (bundle.snapshot) {
          await writeWorkbench(sessionId, { ...bundle.snapshot, displayTitle: next, updatedAt: Date.now() })
        }
      }
      if (controller?.signal.aborted) return false
      sessions.value = sessions.value.map(session =>
        session.sessionId === sessionId ? { ...session, title: next } : session)
      return true
    } catch (cause) {
      if (!controller?.signal.aborted) {
        error.value = cause instanceof Error ? cause.message : '重命名失败，请重试'
      }
      return false
    }
  }

  function reset() {
    controller?.abort()
    sessions.value = []; error.value = ''; loading.value = false; deletingId.value = ''
  }
  const stop = watch(taskScope, reset, { flush: 'sync' })
  return { sessions, loading, error, deletingId, refresh, remove, setShare, rename, dispose() { reset(); stop() } }
}
