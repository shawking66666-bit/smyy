import { ApiError, http, rawFetchWithAuth } from '@/api/http'
import type { SupportSelection } from '@/utils/sandbox/supportMaterials'

/**
 * 沙箱产物工作区接口（2026-10-27）
 *
 * 背景：沙箱跑在浏览器 WebAssembly 里，一次运行结束产物只剩内存。
 * 案例是多步的（第 2 步读第 1 步写出的中间文件），没有持久层「跨步骤」就是断的。
 * 先前靠「直写用户本机文件夹」解决，但 File System Access API 只覆盖 Chromium + https，
 * 手机、Firefox、企业微信内嵌浏览器全部失效。改成存服务端后，任何浏览器都能跨步骤。
 *
 * 服务端目录：`<sandbox-root>/<userId>/<protoId>/output/`，userId 由后端从 JWT 取，
 * 前端传什么都不影响隔离。
 */

/** 工作区里的一个产物文件。`path` 一律以 `output/` 开头，可直接当沙箱工作区路径用。 */
export interface SandboxWorkspaceFile {
  path: string
  size: number
  updatedAt: string
}

export interface SandboxWorkspaceList {
  protoId: string
  files: SandboxWorkspaceFile[]
  count: number
  totalBytes: number
}

export interface SandboxCaseAttachment {
  name: string
  path: string
  size: number
  url: string
}

/** 装回沙箱时的单文件上限，与后端 `MAX_FILE_BYTES` 保持一致。 */
export const WORKSPACE_MAX_FILE_BYTES = 20 * 1024 * 1024

function base(protoId: string): string {
  return `/api/smyy/sandbox/${encodeURIComponent(protoId)}/workspace`
}

export const sandboxWorkspaceApi = {
  syncAttachments(protoId: string, signal?: AbortSignal): Promise<{ files: SandboxCaseAttachment[] }> {
    return http.post(base(protoId) + '/attachments', undefined, { signal, timeoutMs: 60_000 })
  },
  saveSupport(protoId: string, files: SupportSelection[]): Promise<{ saved: number }> {
    return http.post(`/api/smyy/admin/cases/${encodeURIComponent(protoId)}/support-materials`,
      { files }, { timeoutMs: 60000 })
  },
  /** 列出当前用户在该案例下已有的产物。 */
  list(protoId: string, signal?: AbortSignal): Promise<SandboxWorkspaceList> {
    return http.get<SandboxWorkspaceList>(base(protoId), undefined, { signal, timeoutMs: 15000 })
  },

  /**
   * 上传（覆盖）一个产物文件。
   *
   * path 用产物在工作区里的相对路径（`output/xxx` 或 `xxx` 都行，后端会统一），
   * 这样 output 下的子目录结构不会丢。
   */
  async upload(protoId: string, path: string, bytes: Uint8Array, mime?: string): Promise<SandboxWorkspaceFile> {
    const name = path.slice(path.lastIndexOf('/') + 1) || 'artifact.bin'
    const form = new FormData()
    form.append('path', path)
    form.append('file', new Blob([bytes as unknown as BlobPart], { type: mime || 'application/octet-stream' }), name)
    const res = await http.upload<{ file: SandboxWorkspaceFile }>(base(protoId), form, { timeoutMs: 60000 })
    return res.file
  },

  /** 读取一个产物文件的二进制内容。 */
  async download(protoId: string, path: string, signal?: AbortSignal): Promise<Uint8Array> {
    const response = await rawFetchWithAuth(base(protoId) + '/file', { method: 'GET', params: { path }, signal })
    if (!response.ok) {
      throw new ApiError(response.status, `读取产物失败 ${path}（HTTP ${response.status}）`)
    }
    const reader = response.body?.getReader()
    if (!reader) throw new Error(`读取产物失败 ${path}`)
    const parts: Uint8Array[] = []
    let size = 0
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > WORKSPACE_MAX_FILE_BYTES) {
          await reader.cancel()
          throw new Error(`产物 ${path} 超过 20 MB，未装回沙箱`)
        }
        parts.push(value)
      }
    } finally {
      reader.releaseLock?.()
    }
    const merged = new Uint8Array(size)
    let offset = 0
    for (const part of parts) {
      merged.set(part, offset)
      offset += part.byteLength
    }
    return merged
  },

  /** 删除当前账号、当前案例中明确勾选的产物。 */
  async deleteSelected(protoId: string, paths: string[]): Promise<string[]> {
    const res = await http.post<{ paths: string[] }>(base(protoId) + '/delete', { paths }, { timeoutMs: 60_000 })
    return res.paths
  },

  /** 清空当前用户在该案例下的全部产物，返回删除的文件数。 */
  async clear(protoId: string): Promise<number> {
    const res = await http.delete<{ removed: number }>(base(protoId), { timeoutMs: 60_000 })
    return res?.removed ?? 0
  },
}
