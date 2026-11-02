import { ref, shallowRef, watch } from 'vue'
import { listSessions, type SessionInfo } from '@/api/session'
import { fetchArtifactTree } from '@/api/artifact'
import type { ArtifactNode } from '@/types/sandbox'
import { taskScope } from '@/stores/taskScope'
import { readWorkbench } from '@/api/workbenchStore'
import { builtinProblem } from '@/data/problemStatement'
import { fetchDeletedAchievements, deleteAchievement } from '@/api/achievements'
import { completedAchievementFiles } from '@/utils/achievementCompletion'

export type AchievementKind = 'analysis' | 'animation' | 'code' | 'paper' | 'other'
export const achievementLabels: Record<AchievementKind, string> = {
  analysis: '分析', animation: '动画', code: '代码', paper: '论文', other: '其他文件',
}
export interface AchievementFile extends ArtifactNode { kind: AchievementKind }
export interface AchievementSession extends SessionInfo { files: AchievementFile[]; error: string }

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

export function createAchievementLibrary() {
  const sessions = shallowRef<AchievementSession[]>([])
  const loading = ref(false)
  const error = ref('')
  const deletingId = ref('')
  let controller: AbortController | null = null
  let deleteController: AbortController | null = null
  const deletedIds = new Set<string>()

  async function refresh() {
    controller?.abort()
    sessions.value = []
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
      const list = allSessions.filter(session => !deletedIds.has(session.sessionId))
      // 每批四条，避免历史会话多时一次发出所有文件请求。
      for (let i = 0; i < list.length && !request.signal.aborted; i += 4) {
        const batch = await Promise.all(list.slice(i, i + 4).map(async (session): Promise<AchievementSession | null> => {
          try {
            const [tree, snapshot] = await Promise.all([
              fetchArtifactTree(agentId, session.sessionId, request.signal),
              readWorkbench(session.sessionId, () => !request.signal.aborted),
            ])
            const problem = snapshot?.fromDetail && snapshot.protoId ? builtinProblem(snapshot.protoId) : null
            const title = problem?.title || extractAchievementTitle(snapshot?.title || '', session.title)
            const files = await completedAchievementFiles(agentId, session.sessionId, collectAchievementFiles(tree), request.signal)
            return files.length ? { ...session, title, files, error: '' } : null
          } catch (cause) {
            if (!request.signal.aborted) error.value = '部分任务的完成状态读取失败，请刷新重试'
            return null
          }
        }))
        if (request.signal.aborted) return
        sessions.value = [...sessions.value, ...batch.filter((item): item is AchievementSession => item !== null && !deletedIds.has(item.sessionId))]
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
      sessions.value = sessions.value.filter(session => session.sessionId !== sessionId)
      return true
    } catch (cause) {
      if (!request.signal.aborted) error.value = cause instanceof Error ? cause.message : '删除失败，请重试'
      return false
    } finally { if (!request.signal.aborted) deletingId.value = '' }
  }

  function reset() {
    controller?.abort(); deleteController?.abort(); deletedIds.clear()
    sessions.value = []; error.value = ''; loading.value = false; deletingId.value = ''
  }
  const stop = watch(taskScope, reset, { flush: 'sync' })
  return { sessions, loading, error, deletingId, refresh, remove, dispose() { reset(); stop() } }
}
