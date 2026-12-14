import JSZip from 'jszip'

import {
  CASE_DETAIL_SECTIONS,
  outsourcedCaseApi,
  type CaseDetailSection,
  type CaseSectionPayload,
  type OutsourcedCase,
} from '@/api/outsourcedCases'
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

/** 已并发取回的分段内容；键是 section 名，值为对应响应。 */
export type CaseMaterialSections = Partial<Record<CaseDetailSection, CaseSectionPayload>> & {
  /** 老数据没有 replayUrl 时才可能来自 meta；新数据由打包器自行按 URL 取。 */
  replayHtml?: string
}

const parsedJsonArrays = new Map<string, Array<Record<string, unknown>>>()
const PARSE_CACHE_LIMIT = 64

/** 管理端保存后清掉解析结果；正常情况源串变化就是新键，不必逐条比对。 */
export function invalidateCaseMaterialParseCache(): void {
  parsedJsonArrays.clear()
}

function parseJsonArray(raw: string | null | undefined): Array<Record<string, unknown>> {
  if (!raw) return []
  const cached = parsedJsonArrays.get(raw)
  if (cached) return cached
  let items: Array<Record<string, unknown>>
  try {
    const parsed: unknown = JSON.parse(raw)
    items = Array.isArray(parsed)
      ? parsed.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      : []
  } catch {
    items = []
  }
  if (parsedJsonArrays.size >= PARSE_CACHE_LIMIT) {
    const oldest = parsedJsonArrays.keys().next().value
    if (oldest !== undefined) parsedJsonArrays.delete(oldest)
  }
  parsedJsonArrays.set(raw, items)
  return items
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
function collectCaseMaterialTasks(managed: OutsourcedCase, sections: CaseMaterialSections): ArchiveTask[] {
  const tasks: ArchiveTask[] = []
  const used = new Set<string>()
  const empty: Partial<CaseSectionPayload> = {}
  const guide = sections.guide ?? empty
  const animation = sections.animation ?? empty
  const code = sections.code ?? empty
  const result = sections.result ?? empty
  const original = sections.original ?? empty
  const attachment = sections.attachment ?? empty
  const originalFilesJson = original.originalFilesJson ?? managed.originalFilesJson
  const guideFilesJson = guide.guideFilesJson ?? managed.guideFilesJson
  const guideHtml = guide.guideHtml ?? managed.guideHtml
  const animationSegmentsJson = animation.animationSegmentsJson ?? managed.animationSegmentsJson
  const animationHtml = animation.animationHtml ?? managed.animationHtml
  const codeFilesJson = code.codeFilesJson ?? managed.codeFilesJson
  const codeText = code.codeText ?? managed.codeText
  const attachmentFilesJson = attachment.attachmentFilesJson ?? managed.attachmentFilesJson
  const resultFilesJson = result.resultFilesJson ?? managed.resultFilesJson
  const resultHtml = result.resultHtml ?? managed.resultHtml
  const replayHtml = sections.replayHtml ?? managed.replayHtml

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
      url: managed.videoFile.url || caseFileUrl(managed.videoFile.path),
      store: true,
    })
  }

  // 2. 02_原题/
  for (const entry of parseJsonArray(originalFilesJson)) {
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

  // 3. 03_实训教程/
  const guideEntries = parseJsonArray(guideFilesJson)
  if (guideEntries.length) {
    for (const entry of guideEntries) {
      const name = basenameOf(entry.name) || '实训教程.html'
      const url = resolveFileUrl(entry)
      const hasText = typeof entry.text === 'string'
      if (hasText) {
        pushEntry('03_实训教程', name, { text: entry.text as string })
      } else if (url) {
        pushEntry('03_实训教程', name, { url })
      }
    }
  } else if (guideHtml && guideHtml.trim()) {
    pushEntry('03_实训教程', basenameOf(managed.guideFileName) || '实训教程.html', {
      text: guideHtml,
    })
  }

  // 4. 04_可视化/
  const animSegments = parseJsonArray(animationSegmentsJson).filter(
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
  } else if (animationHtml && animationHtml.trim()) {
    const name = ensureHtmlExt(
      sanitizeFileName(basenameOf(managed.animationFileName) || '可视化演示.html', '可视化演示.html'),
    )
    pushEntry('04_可视化', name, { text: animationHtml })
  }

  // 5. 05_代码/
  let codeEntries = parseJsonArray(codeFilesJson)
  if (!codeEntries.length && codeText && codeText.trim()) {
    codeEntries = [
      {
        name: basenameOf(managed.codeFileName) || 'main.py',
        text: codeText,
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
  for (const entry of parseJsonArray(attachmentFilesJson)) {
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
  const resultEntries = parseJsonArray(resultFilesJson)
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
  } else if (resultHtml && resultHtml.trim()) {
    pushEntry('06_论文', basenameOf(managed.resultFileName) || '论文.html', {
      text: resultHtml,
    })
  }

  // 7. 07_复现/
  if (replayHtml && replayHtml.trim()) {
    const name = ensureHtmlExt(
      sanitizeFileName(basenameOf(managed.replayFileName) || '案例复现.html', '案例复现.html'),
    )
    pushEntry('07_复现', name, { text: replayHtml })
  }

  return tasks
}

interface CaseMaterialData {
  detail: OutsourcedCase
  sections: CaseMaterialSections
  tasks: ArchiveTask[]
}

/* 判定与打包共用同一份 Promise：同一个案例只并发取一次 section、只解析一次 JSON。 */
const materialCache = new Map<string, Promise<CaseMaterialData>>()
let inlineMaterialCache = new WeakMap<OutsourcedCase, Promise<CaseMaterialData>>()

export function invalidateCaseMaterialArchiveCache(protoId?: string): void {
  if (!protoId) {
    materialCache.clear()
    inlineMaterialCache = new WeakMap()
    return
  }
  for (const key of materialCache.keys()) {
    if (key === `${protoId}:` || key.startsWith(`${protoId}:`)) materialCache.delete(key)
  }
  inlineMaterialCache = new WeakMap()
}

/** 老后端快照直接带正文；这种情况下不需要再打 section 接口。 */
function hasInlineContent(managed: OutsourcedCase): boolean {
  return !!(managed.videoFile || managed.guideHtml || managed.guideFilesJson
    || managed.animationHtml || managed.animationSegmentsJson
    || managed.codeText || managed.codeFilesJson
    || managed.resultHtml || managed.resultFilesJson
    || managed.originalFilesJson || managed.attachmentFilesJson
    || managed.replayHtml)
}

async function loadMaterialSections(managed: OutsourcedCase): Promise<CaseMaterialSections> {
  const sections: CaseMaterialSections = {}
  if (managed.replayHtml) sections.replayHtml = managed.replayHtml
  const flags: Record<CaseDetailSection, boolean | undefined> = {
    guide: managed.hasGuide,
    animation: managed.hasAnimation,
    code: managed.hasCode,
    result: managed.hasResult,
    original: managed.hasOriginal,
    attachment: (managed as OutsourcedCase & { hasAttachment?: boolean }).hasAttachment,
  }
  const wanted = CASE_DETAIL_SECTIONS.filter(section => flags[section] === true)
  if (wanted.length && managed.protoId) {
    const loaded = await Promise.all(wanted.map(section =>
      outsourcedCaseApi.getSection(managed.protoId, section).catch(() => null),
    ))
    wanted.forEach((section, index) => {
      if (loaded[index]) sections[section] = loaded[index]!
    })
  }
  /* meta.replayUrl 是可直接 GET 的站点根相对路径；老数据没有文件名时才带 replayHtml。 */
  if (!managed.replayHtml && managed.replayUrl) {
    try {
      const response = await fetch(managed.replayUrl, { credentials: 'same-origin' })
      if (response.ok) sections.replayHtml = await response.text()
    } catch {
      /* 复现取不到不该让其它资料一起打包失败 */
    }
  }
  return sections
}

function caseMaterialData(managed: OutsourcedCase): Promise<CaseMaterialData> {
  const inline = hasInlineContent(managed)
  if (inline || !managed.protoId) {
    const cached = inlineMaterialCache.get(managed)
    if (cached) return cached
    const job = loadMaterialSections(managed).then(sections => ({
      detail: managed,
      sections,
      tasks: collectCaseMaterialTasks(managed, sections),
    }))
    inlineMaterialCache.set(managed, job)
    return job
  }
  const key = `${managed.protoId}:${managed.version ?? ''}`
  const cached = materialCache.get(key)
  if (cached) return cached
  const job = loadMaterialSections(managed).then(sections => ({
    detail: managed,
    sections,
    tasks: collectCaseMaterialTasks(managed, sections),
  }))
  materialCache.set(key, job)
  job.catch(() => materialCache.delete(key))
  return job
}

/**
 * 判断案例是否存在至少一个可打包下载的资料文件。
 * 异步：lean 元数据需要先并发取回 section 才能判定，结果与打包共用同一份 Promise。
 */
export function hasCaseMaterialFiles(managed: OutsourcedCase): Promise<boolean> {
  return caseMaterialData(managed).then(data => data.tasks.length > 0)
}

/**
 * 将单个案例的所有资料按分类打包成 ZIP（全站已登录用户按单次积分买断后可调用）。
 */
export async function buildCaseMaterialArchive(
  managed: OutsourcedCase,
  options?: CaseMaterialArchiveOptions,
): Promise<CaseMaterialArchiveResult> {
  const { tasks } = await caseMaterialData(managed)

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
