/**
 * 本地导出 Word —— 脚手架里没有 `POST …/export`（那是私有扩展，云端/活跃侧均无此路由），
 * 所以导出全程在浏览器里完成，只复用脚手架既有的只读接口：
 *   `GET /api/agents/{agentId}/sessions/{sessionId}/artifacts/content?path=…`
 *
 * 产物由 `docxWriter.ts` 生成标准 OOXML，Word / WPS 正常打开、可编辑。
 * 与 kuaike 的做法同为纯前端导出，区别是这里出真 `.docx` 而不是 HTML 内核的 `.doc`。
 *
 * 图片经既有鉴权下载接口内嵌，显式数学块转换为 Word 原生公式。
 */

import { fetchArtifactContent, fetchArtifactBytes } from '@/api/artifact'
import type { ExportedDoc } from '@/api/exportDoc'
import { markdownToDocx } from '@/utils/analysis/docxWriter'
import { documentRoleOf } from './artifact/document'

export { latexToUnicode } from '@/utils/analysis/docxWriter'

export function docNameOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1) || 'report.md'
  return base.replace(/\.[^.]+$/, '') + '.docx'
}

export function canExportWord(path: string): boolean {
  return /\.(md|markdown|txt|rst)$/i.test(path) && !/(?:^|\/)(input|uploads|truth|logs)\//i.test(path.replace(/\\/g, '/'))
}

/** Relative images belong to the producing session, including merged child-session paths. */
export function imageArtifactPath(documentPath: string, source: string): string {
  const doc = documentPath.replace(/\\/g, '/')
  const child = /^(sub-[^/]+)\//.exec(doc)?.[1]
  let reference: string
  try { reference = decodeURIComponent(source).replace(/\\/g, '/') } catch { throw new Error(`图片路径编码错误：${source}`) }
  if (/^(?:[a-z]+:|\/)/i.test(reference)) throw new Error(`图片需引用当前会话文件：${source}`)
  const rootReference = reference.startsWith('artifacts/')
  const joined = rootReference ? (child ? child + '/' : '') + reference : doc.slice(0, doc.lastIndexOf('/') + 1) + reference
  const parts: string[] = []
  for (const part of joined.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  const resolved = parts.join('/')
  if (child && !resolved.startsWith(child + '/')) throw new Error(`图片越出来源子会话：${source}`)
  return resolved
}

/** 拉原稿 Markdown → 浏览器渲染成 docx */
export async function exportDocLocal(agentId: string, sessionId: string, path: string, kind?: 'analysis' | 'paper'): Promise<ExportedDoc> {
  if (/\.docx?$/i.test(path)) {
    const bytes = await fetchArtifactBytes(agentId, sessionId, path)
    const blob = new Blob([bytes], { type: /\.docx$/i.test(path) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/msword' })
    return { fileName: path.split('/').at(-1)!, blob, size: blob.size, storedPath: path, local: false }
  }
  const file = await fetchArtifactContent(agentId, sessionId, path)
  if (!file || !file.content) throw new Error(file?.reason || '读不到原稿内容，无法生成 Word')
  const fileName = docNameOf(path)
  const documentRole = documentRoleOf({ path, name: path.split('/').at(-1)!, size: 0, updatedAt: 0 })
  const role = kind ?? (documentRole === 'paper' || documentRole === 'paper-outline' ? 'paper' : 'analysis')
  const blob = await markdownToDocx(file.content, {
    kind: role,
    resolveImage: source => fetchArtifactBytes(agentId, sessionId, imageArtifactPath(path, source)),
  })
  return { fileName, blob, size: blob.size, storedPath: '', local: true }
}
