/**
 * 产物接口
 *
 * 对接后端 SessionArtifactController：
 *   GET  /api/agents/{agentId}/sessions/{sessionId}/artifacts          产物树
 *   GET  /api/agents/{agentId}/sessions/{sessionId}/artifacts/content  文件内容（≤5MB）
 *   GET  /api/agents/{agentId}/sessions/{sessionId}/artifacts/download?path=…
 *        真字节（单文件直出、目录打 zip）—— 图片预览与「下载」都走这条
 *   PUT  /api/agents/{agentId}/sessions/{sessionId}/artifacts/content?path=…
 *        覆盖写（≤2MB，只能改已存在文件），body 仅传 { content }，成功返回 204
 *
 * ⚠️ 两条硬约束：
 *   1. **产物路径一律用接口返回的 `path` 原样回传**
 *      后端 `agent-platform.artifacts-dir` 可配（默认 artifacts），
 *      前端硬编码 `artifacts/` 前缀会在后端改配置后失配。
 *   2. **覆盖写不能新建、不能删除**，只能改已存在的文件。新建文件由智能体自己写。
 */

import { http, rawFetchWithAuth, ApiError, isHomeRoute } from '@/api/http'
import type { ArtifactContent, ArtifactNode } from '@/types/sandbox'

const base = (agentId: string, sessionId: string) =>
  `/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/artifacts`

let treeObserver: ((agentId: string, sessionId: string, tree: ArtifactNode[]) => void) | undefined
export function observeArtifactTrees(observer: NonNullable<typeof treeObserver>): void { treeObserver = observer }

/** 拉产物树 */
export async function fetchArtifactTree(agentId: string, sessionId: string, signal?: AbortSignal): Promise<ArtifactNode[]> {
  if (isHomeRoute() || !sessionId) return []
  const tree = await http.get<unknown>(base(agentId, sessionId), undefined, { signal })
  if (!Array.isArray(tree)) throw new Error('产物接口响应格式不正确，未收到文件树数组，请检查后端服务')
  treeObserver?.(agentId, sessionId, tree as ArtifactNode[])
  return tree as ArtifactNode[]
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
  // Java 后端把 path 放在 query，成功返回 204；页面只关心保存是否成功。
  const query = new URLSearchParams({ path }).toString()
  return http.put<void>(`${base(agentId, sessionId)}/content?${query}`, { content })
}

/**
 * 取产物文件的**原始字节**并转成 objectURL——图片等二进制预览 / 下载用。
 *
 * 为什么不用 `/content`：那个接口对二进制只回 `content=null` + reason，图拿不到。
 * 走 `/download?path=`：后端 `SessionArtifactController#download` 单文件时直出字节流
 * （目录才打包 zip），响应虽然是 attachment，但 blob 取到的是同一份真字节。
 *
 * ⚠️ 2026-10-23 修正：这里原先打的是 `/raw`，后端从来没有这个路由（只有
 * `GET /content` 与 `GET /download`）⇒ 图片预览与下载一律 404。
 *
 * ⚠️ 返回的 objectURL 由调用方负责在不用时 `URL.revokeObjectURL`（这里不回收，
 * 因为调用方可能还要把 URL 挂在 DOM 上）。
 */
export async function fetchArtifactObjectUrl(
  agentId: string,
  sessionId: string,
  path: string,
  signal?: AbortSignal,
): Promise<string> {
  const res = await rawFetchWithAuth(`${base(agentId, sessionId)}/download`, {
    method: 'GET',
    params: { path },
    signal,
    timeoutMs: 120_000,
  })
  if (!res.ok) {
    throw new ApiError(res.status, `读取产物字节失败（HTTP ${res.status}）`)
  }
  const blob = await res.blob()
  return URL.createObjectURL(/\.pdf$/i.test(path) ? new Blob([blob], { type: 'application/pdf' }) : blob)
}

/** Read bytes for the browser Python workspace using the existing authenticated artifact route. */
export async function fetchArtifactBytes(agentId: string, sessionId: string, path: string, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await rawFetchWithAuth(`${base(agentId, sessionId)}/download`, {
    method: 'GET',
    params: { path },
    signal,
    timeoutMs: 120_000,
  })
  if (!response.ok) throw new ApiError(response.status, `读取运行数据失败 ${path}（HTTP ${response.status}）`)
  const reader = response.body?.getReader()
  if (!reader) throw new Error(`读取运行数据失败 ${path}`)
  const parts: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 20 * 1024 * 1024) { await reader.cancel(); throw new Error(`文件 ${path} 超过 20 MB`) }
      parts.push(value)
    }
  } finally { reader.releaseLock() }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength }
  return bytes
}
