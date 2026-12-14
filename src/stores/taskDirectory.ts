import { computed, ref, shallowRef, watch } from 'vue'
import { listSessions, fetchSessionTranscript, type SessionInfo } from '@/api/session'
import { listSavedAchievements, type SavedAchievement } from '@/api/savedAchievements'
import { readWorkbenchBundle, type WorkbenchBundle } from '@/api/workbenchStore'
import { tasks, type WorkTask } from '@/stores/tasks'
import { taskScope } from '@/stores/taskScope'
import { builtinProblem } from '@/data/problemStatement'
import { extractAchievementTitle, isAutomaticMessageTitle, isTruncatedTitle, resolveFullAchievementTitle, stripAutomaticTitleSuffix } from '@/utils/achievementTitle'
import { workTaskTitle } from '@/utils/workTaskTitle'

export interface DirectoryTask extends SessionInfo {
  taskId: string
  localTask: WorkTask | null
  localOnly: boolean
  sourceAvailable: boolean | null
  savedFiles: SavedAchievement[]
  inTrash: boolean
  bundle: WorkbenchBundle
  fullTitle: string
}

interface DirectorySources {
  sessions: SessionInfo[]
  saved: SavedAchievement[]
  removed: SavedAchievement[]
  bundles: Map<string, WorkbenchBundle>
  fullTitles: Map<string, string>
  sessionsAvailable: boolean
}

const emptySources = (): DirectorySources => ({ sessions: [], saved: [], removed: [], bundles: new Map(), fullTitles: new Map(), sessionsAvailable: false })
const sources = shallowRef<DirectorySources>(emptySources())
export const directoryLoading = ref(false)
export const directoryError = ref('')

/** 一个主会话是一条执行任务；题名、caseId 和相同题面都不构成合并证据。 */
export function buildTaskDirectory(input: DirectorySources, localTasks: WorkTask[]): DirectoryTask[] {
  const records = new Map<string, SessionInfo>()
  const localBySession = new Map(localTasks.filter(task => task.threadId).map(task => [task.threadId, task]))
  const savedBySession = new Map<string, SavedAchievement[]>()
  const removed = new Set(input.removed.map(item => item.sessionId))
  for (const item of [...input.saved, ...input.removed]) savedBySession.set(item.sessionId, [...(savedBySession.get(item.sessionId) ?? []), item])
  for (const item of [...input.saved, ...input.removed]) {
    if (!records.has(item.sessionId)) records.set(item.sessionId, {
      sessionId: item.sessionId, title: item.title, summary: '', updatedAt: item.savedAt, archivedAt: null,
    })
  }
  for (const item of input.sessions) if (!item.sessionId.startsWith('sub-')) records.set(item.sessionId, item)
  for (const task of localTasks) {
    if (task.threadId && records.has(task.threadId)) continue
    const sessionId = task.threadId || `draft:${task.id}`
    records.set(sessionId, { sessionId, title: workTaskTitle(task), summary: '',
      updatedAt: new Date(task.updatedAt || task.createdAt).toISOString(), archivedAt: null })
  }
  const liveIds = new Set(input.sessions.map(item => item.sessionId))
  return [...records.values()].filter(item => !item.sessionId.startsWith('sub-')).map(session => {
    const localTask = localBySession.get(session.sessionId)
      ?? localTasks.find(task => !task.threadId && `draft:${task.id}` === session.sessionId) ?? null
    const savedFiles = savedBySession.get(session.sessionId) ?? []
    const bundle = input.bundles.get(session.sessionId) ?? { snapshot: null, share: false }
    const snapshot = bundle.snapshot
    const problem = snapshot?.fromDetail && snapshot.protoId ? builtinProblem(snapshot.protoId) : null
    const named = localTask?.displayTitleSource === 'manual' ? localTask.displayTitle
      : snapshot?.displayTitleSource === 'manual' ? snapshot.displayTitle : ''
    const rawLabels = [savedFiles[0]?.title, session.title?.trim()]
      .filter((value): value is string => Boolean(value && !isAutomaticMessageTitle(value)))
      .map(value => stripAutomaticTitleSuffix(value))
      .filter(Boolean)
    const taskTitle = workTaskTitle(localTask || { title: snapshot?.title || '', displayTitle: snapshot?.displayTitle,
      displayTitleSource: snapshot?.displayTitleSource, protoId: snapshot?.protoId || '', fromDetail: snapshot?.fromDetail,
      paperNames: snapshot?.paperNames })
    const cleanTaskTitle = taskTitle !== '未命名赛题' ? taskTitle : ''
    const preferredLabel = rawLabels[0] && (!isTruncatedTitle(rawLabels[0]) || !(cleanTaskTitle || problem?.title))
      ? rawLabels[0]
      : ''
    const title = named || preferredLabel || cleanTaskTitle
      || problem?.title || extractAchievementTitle(isAutomaticMessageTitle(snapshot?.title || '') ? '' : snapshot?.title || '', null)
    const times = [session.updatedAt, ...savedFiles.map(file => file.savedAt)]
    if (localTask) times.push(new Date(localTask.updatedAt || localTask.createdAt).toISOString())
    return {
      ...session, title,
      updatedAt: times.sort((a, b) => (Date.parse(b) || 0) - (Date.parse(a) || 0))[0],
      taskId: localTask?.id || `session:${session.sessionId}`,
      localTask, localOnly: !!localTask && !localTask.threadId,
      sourceAvailable: input.sessionsAvailable ? liveIds.has(session.sessionId) : null,
      savedFiles, inTrash: removed.has(session.sessionId), bundle,
      fullTitle: input.fullTitles.get(session.sessionId) || resolveFullAchievementTitle(title, snapshot?.displayTitle, snapshot?.title,
        localTask?.displayTitle, localTask?.title, session.summary),
    }
  }).sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
    || a.sessionId.localeCompare(b.sessionId))
}

export const taskDirectory = computed(() => buildTaskDirectory(sources.value, tasks.value))

export function updateTaskDirectoryTitle(sessionId: string, title: string): void {
  const current = sources.value
  const bundle = current.bundles.get(sessionId)
  const bundles = new Map(current.bundles)
  if (bundle?.snapshot) bundles.set(sessionId, { ...bundle,
    snapshot: { ...bundle.snapshot, displayTitle: title, displayTitleSource: 'manual' } })
  const fullTitles = new Map(current.fullTitles)
  fullTitles.delete(sessionId)
  sources.value = {
    ...current, bundles, fullTitles,
    sessions: current.sessions.map(item => item.sessionId === sessionId ? { ...item, title } : item),
    saved: current.saved.map(item => item.sessionId === sessionId ? { ...item, title } : item),
    removed: current.removed.map(item => item.sessionId === sessionId ? { ...item, title } : item),
  }
}

/** 仅在平台确认 clear 成功后撤下目录中的原会话；独立成果仍然保留。 */
export function forgetTaskDirectorySession(sessionId: string): void {
  clearedDuringRefresh.add(sessionId)
  sources.value = { ...sources.value, sessions: sources.value.sessions.filter(item => item.sessionId !== sessionId) }
}
let request: AbortController | null = null
let pending: Promise<void> | null = null
const clearedDuringRefresh = new Set<string>()

/** 三处入口共享读取结果；只拉目录和快照，不读取产物、更不发起运行。 */
export async function refreshTaskDirectory(): Promise<void> {
  if (!taskScope.value) return
  if (pending) return pending
  clearedDuringRefresh.clear()
  const scope = taskScope.value
  const controller = request = new AbortController()
  directoryLoading.value = true
  directoryError.value = ''
  const isCurrent = () => !controller.signal.aborted && taskScope.value?.key === scope.key
  pending = (async () => {
    const [sessions, saved, removed] = await Promise.allSettled([
      listSessions(scope.agentId, true, { signal: controller.signal, isCurrent }),
      listSavedAchievements(scope.agentId, false, controller.signal),
      listSavedAchievements(scope.agentId, true, controller.signal),
    ])
    if (!isCurrent()) return
    const warnings: string[] = []
    if (sessions.status === 'rejected') warnings.push('原对话列表暂时不可用，保留已有任务和已保存成果')
    if (saved.status === 'rejected' || removed.status === 'rejected') warnings.push('已保存成果列表暂时不可用，请重试')
    const next: DirectorySources = {
      sessions: (sessions.status === 'fulfilled' ? sessions.value : sources.value.sessions)
        .filter(item => !clearedDuringRefresh.has(item.sessionId)),
      saved: saved.status === 'fulfilled' ? saved.value : sources.value.saved,
      removed: removed.status === 'fulfilled' ? removed.value : sources.value.removed,
      sessionsAvailable: sessions.status === 'fulfilled',
      bundles: new Map(sources.value.bundles),
      fullTitles: new Map(),
    }
    sources.value = next
    directoryError.value = warnings.join('；')
    const roots = next.sessions.filter(item => !item.sessionId.startsWith('sub-'))
    for (let index = 0; index < roots.length && isCurrent(); index += 4) {
      const bundles = await Promise.all(roots.slice(index, index + 4).map(async item =>
        [item.sessionId, await readWorkbenchBundle(item.sessionId, isCurrent)] as const))
      if (!isCurrent()) return
      for (const [id, bundle] of bundles) next.bundles.set(id, bundle)
    }
    const truncated = buildTaskDirectory(next, tasks.value).filter(item => item.sourceAvailable && isTruncatedTitle(item.fullTitle))
    for (let index = 0; index < truncated.length && isCurrent(); index += 4) {
      await Promise.all(truncated.slice(index, index + 4).map(async item => {
        const transcript = await fetchSessionTranscript(scope.agentId, item.sessionId, undefined,
          { signal: controller.signal, isCurrent }).catch(() => null)
        if (!isCurrent()) return
        const userTexts = (transcript?.messages ?? []).filter(message => message.role === 'user')
          .map(message => message.content.map(part => part.text ?? '').join('\n'))
        next.fullTitles.set(item.sessionId, resolveFullAchievementTitle(item.title || '', ...userTexts))
      }))
    }
    if (isCurrent()) sources.value = { ...next, sessions: next.sessions.filter(item => !clearedDuringRefresh.has(item.sessionId)) }
  })().finally(() => {
    if (request === controller) { directoryLoading.value = false; pending = null }
  })
  return pending
}

watch(taskScope, () => {
  request?.abort()
  request = null
  pending = null
  sources.value = emptySources()
  directoryLoading.value = false
  directoryError.value = ''
}, { flush: 'sync' })
