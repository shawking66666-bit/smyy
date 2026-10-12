/**
 * 产物接口
 *
 * 对接后端 SessionArtifactController：
 *   GET  /api/agents/{agentId}/sessions/{sessionId}/artifacts          产物树
 *   GET  /api/agents/{agentId}/sessions/{sessionId}/artifacts/content  文件内容（≤5MB）
 *   PUT  /api/agents/{agentId}/sessions/{sessionId}/artifacts/content?path=…
 *        覆盖写（≤2MB，只能改已存在文件），body 仅传 { content }
 *
 * ⚠️ 两条硬约束：
 *   1. **产物路径一律用接口返回的 `path` 原样回传**
 *      后端 `agent-platform.artifacts-dir` 可配（默认 artifacts），
 *      前端硬编码 `artifacts/` 前缀会在后端改配置后失配。
 *   2. **覆盖写不能新建、不能删除**，只能改已存在的文件。新建文件由智能体自己写。
 */

import { ApiError, http } from '@/api/http'
import type { ArtifactContent, ArtifactNode } from '@/types/sandbox'

const base = (agentId: string, sessionId: string) =>
  `/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/artifacts`

/** 拉产物树 */
export function fetchArtifactTree(agentId: string, sessionId: string, signal?: AbortSignal): Promise<ArtifactNode[]> {
  return http.get<ArtifactNode[]>(base(agentId, sessionId), undefined, { signal })
}

/** 读文件内容 */
export function fetchArtifactContent(
  agentId: string,
  sessionId: string,
  path: string,
  signal?: AbortSignal,
): Promise<ArtifactContent> {
  return http.get<ArtifactContent>(`${base(agentId, sessionId)}/content`, { path }, { signal })
}

/** 覆盖写文件内容（只能改已存在文件，≤2MB） */
export function saveArtifactContent(
  agentId: string,
  sessionId: string,
  path: string,
  content: string,
): Promise<void> {
  // 新 Java 后端把 path 放在 query，响应通常为 204；旧契约则把 path 和 content 一起放在 body。
  const query = new URLSearchParams({ path }).toString()
  return http
    .put<void>(`${base(agentId, sessionId)}/content?${query}`, { content })
    .catch((error: unknown) => {
      // 仅对旧契约的请求体校验失败回退，不能掩盖鉴权、越权或文件不存在等真实错误。
      if (!(error instanceof ApiError) || error.status !== 400) throw error
      return http.put<void>(`${base(agentId, sessionId)}/content`, { path, content })
    })
}
