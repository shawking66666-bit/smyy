/** 工作台本地身份。仅用于缓存分区，后端仍负责权限校验。 */
import { shallowRef } from 'vue'
import { AGENT_ID } from '@/config'
import { AUTH_MODE, DUAL_TOKEN, getAccessToken, AGENT_USER_ID_KEY, USER_ID_KEY } from '@/api/http'

export interface TaskScope {
  key: string
  platformId: string
  agentId: string
  userId: string
}

const platformId = String(import.meta.env.VITE_WORKBENCH_PLATFORM_ID ||
  import.meta.env.VITE_BACKEND_TARGET_AGENT || import.meta.env.VITE_BACKEND_TARGET || 'same-origin')
  .replace(/\/+$/, '')

function tokenUserId(token: string): string {
  try {
    const encoded = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(encoded)) as { userId?: unknown; sub?: unknown }
    return typeof payload.sub === 'string' ? payload.sub : typeof payload.userId === 'string' ? payload.userId : ''
  } catch {
    return ''
  }
}

export function readTaskScope(): TaskScope | null {
  try {
    let userId = ''
    if (AUTH_MODE === 'mock') {
      const user = JSON.parse(localStorage.getItem('tjdc:user') || 'null') as { username?: string } | null
      if (user?.username) userId = `mock:${user.username.toLowerCase()}`
    } else {
      const token = getAccessToken('agent')
      if (!token || !getAccessToken()) return null
      userId = tokenUserId(token) || (DUAL_TOKEN ? localStorage.getItem(AGENT_USER_ID_KEY) :
        localStorage.getItem(USER_ID_KEY)) || ''
    }
    if (!userId) return null
    return { platformId, agentId: AGENT_ID, userId,
      key: [platformId, AGENT_ID, userId].map(encodeURIComponent).join(':') }
  } catch {
    return null
  }
}

export const taskScope = shallowRef<TaskScope | null>(readTaskScope())
let scopeController = new AbortController()
export function taskScopeSignal(): AbortSignal { return scopeController.signal }

export function refreshTaskScope(): void {
  const next = readTaskScope()
  if (taskScope.value?.key !== next?.key) {
    scopeController.abort()
    scopeController = new AbortController()
    taskScope.value = next
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('tjdc:auth-identity-changed', refreshTaskScope)
  // token 和用户键属于同源共享存储；其他标签页退出/换账号时也撤下旧任务。
  window.addEventListener('storage', refreshTaskScope)
}
