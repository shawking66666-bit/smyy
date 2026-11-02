import { http } from '@/api/http'

const base = '/api/smyy/achievements'

export function fetchDeletedAchievements(agentId: string, signal?: AbortSignal): Promise<string[]> {
  return http.get<string[]>(`${base}/deleted`, { agentId }, { signal })
}

export function deleteAchievement(agentId: string, sessionId: string, signal?: AbortSignal): Promise<void> {
  return http.delete(base, { params: { agentId, sessionId }, signal })
}
