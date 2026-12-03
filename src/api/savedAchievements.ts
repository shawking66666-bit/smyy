import JSZip from 'jszip'
import { extOf } from '@/api/attachment'
import { http, rawFetchWithAuth, ApiError } from '@/api/http'
import { fetchArtifactBytes } from '@/api/artifact'
import { fetchSessionRunStatus, sessionHasWork, listSessions } from '@/api/session'
import { flattenFiles, pickMainFiles, type ArtifactFile } from '@/utils/analysis/artifact/render'
import { taskScope } from '@/stores/taskScope'
import { resolveQuestionAnalyses } from '@/utils/analysis/artifact/questionAnalysis'
import { ALLOWED_EXTENSIONS, type ArtifactNode } from '@/types/sandbox'

export type SavedCategory = 'analysis' | 'code' | 'animation' | 'paper'
export interface SavedAchievement {
  id: string
  agentId: string
  sessionId: string
  category: SavedCategory
  title: string
  sourcePath: string
  sourceUpdatedAt: string
  fileName: string
  mainEntry: string
  size: number
  savedAt: string
  deletedAt: string | null
}
const base = '/api/smyy/achievements/saved'
export const savedCategoryLabels: Record<SavedCategory, string> = { analysis: '分析', code: '代码', animation: '动画', paper: '论文' }

export function listSavedAchievements(agentId: string, trash = false, signal?: AbortSignal): Promise<SavedAchievement[]> {
  return http.get<SavedAchievement[]>(base, { agentId, trash: String(trash) }, { signal })
}
export function renameSavedAchievements(agentId: string, sessionId: string, title: string): Promise<void> {
  return http.patch<void>(base + '/title', { agentId, sessionId, title })
}
export function trashSavedAchievements(agentId: string, sessionId: string, deleted: boolean): Promise<void> {
  return http.patch<void>(base + '/trash', { agentId, sessionId, deleted })
}
export async function readSavedAchievement(item: SavedAchievement, bundle = false, signal?: AbortSignal): Promise<Blob> {
  const response = await rawFetchWithAuth(`${base}/${encodeURIComponent(item.id)}/${bundle ? 'download' : 'content'}`, { signal })
  if (!response.ok) throw new ApiError(response.status, '成果读取失败，请重试')
  return response.blob()
}

export function latestAchievementGroups(tree: ArtifactNode[], prepared = flattenFiles(tree)): Map<SavedCategory, ArtifactFile[]> {
  const groups = new Map<SavedCategory, ArtifactFile[]>()
  for (const file of pickMainFiles(prepared)) {
    const category = file.kind === 'anim' ? 'animation' : file.kind
    if (!['analysis', 'code', 'animation', 'paper'].includes(category)) continue
    const key = category as SavedCategory
    const files = groups.get(key) ?? []
    files.push(file)
    groups.set(key, files)
  }
  for (const files of groups.values()) files.sort((a, b) => b.updatedAt - a.updatedAt || a.path.localeCompare(b.path))
  return groups
}

function relativeReference(path: string, reference: string): string | null {
  if (/^(?:[a-z]+:|\/|\\|#)/i.test(reference)) return null
  const parts = path.split('/').slice(0, -1)
  for (const part of reference.replace(/\\/g, '/').split(/[?#]/)[0].split('/')) {
    if (part === '..') { if (!parts.length) return null; parts.pop() }
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export async function saveLatestAchievements(agentId: string, sessionId: string, title: string,
  tree: ArtifactNode[], previous: SavedAchievement[] = [], signal?: AbortSignal): Promise<SavedAchievement[]> {
  const identity = taskScope.value?.key
  const isCurrent = () => taskScope.value?.key === identity && !signal?.aborted
  const allFiles = new Map(flattenFiles(tree).map(file => [file.path, file]))
  const result: SavedAchievement[] = []
  const prepared = await resolveQuestionAnalyses(flattenFiles(tree), async path =>
    new TextDecoder().decode(await fetchArtifactBytes(agentId, sessionId, path, signal)))
  for (const [category, files] of latestAchievementGroups(tree, prepared)) {
    if (!isCurrent()) throw new DOMException('账号已变化', 'AbortError')
    const primary = files[0]
    // 每类保存一包，包内保留各问题的最新主文件，避免只剩最后一问。
    const newestAt = Math.max(...files.map(file => file.updatedAt))
    const old = previous.find(item => item.sessionId === sessionId && item.category === category)
    if (old && old.sourcePath === primary.path && Date.parse(old.sourceUpdatedAt) >= newestAt) {
      result.push(old)
      continue
    }
    const zip = new JSZip()
    const queue = [...files.map(file => file.path)]
    const included = new Set<string>()
    let total = 0
    while (queue.length) {
      const path = queue.shift()!
      if (included.has(path)) continue
      included.add(path)
      const bytes = await fetchArtifactBytes(agentId, sessionId, path, signal)
      if (!isCurrent()) throw new DOMException('账号已变化', 'AbortError')
      total += bytes.length
      if (included.size > 200 || total > 100 * 1024 * 1024) throw new Error('成果包超过 200 个文件或 100 MB，请减少配套资源')
      zip.file(path, bytes)
      if (/\.(?:html?|css|js|ts|py|r|m|md|markdown|tex|json)$/i.test(path) && bytes.length <= 5 * 1024 * 1024) {
        const text = new TextDecoder().decode(bytes)
        for (const match of text.matchAll(/["'(]([^"'()\r\n<>]+\.[a-zA-Z0-9]{1,8})(?:[?#][^"'()\r\n<>]*)?["')]/g)) {
          const ref = relativeReference(path, match[1])
          if (ref && allFiles.has(ref)) queue.push(ref)
        }
        if (/\.py$/i.test(path)) {
          for (const match of text.matchAll(/^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/gm)) {
            const module = (match[1] || match[2]).replace(/\./g, '/')
            for (const tail of [module + '.py', module + '/__init__.py']) {
              const ref = relativeReference(path, tail)
              if (ref && allFiles.has(ref)) queue.push(ref)
            }
          }
        }
      }
    }
    const archive = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
    const metadata = { agentId, sessionId, category, title, sourcePath: primary.path,
      sourceUpdatedAt: new Date(newestAt || Date.now()).toISOString(), fileName: primary.name, mainEntry: primary.path }
    const formData = new FormData()
    formData.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }))
    formData.append('file', archive, `${category}.zip`)
    const response = await rawFetchWithAuth(base, { method: 'POST', formData, signal, isCurrent, timeoutMs: 120_000 })
    if (!response.ok) throw new ApiError(response.status, '成果保存失败，已保存版本仍保留，请重试')
    result.push(await response.json() as SavedAchievement)
  }
  return result
}

const saving = new Set<string>()
const savedSnapshots = new Map<string, string>()
/** 自动保存只在网页在线且后台已空闲时触发，失败留给成果页显式重试。 */
export function autoSaveAchievements(agentId: string, sessionId: string, tree: ArtifactNode[], title?: string): void {
  if (!taskScope.value || !sessionId.startsWith('main-') || !latestAchievementGroups(tree).size) return
  const identity = taskScope.value.key
  const key = identity + ':' + sessionId
  const signature = JSON.stringify(flattenFiles(tree).map(file => [file.path, file.size, file.updatedAt]))
  if (saving.has(key) || savedSnapshots.get(key) === signature) return
  saving.add(key)
  void (async () => {
    const status = await fetchSessionRunStatus(agentId, sessionId)
    if (sessionHasWork(status) !== false || taskScope.value?.key !== identity) return
    const previous = await listSavedAchievements(agentId)
    if (taskScope.value?.key !== identity) return
    const sessions = await listSessions(agentId, true)
    if (taskScope.value?.key !== identity) return
    await saveLatestAchievements(agentId, sessionId, previous.find(item => item.sessionId === sessionId)?.title || title ||
      sessions.find(item => item.sessionId === sessionId)?.title || '未命名赛题', tree, previous)
    if (taskScope.value?.key === identity) savedSnapshots.set(key, signature)
  })().catch(() => { /* 成果页按服务器实际记录展示未保存，手动保存可重试 */ }).finally(() => saving.delete(key))
}

const DEFAULT_CARRY_OVER_MAX_FILES = 20

const MIME_BY_EXT: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  json: 'application/json',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  py: 'text/x-python',
  js: 'text/javascript',
  ts: 'text/typescript',
  tsx: 'text/tsx',
  jsx: 'text/jsx',
  html: 'text/html',
  css: 'text/css',
  sql: 'application/sql',
  xml: 'application/xml',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  sh: 'application/x-sh',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
}

function mimeForExtension(ext: string): string {
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

function allowedExtension(name: string): string | null {
  const raw = extOf(name)
  if (!raw) return null
  const normalized = raw === 'htm' ? 'html' : raw
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(normalized) ? normalized : null
}

function uniqueFileName(rawPath: string, category: SavedCategory, ext: string, used: Set<string>): string {
  const rawBase = rawPath.split('/').pop() || `file.${ext}`
  const base = ext === 'html' && /\.htm$/i.test(rawBase) ? rawBase.replace(/\.htm$/i, '.html') : rawBase
  if (!used.has(base.toLowerCase())) {
    used.add(base.toLowerCase())
    return base
  }
  const prefixed = `${category}_${base}`
  if (!used.has(prefixed.toLowerCase())) {
    used.add(prefixed.toLowerCase())
    return prefixed
  }
  const dot = prefixed.lastIndexOf('.')
  const stem = dot > 0 ? prefixed.slice(0, dot) : prefixed
  const suffix = dot > 0 ? prefixed.slice(dot) : ''
  let index = 2
  while (used.has(`${stem}_${index}${suffix}`.toLowerCase())) index += 1
  const candidate = `${stem}_${index}${suffix}`
  used.add(candidate.toLowerCase())
  return candidate
}

/**
 * 从已保存成果的 zip 包中解压出后端附件白名单支持的文件列表，
 * 优先提取每类的 mainEntry 主文件，跳过 .zip / 视频等非白名单格式和超大文件。
 */
export async function extractCarryOverFiles(
  items: SavedAchievement[],
  readArchive: (item: SavedAchievement) => Promise<Blob>,
  options?: { maxBytes?: number; maxFiles?: number },
): Promise<File[]> {
  const maxFiles = Math.max(1, options?.maxFiles ?? DEFAULT_CARRY_OVER_MAX_FILES)
  const maxBytes = options?.maxBytes
  const out: File[] = []
  const usedNames = new Set<string>()

  for (const item of items) {
    if (out.length >= maxFiles) break
    const blob = await readArchive(item)
    const buffer = await blob.arrayBuffer()
    try {
      const zip = await JSZip.loadAsync(buffer)
      const entries = Object.values(zip.files)
        .filter(entry => !entry.dir)
        .sort((a, b) => {
          const aMain = item.mainEntry && a.name === item.mainEntry ? 0 : 1
          const bMain = item.mainEntry && b.name === item.mainEntry ? 0 : 1
          return aMain - bMain || a.name.localeCompare(b.name)
        })
      for (const entry of entries) {
        if (out.length >= maxFiles) break
        const ext = allowedExtension(entry.name)
        if (!ext) continue
        const bytes = await entry.async('uint8array')
        if (maxBytes !== undefined && bytes.byteLength > maxBytes) continue
        const copy = new Uint8Array(bytes.byteLength)
        copy.set(bytes)
        const name = uniqueFileName(entry.name, item.category, ext, usedNames)
        out.push(new File([copy], name, { type: mimeForExtension(ext) }))
      }
    } catch {
      const ext = allowedExtension(item.fileName || '')
      if (!ext) continue
      if (maxBytes !== undefined && buffer.byteLength > maxBytes) continue
      const name = uniqueFileName(item.fileName, item.category, ext, usedNames)
      out.push(new File([buffer], name, { type: mimeForExtension(ext) }))
    }
  }
  return out
}
