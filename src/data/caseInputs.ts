/**
 * 案例的输入文件清单（2026-10-28）
 *
 * 一个案例的「输入」在库里有两个来源，落在完全不同的字段和目录：
 *   · 赛题数据 —— 成果通道的第 5 类：`resultFilesJson` 里 category='data'，
 *     落盘 `<protoId>/result/data/`；
 *   · 题目附件 —— 提交案例时上传的：`attachmentFilesJson`，
 *     落盘 `<protoId>/attachments/`。
 *
 * 但读者眼里的它们是同一件事：跑代码之前必须先有的文件。
 * 早先只有前者被当成「赛题数据」，于是后台上传的附件虽然能下载，
 * 却从来没被装进沙箱的 `data/` —— 代码 `pd.read_excel("data/附件1.xlsx")` 必然 FileNotFoundError。
 *
 * 这里统一成一份清单，详情页的数据卡、沙箱装载、产物流程图都用它，避免三处口径分叉。
 */
import type { OutsourcedCase } from '@/api/outsourcedCases'

export interface CaseInputFile {
  /** 展示名，同时决定装进沙箱后的 `data/<name>` */
  name: string
  /** 同源可直接 fetch 的地址 */
  url: string
  size: number
  /** data = 成果里的赛题数据；attachment = 提交案例时上传的附件 */
  origin: 'data' | 'attachment'
}

/**
 * 同一段 JSON 会被数据卡 / 沙箱清单 / 打包下载反复解析（大案例单条可到几 MB）。
 * 按源字符串缓存；内容变了源串自然不同，管理端保存后由失效入口整体清空。
 */
const parsedLists = new Map<string, Array<Record<string, unknown>>>()
const PARSE_CACHE_LIMIT = 64

export function invalidateCaseInputParseCache(): void {
  parsedLists.clear()
}

function parseList(raw: string | null | undefined): Array<Record<string, unknown>> {
  if (!raw) return []
  const cached = parsedLists.get(raw)
  if (cached) return cached
  let parsed: Array<Record<string, unknown>>
  try {
    const value: unknown = JSON.parse(raw)
    parsed = Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []
  } catch {
    /* 老数据的 JSON 可能不完整：当成没有，别把页面带崩 */
    parsed = []
  }
  if (parsedLists.size >= PARSE_CACHE_LIMIT) {
    const oldest = parsedLists.keys().next().value
    if (oldest !== undefined) parsedLists.delete(oldest)
  }
  parsedLists.set(raw, parsed)
  return parsed
}

/** 条目上可能给的是完整 url，也可能只有落盘相对路径 */
function urlOf(item: Record<string, unknown>): string {
  const url = typeof item.url === 'string' ? item.url.trim() : ''
  if (url) return url
  const path = typeof item.path === 'string' ? item.path.trim() : ''
  return path ? `/case-files/${path.replace(/^\/+/, '')}` : ''
}

/**
 * 案例输入清单。同名去重，赛题数据优先 —— 它的落盘路径更规整，
 * 而且上传附件常常是同一份数据的另一个副本。
 *
 * 纯文本附件（只有 text 没有 url）会被跳过：装不进沙箱的二进制通道，列出来反而误导。
 */
export function caseInputFiles(managed: OutsourcedCase | null | undefined): CaseInputFile[] {
  if (!managed) return []
  const out: CaseInputFile[] = []
  const seen = new Set<string>()

  const absorb = (
    raw: string | null | undefined,
    origin: CaseInputFile['origin'],
    onlyData: boolean,
  ): void => {
    for (const item of parseList(raw)) {
      if (!item || typeof item !== 'object') continue
      if (onlyData && String(item.category ?? '') !== 'data') continue
      const name = typeof item.name === 'string' ? item.name.trim().replace(/^.*[\\/]/, '') : ''
      if (!name || seen.has(name)) continue
      const url = urlOf(item)
      if (!url) continue
      seen.add(name)
      out.push({ name, url, size: Number(item.size ?? 0) || 0, origin })
    }
  }

  absorb(managed.resultFilesJson, 'data', true)
  absorb(managed.attachmentFilesJson, 'attachment', false)
  return out
}
