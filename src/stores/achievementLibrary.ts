import { ref, shallowRef, watch } from 'vue'
import { fetchSessionProgress, fetchSessionTranscript, listSessions, setSessionTitle, type SessionInfo } from '@/api/session'
import { fetchArtifactTree } from '@/api/artifact'
import type { ArtifactNode } from '@/types/sandbox'
import { taskScope } from '@/stores/taskScope'
import { readWorkbenchBundle, writeAchievementShare, writeWorkbench } from '@/api/workbenchStore'
import { builtinProblem } from '@/data/problemStatement'
import { flushRemote, patchTask, tasks as workTasks } from '@/stores/tasks'
import { listSavedAchievements, renameSavedAchievements, trashSavedAchievements, saveLatestAchievements, type SavedAchievement } from '@/api/savedAchievements'
import { achievementPercent, MILESTONE_TOTAL } from '@/utils/analysis/achievementProgress'

export type AchievementKind = 'analysis' | 'animation' | 'code' | 'paper' | 'other'
export const achievementLabels: Record<AchievementKind, string> = {
  analysis: '分析', animation: '动画', code: '代码', paper: '论文', other: '其他文件',
}
export interface AchievementFile extends ArtifactNode { kind: AchievementKind }
export interface AchievementSession extends SessionInfo {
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
  done: boolean
  /** 进度百分比（0~100）：多信号兜底计算，见 achievementPercent() */
  percent: number
  /** 阶段进度（对齐原型「进行中 3/6」徽章）：phase 映射到固定阶段序列的序号，未知为 null */
  stageNow: number | null
  stageTotal: number | null
  /** 题型方法关键词（对齐原型「题型：MILP / …」行），非内置题为空数组 */
  keywords: string[]
  /** 关联的题目键（去重兜底用） */
  caseId: string
  /** 未截断的完整名称（鼠标悬浮 title 用） */
  fullTitle: string
}

const FULL_TITLE_MAX_LEN = 300

export function isTruncatedTitle(title: string): boolean {
  return /(?:\.\.\.|…)$/.test((title || '').replace(/（我的解答）$/, '').trim())
}

function compactWithOffsets(text: string): { compact: string; offsets: number[] } {
  let compact = ''
  const offsets: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (!/\s/.test(text[i])) {
      compact += text[i]
      offsets.push(i)
    }
  }
  return { compact, offsets }
}

function extractTitleMatch(candidate: string, prefix: string, compactPrefix: string): string | null {
  const normalized = candidate.replace(/\s+/g, ' ').trim()
  if (!normalized || isTruncatedTitle(normalized)) return null
  if (normalized.startsWith(prefix) && normalized.length > prefix.length) {
    const sliced = normalized.slice(0, FULL_TITLE_MAX_LEN).trim()
    return isTruncatedTitle(sliced) ? null : sliced
  }
  const { compact, offsets } = compactWithOffsets(normalized)
  if (!compact || compact.length <= compactPrefix.length) return null
  const needles = compactPrefix.length >= 12 ? [compactPrefix, compactPrefix.slice(0, -1)] : [compactPrefix]
  for (const allowContains of [false, true]) {
    for (const needle of needles) {
      const idx = allowContains ? compact.indexOf(needle) : (compact.startsWith(needle) ? 0 : -1)
      if (idx < 0) continue
      const restCompactLen = compact.length - idx
      if (restCompactLen <= needle.length) continue
      const startOffset = offsets[idx] ?? 0
      const sliced = normalized.slice(startOffset, startOffset + FULL_TITLE_MAX_LEN).trim()
      if (sliced.length > prefix.length && !isTruncatedTitle(sliced)) return sliced
    }
  }
  return null
}

export function resolveFullAchievementTitle(
  displayTitle: string,
  ...candidates: Array<string | null | undefined>
): string {
  const cleanDisplay = (displayTitle || '').replace(/\s+/g, ' ').trim()
  if (!cleanDisplay) return '未命名赛题'
  if (!isTruncatedTitle(cleanDisplay)) return cleanDisplay
  const prefix = cleanDisplay.replace(/（我的解答）$/, '').replace(/(?:\.\.\.|…)+$/, '').trim()
  const compactPrefix = prefix.replace(/\s+/g, '')
  if (!prefix || !compactPrefix) return cleanDisplay
  for (const raw of candidates) {
    if (!raw) continue
    const lines = raw.split(/\r?\n/).map(line => line.replace(/^\s*#{1,6}\s*/, '').trim()).filter(Boolean)
    const variants = [...lines, raw]
    for (const variant of variants) {
      const matched = extractTitleMatch(variant, prefix, compactPrefix)
      if (matched) return matched
    }
  }
  return cleanDisplay
}

function normalizeDedupTitle(title: string): string {
  return (title || '')
    .replace(/（我的解答）$/, '')
    .replace(/(?:\.\.\.|…)+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

function achievementDedupKey(item: AchievementSession): string {
  const norm = normalizeDedupTitle(item.title || item.fullTitle || '')
  if (norm && norm !== '未命名赛题') {
    return `title:${norm}`
  }
  if (item.caseId && !item.caseId.startsWith('session-')) {
    return `case:${item.caseId}`
  }
  return `sid:${item.sessionId}`
}

/**
 * 同一道赛题的独立保存会话各自保留，确保重命名、回收站和返回原对话仍指向正确会话。
 * 只收敛未保存的重复会话，保留进度更高、产物更全且最新的一条。
 */
export function dedupeAchievementSessions(items: AchievementSession[]): AchievementSession[] {
  const groups = new Map<string, AchievementSession[]>()
  for (const item of items) {
    const key = achievementDedupKey(item)
    const bucket = groups.get(key)
    if (bucket) bucket.push(item)
    else groups.set(key, [item])
  }
  const out: AchievementSession[] = []
  for (const bucket of groups.values()) {
    const saved = bucket.filter(item => item.savedFiles.length > 0)
    if (saved.length > 0) {
      out.push(...saved)
      continue
    }
    const sorted = [...bucket].sort((a, b) =>
      (b.done ? 1 : 0) - (a.done ? 1 : 0)
      || b.percent - a.percent
      || b.files.length - a.files.length
      || byUpdatedAtDesc(a, b))
    if (sorted[0]) out.push(sorted[0])
  }
  return out.sort(byUpdatedAtDesc)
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
      const [saved, removed] = await Promise.all([
        listSavedAchievements(agentId, trash.value, request.signal),
        listSavedAchievements(agentId, !trash.value, request.signal),
      ])
      if (request.signal.aborted) return
      const groups = new Map<string, SavedAchievement[]>()
      for (const item of saved) groups.set(item.sessionId, [...(groups.get(item.sessionId) ?? []), item])
      sessions.value = [...groups].map(([sessionId, savedFiles]) => ({
        sessionId, savedFiles, sourceAvailable: null, title: savedFiles[0].title,
        updatedAt: savedFiles[0].savedAt, summary: '', archivedAt: null,
        files: [], error: '', share: false, sourceTag: '', progressLine: '', phase: '', done: false,
        percent: 0, stageNow: null, stageTotal: null, keywords: [],
        caseId: '', fullTitle: savedFiles[0].title,
      })).sort(byUpdatedAtDesc)
      if (trash.value) return
      let allSessions: SessionInfo[]
      try { allSessions = await listSessions(agentId, true, { signal: request.signal }) }
      catch {
        if (!request.signal.aborted) error.value = '原对话暂时不可用，已保存成果仍可查看和下载'
        return
      }
      if (request.signal.aborted) return
      const liveIds = new Set(allSessions.map(item => item.sessionId))
      sessions.value = sessions.value.map(item => ({ ...item, sourceAvailable: liveIds.has(item.sessionId) }))
      const hidden = new Set(removed.map(item => item.sessionId))
      /* 只列主会话：sub-* 是智能体派发的子会话，没有扩展端点（拉快照必 404），
         且它的产物已合并进父会话的产物树——单独成卡只会重复并制造 404 噪音 */
      const list = allSessions.filter(session => !session.sessionId.startsWith('sub-') && !hidden.has(session.sessionId))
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
            const percent = achievementPercent({ done, phase, progressLine, files })
            const resolvedTitle = groups.get(session.sessionId)?.[0].title || title
            const localTask = workTasks.value.find(item => item.threadId === session.sessionId)
            let fullTitle = resolveFullAchievementTitle(
              resolvedTitle,
              snapshot?.displayTitle,
              snapshot?.title,
              localTask?.displayTitle,
              localTask?.title,
              session.summary,
            )
            if (isTruncatedTitle(fullTitle)) {
              const transcript = await fetchSessionTranscript(
                agentId,
                session.sessionId,
                undefined,
                { signal: request.signal },
              ).catch(() => null)
              const userTexts = (transcript?.messages ?? [])
                .filter(msg => msg.role === 'user')
                .map(msg => (msg.content ?? []).map(part => part.text ?? '').join('\n').trim())
                .filter(Boolean)
              if (userTexts.length) {
                fullTitle = resolveFullAchievementTitle(resolvedTitle, ...userTexts)
              }
            }
            return {
              ...session, title: resolvedTitle,
              savedFiles: groups.get(session.sessionId) ?? [], sourceAvailable: true,
              files, error: '', share: bundle.share, sourceTag,
              progressLine, phase, done, percent,
              stageNow: stage?.now ?? null, stageTotal: stage?.total ?? null,
              keywords: problem?.keywords ?? [],
              caseId: snapshot?.caseId ?? '',
              fullTitle,
            }
          } catch (cause) {
            if (!request.signal.aborted) error.value = '部分任务的完成状态读取失败，请刷新重试'
            return null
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
      if (sessions.value.find(item => item.sessionId === sessionId)?.savedFiles.length) {
        await renameSavedAchievements(taskScope.value.agentId, sessionId, next)
        if (controller?.signal.aborted) return false
        sessions.value = sessions.value.map(item => item.sessionId === sessionId ? { ...item, title: next,
          fullTitle: next,
          savedFiles: item.savedFiles.map(file => ({ ...file, title: next })) } : item)
        return true
      }
      await setSessionTitle(taskScope.value.agentId, sessionId, next)
      /* 同步本地任务标题（工作台任务切换器读 displayTitle）：
         有本地任务就 patch 并推送，没有就把快照里的 displayTitle 一起写回后端 */
      const task = workTasks.value.find(item => item.threadId === sessionId)
      if (task) {
        patchTask(task.id, { displayTitle: next, displayTitleSource: 'manual' })
        await flushRemote()
      } else {
        const bundle = await readWorkbenchBundle(sessionId)
        if (bundle.snapshot) {
          await writeWorkbench(sessionId, { ...bundle.snapshot, displayTitle: next, displayTitleSource: 'manual', updatedAt: Date.now() })
        }
      }
      if (controller?.signal.aborted) return false
      sessions.value = sessions.value.map(session =>
        session.sessionId === sessionId ? { ...session, title: next, fullTitle: next } : session)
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
  async function save(session: AchievementSession): Promise<boolean> {
    if (!taskScope.value || savingId.value) return false
    const agentId = taskScope.value.agentId
    savingId.value = session.sessionId
    error.value = ''
    try {
      const tree = await fetchArtifactTree(agentId, session.sessionId, controller?.signal)
      const savedFiles = await saveLatestAchievements(agentId, session.sessionId, session.title || '未命名赛题', tree, [], controller?.signal)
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
