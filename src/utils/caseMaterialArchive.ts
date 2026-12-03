import JSZip from 'jszip'

import type { OutsourcedCase } from '@/api/outsourcedCases'
import { caseInputFiles } from '@/data/caseInputs'
import { groupCaseCodeFiles } from '@/utils/caseCodeGroups'

export interface CaseMaterialArchiveOptions {
  title?: string
  onProgress?: (done: number, total: number) => void
}

export interface CaseMaterialArchiveResult {
  blob: Blob
  fileCount: number
  fileName: string
}

interface ArchiveTask {
  zipPath: string
  name: string
  text?: string
  url?: string
  store: boolean
}

const COMPRESSED_EXTS = new Set([
  'mp4', 'mov', 'webm', 'mkv', 'avi',
  'pdf', 'zip', 'rar', '7z', 'gz',
  'png', 'jpg', 'jpeg', 'webp', 'gif',
  'docx', 'xlsx', 'pptx',
])

function basenameOf(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.trim().replace(/^.*[\\/]/, '')
}

function sanitizeFileName(raw: string | null | undefined, fallback: string): string {
  const base = basenameOf(raw)
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .trim()
  if (!base || /^\.+$/.test(base)) return fallback
  return base
}

function sanitizeLabel(raw: string | null | undefined, fallback: string): string {
  const cleaned = (typeof raw === 'string' ? raw.trim() : '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .trim()
  if (!cleaned || /^\.+$/.test(cleaned)) return fallback
  return cleaned
}

function caseFileUrl(path: string): string {
  const cleaned = path.trim().replace(/^\/+/, '')
  return '/case-files/' + cleaned.split('/').filter(Boolean).map(encodeURIComponent).join('/')
}

function fileExtOf(name: string): string {
  const idx = name.lastIndexOf('.')
  return idx < 0 ? '' : name.slice(idx + 1).toLowerCase()
}

function isAlreadyCompressed(name: string): boolean {
  return COMPRESSED_EXTS.has(fileExtOf(name))
}

function parseJsonArray(raw: string | null | undefined): Array<Record<string, unknown>> {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      : []
  } catch {
    return []
  }
}

function resolveFileUrl(entry: Record<string, unknown>): string {
  const url = typeof entry.url === 'string' ? entry.url.trim() : ''
  if (url) return url
  const path = typeof entry.path === 'string' ? entry.path.trim() : ''
  return path ? caseFileUrl(path) : ''
}

function ensureHtmlExt(name: string): string {
  return /\.(html?|htm)$/i.test(name) ? name : `${name}.html`
}

/**
 * 收集单个案例的可打包下载文件任务列表（用于校验是否有可下载资料及实际打包）。
 */
function collectCaseMaterialTasks(managed: OutsourcedCase): ArchiveTask[] {
  const tasks: ArchiveTask[] = []
  const used = new Set<string>()

  const pushEntry = (
    folder: string,
    rawName: string,
    payload: { text?: string; url?: string; store?: boolean },
  ) => {
    const name = sanitizeFileName(rawName, 'file')
    let zipPath = `${folder}/${name}`
    let suffix = 2
    while (used.has(zipPath)) {
      zipPath = `${folder}/${suffix++}_${name}`
    }
    used.add(zipPath)
    tasks.push({
      zipPath,
      name,
      text: payload.text,
      url: payload.url,
      store: payload.store ?? isAlreadyCompressed(name),
    })
  }

  // 1. 01_视频/
  if (managed.videoFile?.path) {
    const videoName = managed.videoFile.name || basenameOf(managed.videoFile.path) || '讲解视频.mp4'
    pushEntry('01_视频', videoName, {
      url: caseFileUrl(managed.videoFile.path),
      store: true,
    })
  }

  // 2. 02_原题/
  for (const entry of parseJsonArray(managed.originalFilesJson)) {
    const name = basenameOf(entry.name)
    if (!name) continue
    const url = resolveFileUrl(entry)
    const hasText = typeof entry.text === 'string'
    if (entry.kind === 'binary' || (!hasText && url)) {
      if (url) pushEntry('02_原题', name, { url })
    } else if (hasText) {
      pushEntry('02_原题', name, { text: entry.text as string })
    }
  }

  // 3. 03_实训指导书/
  const guideEntries = parseJsonArray(managed.guideFilesJson)
  if (guideEntries.length) {
    for (const entry of guideEntries) {
      const name = basenameOf(entry.name) || '实训指导书.html'
      const url = resolveFileUrl(entry)
      const hasText = typeof entry.text === 'string'
      if (hasText) {
        pushEntry('03_实训指导书', name, { text: entry.text as string })
      } else if (url) {
        pushEntry('03_实训指导书', name, { url })
      }
    }
  } else if (managed.guideHtml && managed.guideHtml.trim()) {
    pushEntry('03_实训指导书', basenameOf(managed.guideFileName) || '实训指导书.html', {
      text: managed.guideHtml,
    })
  }

  // 4. 04_可视化/
  const animSegments = parseJsonArray(managed.animationSegmentsJson).filter(
    (seg) => typeof seg.html === 'string' && seg.html.trim().length > 0,
  )
  if (animSegments.length) {
    animSegments.forEach((seg, index) => {
      const rawFileName = basenameOf(seg.fileName)
      const rawLabel = typeof seg.label === 'string' ? seg.label : ''
      const name = rawFileName
        ? sanitizeFileName(rawFileName, `可视化_${index + 1}.html`)
        : ensureHtmlExt(
            `${String(index + 1).padStart(2, '0')}_${sanitizeLabel(rawLabel || '可视化演示', '可视化演示')}`,
          )
      pushEntry('04_可视化', name, { text: seg.html as string })
    })
  } else if (managed.animationHtml && managed.animationHtml.trim()) {
    const name = ensureHtmlExt(
      sanitizeFileName(basenameOf(managed.animationFileName) || '可视化演示.html', '可视化演示.html'),
    )
    pushEntry('04_可视化', name, { text: managed.animationHtml })
  }

  // 5. 05_代码/
  let codeEntries = parseJsonArray(managed.codeFilesJson)
  if (!codeEntries.length && managed.codeText && managed.codeText.trim()) {
    codeEntries = [
      {
        name: basenameOf(managed.codeFileName) || 'main.py',
        text: managed.codeText,
      },
    ]
  }
  if (codeEntries.length) {
    const groups = groupCaseCodeFiles(
      codeEntries.map((entry) => ({
        ...entry,
        step: typeof entry.step === 'string' ? entry.step : undefined,
        groupLabel: typeof entry.groupLabel === 'string' ? entry.groupLabel : undefined,
        order: typeof entry.order === 'number' ? entry.order : undefined,
        path: typeof entry.path === 'string' ? entry.path : undefined,
      })),
    )
    for (const group of groups) {
      const subfolder = sanitizeLabel(group.label, group.step || '代码')
      const folder = `05_代码/${subfolder}`
      for (const file of group.files) {
        const record = file as Record<string, unknown>
        const name = basenameOf(record.name) || 'code.py'
        const url = resolveFileUrl(record)
        const hasText = typeof record.text === 'string'
        if (hasText) {
          pushEntry(folder, name, { text: record.text as string })
        } else if (url) {
          pushEntry(folder, name, { url })
        }
      }
    }
  }

  // 5b. 05_代码/data/ (input data & attachments)
  const dataNames = new Set<string>()
  for (const input of caseInputFiles(managed)) {
    const name = sanitizeFileName(input.name, 'data')
    dataNames.add(name)
    pushEntry('05_代码/data', name, { url: input.url })
  }
  for (const entry of parseJsonArray(managed.attachmentFilesJson)) {
    const rawName = basenameOf(entry.name)
    if (!rawName) continue
    const name = sanitizeFileName(rawName, 'attachment.txt')
    if (dataNames.has(name)) continue
    const url = resolveFileUrl(entry)
    if (!url && typeof entry.text === 'string') {
      dataNames.add(name)
      pushEntry('05_代码/data', name, { text: entry.text })
    }
  }

  // 6. 06_论文/
  const resultEntries = parseJsonArray(managed.resultFilesJson)
  const paperEntries = resultEntries.filter(
    (entry) => (!entry.category || entry.category === 'paper') && !entry.supportGroup,
  )
  if (paperEntries.length) {
    for (const entry of paperEntries) {
      const name = basenameOf(entry.name)
      if (!name) continue
      const url = resolveFileUrl(entry)
      const hasNonEmptyText = typeof entry.text === 'string' && entry.text.length > 0
      if (entry.kind === 'binary' || (!hasNonEmptyText && url)) {
        if (url) pushEntry('06_论文', name, { url })
      } else if (typeof entry.text === 'string') {
        pushEntry('06_论文', name, { text: entry.text })
      }
    }
  } else if (managed.resultHtml && managed.resultHtml.trim()) {
    pushEntry('06_论文', basenameOf(managed.resultFileName) || '论文.html', {
      text: managed.resultHtml,
    })
  }

  // 7. 07_复现/
  if (managed.replayHtml && managed.replayHtml.trim()) {
    const name = ensureHtmlExt(
      sanitizeFileName(basenameOf(managed.replayFileName) || '案例复现.html', '案例复现.html'),
    )
    pushEntry('07_复现', name, { text: managed.replayHtml })
  }

  return tasks
}

/**
 * 判断案例是否存在至少一个可打包下载的资料文件。
 */
export function hasCaseMaterialFiles(managed: OutsourcedCase): boolean {
  return collectCaseMaterialTasks(managed).length > 0
}

/**
 * 将单个案例的所有资料按分类打包成 ZIP（全站已登录用户按单次积分买断后可调用）。
 */
export async function buildCaseMaterialArchive(
  managed: OutsourcedCase,
  options?: CaseMaterialArchiveOptions,
): Promise<CaseMaterialArchiveResult> {
  const tasks = collectCaseMaterialTasks(managed)

  if (!tasks.length) {
    throw new Error('当前案例暂无可打包下载的资料')
  }

  const zip = new JSZip()
  const total = tasks.length
  let done = 0
  options?.onProgress?.(0, total)

  for (const task of tasks) {
    if (task.url) {
      const response = await fetch(task.url, { credentials: 'same-origin' })
      if (!response.ok) {
        throw new Error(`下载 ${task.name} 失败（HTTP ${response.status}）`)
      }
      const bytes = await response.arrayBuffer()
      zip.file(task.zipPath, bytes, { compression: task.store ? 'STORE' : 'DEFLATE' })
    } else if (typeof task.text === 'string') {
      zip.file(task.zipPath, task.text, { compression: 'DEFLATE' })
    }
    done += 1
    options?.onProgress?.(done, total)
  }

  const blob = await zip.generateAsync({ type: 'blob' })
  const titlePart = sanitizeLabel(options?.title || managed.title || managed.protoId || 'case', 'case')
  return {
    blob,
    fileCount: tasks.length,
    fileName: `${titlePart}_案例资料.zip`,
  }
}
