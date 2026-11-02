import { fetchArtifactContent } from '@/api/artifact'
import type { AchievementFile } from '@/stores/achievementLibrary'

interface CompletionRecord {
  caseId: string
  status: string
  stage: string
  blocking: boolean
}

/** DELIVERED 状态与独立论文 QA 是交付依据，进度条到论文不代表交付。 */
export async function completedAchievementFiles(
  agentId: string, sessionId: string, files: AchievementFile[], signal?: AbortSignal,
): Promise<AchievementFile[]> {
  const states = files.filter(file => file.name === 'state.json' && !/\/questions\//.test(normalize(file.path)))
  const checkedCases = new Set<string>()
  for (const stateFile of states) {
    const caseId = normalize(stateFile.path).split('/').at(-2) || ''
    if (checkedCases.has(caseId)) continue
    checkedCases.add(caseId)
    const state = await readRecord(agentId, sessionId, stateFile.path, signal)
    if (!state || state.caseId !== caseId || state.blocking ||
      !(state.status === 'DELIVERED' ||
        (state.stage === 'DELIVERED' && ['COMPLETED', 'DONE'].includes(state.status)))) continue

    const caseFiles = files.filter(file => normalize(file.path).split('/').includes(caseId))
    const present = caseFiles.filter(file => file.size !== undefined && file.size > 0)
    const analysis = present.some(file => /\/(analysis|questions)\/.*\.(md|markdown)$/i.test(normalize(file.path)))
    const animation = present.some(file => /\/animation\/.*\.(html?|mp4|webm|gif)$/i.test(normalize(file.path)))
    const code = present.some(file => /\/code\/.+\.(py|ipynb|r|m|js|ts|java|cpp|c)$/i.test(normalize(file.path)))
    const paper = present.some(file => /\/paper\/(?:paper|论文)[^/]*\.(md|docx?|pdf|tex)$/i.test(normalize(file.path)))
    if (!analysis || !animation || !code || !paper) continue

    const qaFile = caseFiles.find(file => /\/qa\/qa_paper\.json$/.test(normalize(file.path)))
    if (!qaFile) continue
    const qa = await readRecord(agentId, sessionId, qaFile.path, signal)
    if (qa?.caseId === caseId && qa.status === 'PASS' && !qa.blocking) return caseFiles
  }
  return []
}

function normalize(path: string): string { return path.replace(/\\/g, '/') }

async function readRecord(agentId: string, sessionId: string, path: string, signal?: AbortSignal): Promise<CompletionRecord | null> {
  const result = await fetchArtifactContent(agentId, sessionId, path, signal)
  if (result.content === null || result.truncated || result.binary) return null
  let value: unknown
  try { value = JSON.parse(result.content) } catch { return null }
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const blocking = record.blocking
  return {
    caseId: typeof record.case_id === 'string' ? record.case_id : '',
    status: typeof record.status === 'string' ? record.status.toUpperCase() : '',
    stage: typeof record.stage === 'string' ? record.stage.toUpperCase() : '',
    blocking: Array.isArray(blocking) ? blocking.length > 0 : Boolean(blocking),
  }
}
