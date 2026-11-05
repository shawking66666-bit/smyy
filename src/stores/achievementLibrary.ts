import { computed, ref, shallowRef, watch } from 'vue'
import { fetchSessionProgress, listSessions, setSessionTitle, type SessionInfo } from '@/api/session'
import { fetchArtifactTree, fetchArtifactContent } from '@/api/artifact'
import type { ArtifactNode } from '@/types/sandbox'
import { taskScope } from '@/stores/taskScope'
import { readWorkbenchBundle, writeAchievementShare, writeWorkbench } from '@/api/workbenchStore'
import { builtinProblem } from '@/data/problemStatement'
import { fetchDeletedAchievements, deleteAchievement } from '@/api/achievements'
import { flattenFiles, pickMainFiles, categoryOf, ARTIFACT_CATEGORIES, type ArtifactCategory, type MainFile } from '@/utils/analysis/artifact/render'
import { loadTasks, tasks, patchTask, flushRemote } from '@/stores/tasks'
import { workTaskTitle } from '@/utils/workTaskTitle'
import { resolveQuestionAnalyses } from '@/utils/analysis/artifact/questionAnalysis'

export type AchievementKind = ArtifactCategory
export const achievementLabels = ARTIFACT_CATEGORIES
export interface AchievementFile extends Omit<MainFile, 'kind'> { kind: AchievementKind }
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

export async function collectAchievementFiles(
  nodes: ArtifactNode[],
  read: (path: string) => Promise<string | null | undefined> = async () => null,
): Promise<AchievementFile[]> {
  const files = await resolveQuestionAnalyses(flattenFiles(nodes), read)
  return pickMainFiles(files).map(file => ({ ...file, kind: categoryOf(file)! }))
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

export function createAchievementLibrary() {
  loadTasks()
  const storedSessions = shallowRef<AchievementSession[]>([])
  const sessions = computed(() => storedSessions.value.map(session => {
    const task = tasks.value.find(task => task.threadId === session.sessionId)
    return task ? { ...session, title: workTaskTitle(task) } : session
  }))
  const loading = ref(false)
  const error = ref('')
  const deletingId = ref('')
  let controller: AbortController | null = null
  let deleteController: AbortController | null = null
  const deletedIds = new Set<string>()

  async function refresh() {
    controller?.abort()
    storedSessions.value = []
    error.value = ''
    if (!taskScope.value) { loading.value = false; return }
    const request = controller = new AbortController()
    const agentId = taskScope.value.agentId
    loading.value = true
    try {
      const [allSessions, deleted] = await Promise.all([
        listSessions(agentId, true, { signal: request.signal }),
        fetchDeletedAchievements(agentId, request.signal),
      ])
      if (request.signal.aborted) return
      deleted.forEach(id => deletedIds.add(id))
      /* 只列主会话：sub-* 是智能体派发的子会话，没有扩展端点（拉快照必 404），
         且它的产物已合并进父会话的产物树——单独成卡只会重复并制造 404 噪音 */
      const list = allSessions.filter(session =>
        !session.sessionId.startsWith('sub-') && !deletedIds.has(session.sessionId))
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
            const title = snapshot
              ? workTaskTitle(snapshot) || problem?.title || session.title || '未命名赛题'
              : session.title || '未命名赛题'
            /* 来源标签与原型卡片的 tag 对齐：真题带题号，平台案例/自建任务按快照来源区分 */
            const sourceTag = snapshot?.fromDetail && snapshot.protoId
              ? snapshot.protoId
              : snapshot?.caseId ? '平台案例' : '自建任务'
            /* 进度台账（泰迪快课同款）：拉不到不阻塞列表，只少一行进度文案 */
            /* 口径对齐原型与泰迪快课「我的教材」：有产物就展示，进行中的也列出来
               （徽章区分已完成/进行中），不再要求「四件套+QA 通过」才收录——
               那个闸门曾让列表长期为空，看起来像功能没做 */
            const files = await collectAchievementFiles(tree, async path =>
              (await fetchArtifactContent(agentId, session.sessionId, path, request.signal)).content)
            if (!files.length) return null
            const stage = stageProgress(progress?.phase)
            return {
              ...session, title, files, error: '', share: bundle.share, sourceTag,
              progressLine: progress?.progressLine ?? '', phase: progress?.phase ?? '',
              done: progress?.nextAction === 'DONE',
              stageNow: stage?.now ?? null, stageTotal: stage?.total ?? null,
              keywords: problem?.keywords ?? [],
            }
          } catch (cause) {
            if (!request.signal.aborted) error.value = '部分任务的完成状态读取失败，请刷新重试'
            return null
          }
        }))
        if (request.signal.aborted) return
        storedSessions.value = [...sessions.value, ...batch.filter((item): item is AchievementSession => item !== null && !deletedIds.has(item.sessionId))]
      }
    } catch (cause) {
      if (!request.signal.aborted) error.value = cause instanceof Error ? cause.message : '成果读取失败'
    } finally {
      if (!request.signal.aborted) loading.value = false
    }
  }

  async function remove(sessionId: string): Promise<boolean> {
    if (!taskScope.value || deletingId.value) return false
    const request = deleteController = new AbortController()
    deletingId.value = sessionId
    error.value = ''
    try {
      await deleteAchievement(taskScope.value.agentId, sessionId, request.signal)
      if (request.signal.aborted) return false
      deletedIds.add(sessionId)
      storedSessions.value = sessions.value.filter(session => session.sessionId !== sessionId)
      return true
    } catch (cause) {
      if (!request.signal.aborted) error.value = cause instanceof Error ? cause.message : '删除失败，请重试'
      return false
    } finally { if (!request.signal.aborted) deletingId.value = '' }
  }

  /**
   * 切换成果分享开关。
   *
   * 先写后端再改本地：写失败时不翻转开关——界面显示「公开中」而别人其实看不到，
   * 比反过来危险得多。写成功后本地即时更新，不等下一次 refresh。
   */
  async function setShare(sessionId: string, share: boolean): Promise<boolean> {
    if (!taskScope.value) return false
    error.value = ''
    try {
      await writeAchievementShare(sessionId, share)
      if (controller?.signal.aborted) return false
      storedSessions.value = sessions.value.map(session =>
        session.sessionId === sessionId ? { ...session, share } : session)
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
      const task = tasks.value.find(task => task.threadId === sessionId)
      if (task) {
        patchTask(task.id, { displayTitle: next })
        await flushRemote()
      } else {
        const bundle = await readWorkbenchBundle(sessionId)
        if (bundle.snapshot) await writeWorkbench(sessionId, { ...bundle.snapshot, displayTitle: next, updatedAt: Date.now() })
      }
      if (controller?.signal.aborted) return false
      storedSessions.value = sessions.value.map(session =>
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
    controller?.abort(); deleteController?.abort(); deletedIds.clear()
    storedSessions.value = []; error.value = ''; loading.value = false; deletingId.value = ''
  }
  const stop = watch(taskScope, reset, { flush: 'sync' })
  return { sessions, loading, error, deletingId, refresh, remove, setShare, rename, dispose() { reset(); stop() } }
}
