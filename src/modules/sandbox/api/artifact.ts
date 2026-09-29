/**
 * 产物接口
 *
 * 对接后端 SessionArtifactController（既有，零改动）：
 *   GET  /api/agents/{agentId}/sessions/{sessionId}/artifacts          产物树
 *   GET  /api/agents/{agentId}/sessions/{sessionId}/artifacts/content  文件内容（≤5MB）
 *   PUT  /api/agents/{agentId}/sessions/{sessionId}/artifacts/content  覆盖写（≤2MB，只能改已存在文件）
 *
 * ⚠️ 两条硬约束：
 *   1. **产物路径一律用接口返回的 `path` 原样回传**
 *      后端 `agent-platform.artifacts-dir` 可配（默认 artifacts），
 *      前端硬编码 `artifacts/` 前缀会在后端改配置后失配。
 *   2. **覆盖写不能新建、不能删除**，只能改已存在的文件。新建文件由智能体自己写。
 */

import { http } from '@/modules/sandbox/api/http'
import type { ArtifactContent, ArtifactNode } from '@/modules/sandbox/types/sandbox'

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
  // 后端可能返回 204 或 JSON，统一按 void 处理
  return http.put<void>(`${base(agentId, sessionId)}/content`, { path, content })
}
