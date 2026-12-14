export { extractAchievementTitle, isTruncatedTitle, resolveFullAchievementTitle } from '@/utils/achievementTitle'
import { ref, shallowRef, watch } from 'vue'
import { fetchSessionProgress, fetchSessionWorkState, type SessionProgress, type SessionWorkState, setSessionTitle, type SessionInfo } from '@/api/session'
import { fetchArtifactTree } from '@/api/artifact'
import type { ArtifactNode } from '@/types/sandbox'
import { taskScope } from '@/stores/taskScope'
import { readWorkbenchBundle, writeAchievementShare, writeWorkbench } from '@/api/workbenchStore'
import { builtinProblem } from '@/data/problemStatement'
import { snapshotOf, patchTask, tasks as workTasks } from '@/stores/tasks'
import { latestAchievementGroups, renameSavedAchievements, trashSavedAchievements, saveLatestAchievements, type SavedAchievement } from '@/api/savedAchievements'
import { refreshTaskDirectory, taskDirectory, directoryError, updateTaskDirectoryTitle } from '@/stores/taskDirectory'
import { TASK_TITLE_MAX_LENGTH } from '@/utils/achievementTitle'
import { achievementStage, achievementPercent, MILESTONE_TOTAL } from '@/utils/analysis/achievementProgress'

export type AchievementKind = 'analysis' | 'animation' | 'code' | 'paper' | 'other'
export const achievementLabels: Record<AchievementKind, string> = {
  analysis: '分析', animation: '动画', code: '代码', paper: '论文', other: '其他文件',
}
export interface AchievementFile extends ArtifactNode { kind: AchievementKind }
export interface AchievementSession extends SessionInfo {
  localTaskId?: string
  localOnly?: boolean
  savedFiles: SavedAchievement[]
  sourceAvailable: boolean | null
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
  statusLabel?: string
  done: boolean
  /** 进度百分比（0~100）：多信号兜底计算，见 achievementPercent() */
  percent: number
  /** 阶段进度（对齐原型「进行中 3/6」徽章）：phase 映射到固定阶段序列的序号，未知为 null */
  stageNow: number | null
  stageTotal: number | null
  /** 题型方法关键词（对齐原型「题型：MILP / …」行），非内置题为空数组 */
  keywords: string[]
  /** 关联题目，仅用于恢复上下文，不作为任务去重依据。 */
  caseId: string
  /** 未截断的完整名称（鼠标悬浮 title 用） */
  fullTitle: string
}

/** 保存包和会话按同一个执行身份收敛，不按题名隐藏独立任务。 */
export function dedupeAchievementSessions(items: AchievementSession[]): AchievementSession[] {
  return [...new Map(items.map(item => [item.sessionId, item])).values()].sort(byUpdatedAtDesc)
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

/**
 * 成果库按更新时间倒序展示（最新的在最上面）。
 *
 * 列表是「已保存成果分组 + 会话列表」两段拼出来的：已保存成果先入表，
 * 进行中会话按批次追加，天然顺序是「归档的先出现」。这里只按卡片上
 * 展示的同一个 updatedAt 排序，保证列表顺序和用户看到的「更新于」一致；
 * 时间相同或无时间时按 sessionId 稳定排序，避免刷新时卡片乱跳。
 */
function byUpdatedAtDesc(a: AchievementSession, b: AchievementSession): number {
  return (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || a.sessionId.localeCompare(b.sessionId)
}

function stageProgress(phase: string | undefined): { now: number; total: number } | null {
  const index = STAGE_ORDER.indexOf((phase ?? '').trim().toUpperCase())
  return index < 0 ? null : { now: index + 1, total: STAGE_ORDER.length }
}

/**
 * 成果进度百分比 —— 见 `utils/analysis/achievementProgress.ts`。
 *
 * 2026-11-13 换口径：旧实现「阶段序号 / 6」让 `phase=S5` 直接顶到 99%，
 * 产物侧又按后缀拍档（.md=25 / .py=70 / .docx=90），刚建的任务靠 commandPhase
 * 拿 20% —— 三条信号都在猜且都比事实乐观。现在按「里程碑达成数 / 7」，
 * 未交付最高 86%，每格都能指认到具体产物。
 */
export { achievementPercent, MILESTONE_TOTAL }

function sessionLabel(progress: SessionProgress | null, work?: SessionWorkState): string {
  const state = work?.status.externalState?.state
  if (!work || !progress) return '状态待确认'
  if (work.busy) return '运行中'
  if (state === 'STOPPED') return '已停止'
  if (state === 'WAITING_HITL' || progress.nextAction === 'WAIT_HITL') return '等待确认'
  if (state === 'NEEDS_ATTENTION') return '需处理'
  if (work.busy === null) return '状态待确认'
  return ''
}

// 旧平台以 pendingWork 报告后台工作。只用于成果判定，避免改变工作台续跑策略。
function deliveryIdle(work: SessionWorkState): boolean {
  const { status } = work
  if (work.busy !== false || (status.externalState?.state === 'RUNNING' && work.liveRun !== false)) return false
  return work.authoritativeIdle ||
    (status.backgroundBusy === undefined && status.running === false && status.pendingWork === false)
}

async function deliveryConfirmed(agent: string, progress: SessionProgress, parent: SessionWorkState, tree: ArtifactNode[], signal: AbortSignal) {
  if (progress.nextAction === 'DONE') return true
  if (progress.nextAction === 'CONTINUE' && parent.status.externalState?.state !== 'COMPLETED') return false
  // 只沿最新论文主文件的归属查询，不能把任意子任务完成当作整题交付。
  const paper = latestAchievementGroups(tree).get('paper')?.[0]
  const child = paper?.path.match(/^(sub-[\w-]+)\/artifacts\/.+\/paper\/[^/]+\.(?:docx|pdf)$/i)?.[1]
  if (!child || signal.aborted) return false
  const [final, work] = await Promise.all([
    fetchSessionProgress(agent, child, signal),
    fetchSessionWorkState(agent, child, undefined, { signal }),
  ])
  if (final.nextAction !== 'DONE' || !deliveryIdle(work) || sessionLabel(final, work)) return false
  // 旧台账可以只有 DONE。明确的非交付阶段、草稿、空文件不能用缺省规则放行。
  if (final.phase?.trim()) return achievementStage(final.phase) === 'S5'
  const stage = achievementStage(final.progressLine)
  if (stage) return stage === 'S5'
  return paper.size > 0 && !/初稿|草稿|draft/i.test(paper.name)
}

export function createAchievementLibrary() {
  const sessions = shallowRef<AchievementSession[]>([])
  const loading = ref(false)
  const error = ref('')
  const deletingId = ref('')
  const savingId = ref('')
  const trash = ref(false)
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
      await refreshTaskDirectory()
      if (request.signal.aborted) return
      error.value = directoryError.value
      const list = taskDirectory.value.filter(item => item.inTrash === trash.value)
      sessions.value = list.map(item => ({
        ...item, localTaskId: item.localTask?.id, savedFiles: item.savedFiles,
        files: [], error: '', share: item.bundle.share, sourceTag: '', progressLine: '', phase: '', done: false,
        percent: 0, stageNow: null, stageTotal: null, keywords: [],
        caseId: item.bundle.snapshot?.caseId || item.localTask?.caseId || '', fullTitle: item.fullTitle,
      }))
      if (trash.value) return
      // 每批四条，避免历史会话多时一次发出所有文件请求。
      for (let i = 0; i < list.length && !request.signal.aborted; i += 4) {
        const batch = await Promise.all(list.slice(i, i + 4).map(async (session): Promise<AchievementSession> => {
          const base = sessions.value.find(item => item.sessionId === session.sessionId)!
          if (session.localOnly || session.sourceAvailable !== true) return base
          try {
            const [treeResult, progressResult, workResult] = await Promise.allSettled([
              fetchArtifactTree(agentId, session.sessionId, request.signal),
              fetchSessionProgress(agentId, session.sessionId, request.signal),
              fetchSessionWorkState(agentId, session.sessionId, undefined, { signal: request.signal }),
            ])
            const tree = treeResult.status === 'fulfilled' ? treeResult.value : []
            const progress = progressResult.status === 'fulfilled' ? progressResult.value : null
            const itemError = treeResult.status === 'rejected' || progressResult.status === 'rejected'
              ? '部分成果或进度暂时无法读取，请刷新重试' : ''
            const bundle = session.bundle
            const snapshot = bundle.snapshot
            const problem = snapshot?.fromDetail && snapshot.protoId ? builtinProblem(snapshot.protoId) : null
            /* 来源标签与原型卡片的 tag 对齐：真题带题号，平台案例/自建任务按快照来源区分 */
            const sourceTag = snapshot?.fromDetail && snapshot.protoId
              ? snapshot.protoId
              : snapshot?.caseId ? '平台案例' : '自建任务'
            const files = collectAchievementFiles(tree)
            const work = workResult.status === 'fulfilled' ? workResult.value : undefined
            const progressLine = progress?.progressLine ?? ''
            const phase = achievementStage(progress?.phase) ?? achievementStage(progressLine) ?? ''
            const stage = stageProgress(phase)
            let statusLabel = sessionLabel(progress, work)
            let done = false
            if (progress && work && deliveryIdle(work) && !statusLabel) {
              try {
                done = await deliveryConfirmed(agentId, progress, work, tree, request.signal)
              } catch {
                statusLabel = '交付待确认'
              }
            }
            if (!done && !statusLabel && work?.status.running && work.liveRun === false) statusLabel = '本轮已结束'
            const percent = achievementPercent({ done, phase, progressLine, files })
            const resolvedTitle = session.title || '未命名赛题'
            return {
              ...session, title: resolvedTitle,
              savedFiles: session.savedFiles, sourceAvailable: true, localTaskId: session.localTask?.id,
              files, error: itemError, share: bundle.share, sourceTag,
              progressLine, phase, done, percent, statusLabel,
              stageNow: stage?.now ?? null, stageTotal: stage?.total ?? null,
              keywords: problem?.keywords ?? [],
              caseId: snapshot?.caseId ?? '',
              fullTitle: session.fullTitle,
            }
          } catch (cause) {
            if (!request.signal.aborted) error.value = '部分任务的完成状态读取失败，请刷新重试'
            return { ...base, error: '成果信息暂时无法读取，请刷新重试' }
          }
        }))
        if (request.signal.aborted) return
        const merged = new Map(sessions.value.map(item => [item.sessionId, item]))
        for (const item of batch) if (item) merged.set(item.sessionId, item)
        sessions.value = dedupeAchievementSessions([...merged.values()])
      }
    } catch (cause) {
      if (!request.signal.aborted) error.value = cause instanceof Error ? cause.message : '成果读取失败'
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  }

  /**
   * 成果移入回收站与清理原会话分开。
   */
  async function remove(sessionId: string): Promise<boolean> {
    if (!taskScope.value || deletingId.value) return false
    deletingId.value = sessionId
    error.value = ''
    try {
      await trashSavedAchievements(taskScope.value.agentId, sessionId, !trash.value)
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

  /** 独立成果为主记录；原会话和工作台快照同步同一个手动名称。 */
  async function rename(sessionId: string, title: string): Promise<boolean> {
    const next = title.trim()
    if (!taskScope.value || !next) return false
    if (next.length > TASK_TITLE_MAX_LENGTH) {
      error.value = `成果名称不能超过 ${TASK_TITLE_MAX_LENGTH} 字，请缩短名称后重试`
      return false
    }
    const scope = taskScope.value
    const target = sessions.value.find(item => item.sessionId === sessionId)
    if (!target) return false
    const isCurrent = () => taskScope.value?.key === scope.key && !controller?.signal.aborted
    const retained = target.savedFiles.length > 0
    let stored = false
    error.value = ''
    try {
      if (retained) await renameSavedAchievements(scope.agentId, sessionId, next)
      else await setSessionTitle(scope.agentId, sessionId, next, { isCurrent })
      if (!isCurrent()) return false
      stored = true
      const task = workTasks.value.find(item => item.threadId === sessionId)
      if (task) patchTask(task.id, { displayTitle: next, displayTitleSource: 'manual' })
      updateTaskDirectoryTitle(sessionId, next)
      sessions.value = sessions.value.map(item => item.sessionId === sessionId ? {
        ...item, title: next, fullTitle: next,
        savedFiles: item.savedFiles.map(file => ({ ...file, title: next })),
      } : item)
      if (target.sourceAvailable !== false) {
        if (retained) await setSessionTitle(scope.agentId, sessionId, next, { isCurrent })
        if (!isCurrent()) return false
        const snapshot = task ? snapshotOf(task) : (await readWorkbenchBundle(sessionId, isCurrent)).snapshot
        if (!isCurrent()) return false
        if (snapshot) await writeWorkbench(sessionId,
          { ...snapshot, displayTitle: next, displayTitleSource: 'manual', updatedAt: Date.now() }, isCurrent)
      }
      return true
    } catch (cause) {
      if (isCurrent()) error.value = (stored ? '名称已保存，但原对话名称同步未完成，请重试：' : '')
        + (cause instanceof Error ? cause.message : '重命名失败，请重试')
      return false
    }
  }

  function reset() {
    controller?.abort()
    sessions.value = []; error.value = ''; loading.value = false; deletingId.value = ''
  }
  const stop = watch(taskScope, reset, { flush: 'sync' })
  async function save(session: AchievementSession): Promise<boolean> {
    if (!taskScope.value || savingId.value) return false
    const agentId = taskScope.value.agentId
    savingId.value = session.sessionId
    error.value = ''
    try {
      const tree = await fetchArtifactTree(agentId, session.sessionId, controller?.signal)
      const savedFiles = await saveLatestAchievements(agentId, session.sessionId, session.fullTitle || session.title || '未命名赛题', tree, [], controller?.signal)
      if (!savedFiles.length) throw new Error('还没有可保存的分析、代码、动画或论文')
      if (controller?.signal.aborted) return false
      sessions.value = sessions.value.map(item => item.sessionId === session.sessionId ? { ...item, savedFiles } : item)
      return true
    } catch (cause) {
      if (!controller?.signal.aborted) error.value = cause instanceof Error ? cause.message : '保存失败，请重试'
      return false
    } finally { savingId.value = '' }
  }
  return { sessions, loading, error, deletingId, savingId, trash, refresh, remove, save, setShare, rename, dispose() { reset(); stop() } }
}
