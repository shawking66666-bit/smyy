import { ApiError, http } from '@/api/http'
import { mainContestName } from '@/utils/mainContestName'

export interface CaseVideoFile {
  name: string
  path: string
  size: number
  mime?: string
  /** 后端签发的带时效 URL；有值时优先于按 path 拼接的地址。 */
  url?: string
}

export type CaseVideoInput = CaseVideoFile | { token: string; name: string; size: number; mime?: string }

export type CaseSection = 'guide' | 'animation' | 'code' | 'result' | 'replay' | 'original'

/**
 * 公开详情的分段键：视频与复现留在 meta，正文按 6 个 section 单独取。
 * 后台写接口仍用 CaseSection（含 replay），两条通道不要混用。
 */
export type CaseDetailSection = 'guide' | 'animation' | 'code' | 'result' | 'original' | 'attachment'

export const CASE_DETAIL_SECTIONS: readonly CaseDetailSection[] = [
  'guide', 'animation', 'code', 'result', 'original', 'attachment',
]

/** 成果分类：论文（默认）/ 表格 / 代码 / 图片 / 数据文件 / 题目附件（2026-10-26 增加 attachment）。 */
export type ResultCategory = 'paper' | 'table' | 'code' | 'image' | 'data' | 'file'

/**
 * 成果文件条目。
 *
 * 三种形态（与后端 SmyyOutsourcedCaseService#applyResultFiles 对齐）：
 * - 文本：{ name, category, kind:'text', text } —— HTML / TXT / MD
 * - 二进制新上传：{ name, category, kind:'binary', token } —— PDF / Word / Excel / 图片
 * - 已存在（编辑回环）：{ name, category, kind, path, url, size }
 */
export interface CaseResultFile {
  supportGroup?: import('@/utils/caseSupportGroups').SupportGroup
  name: string
  category?: ResultCategory
  kind?: 'text' | 'binary'
  text?: string
  token?: string
  path?: string
  url?: string
  size?: number
  mime?: string
  missing?: boolean
  sandboxSourceKey?: string
}

/** 二进制成果暂存上传的返回（token 提交案例时带回）。 */
export interface StagedCaseAsset {
  token: string
  name: string
  category: ResultCategory
  size: number
  mime: string
}

/**
 * 案例库行（后端 CaseView 的 1:1 映射）。
 *
 * 2026-10-22 对齐 agents-backend-smyy：
 * - 元数据从「标签字符串」拆成结构化字段 year / category / problemType / problemCode；
 * - tag 仍保留（后端从 entries 子表 entry_key='tag' 读出），但现在由前端按元数据自动拼；
 * - pinned 决定它进不进首页轮播；summary 保留在库里但案例管理不再让手填。
 */
export interface OutsourcedCase {
  id: string
  protoId: string
  slug: string
  title: string
  tag: string | null
  category: string | null
  year: string | null
  problemType: string | null
  problemCode: string | null
  summary: string | null
  /** 封面：已归一化成可直接用的 URL（/case-files/... 或 /hero-assets/...），可能为空。 */
  coverImage: string | null
  pinned: boolean
  /** 是否在首页对外展示；false 时仅在首页隐藏，详情直链仍可访问。 */
  visible?: boolean
  /** 浏览次数：详情页每打开一次 +1，首页卡片展示「N 次浏览」 */
  viewCount: number
  source: string
  status: 'DRAFT' | 'PUBLISHED' | 'BLANK'
  /** 列表摘要通过标记返回板块状态，不携带正文和文件清单。 */
  videoFile?: CaseVideoFile | null
  hasVideo?: boolean
  hasGuide?: boolean
  hasAnimation?: boolean
  hasCode?: boolean
  hasResult?: boolean
  hasReplay?: boolean
  hasOriginal?: boolean
  hasAttachment?: boolean
  /** 新后端 meta 直接给可 GET 的复现地址；老数据只有下面的 replayHtml。 */
  replayUrl?: string | null
  guideHtml: string | null
  animationHtml: string | null
  animationSegmentsJson: string | null
  codeText: string | null
  resultHtml: string | null
  replayHtml: string | null
  guideFileName: string | null
  guideFilesJson: string | null
  animationFileName: string | null
  codeFileName: string | null
  codeFilesJson: string | null
  resultFileName: string | null
  resultFilesJson: string | null
  replayFileName: string | null
  /** 题目附件清单 [{"name","path","url","size","kind"}]，落盘在 <protoId>/attachments/ */
  attachmentFilesJson: string | null
  /** 原题文件清单：PDF 走二进制条目，HTML 走文本条目，落盘在 <protoId>/original/ */
  originalFilesJson: string | null
  version: number
  createdAt: string
  updatedAt: string
}

/** 公开详情接口不再携带的正文 / 文件名 / 视频字段，统一由 meta + section 拼回。 */
type CaseDetailContentField =
  | 'guideHtml' | 'guideFilesJson' | 'guideFileName'
  | 'animationHtml' | 'animationSegmentsJson' | 'animationFileName'
  | 'codeText' | 'codeFilesJson' | 'codeFileName'
  | 'resultHtml' | 'resultFilesJson' | 'resultFileName'
  | 'originalFilesJson' | 'attachmentFilesJson'
  | 'replayHtml' | 'replayFileName' | 'videoFile'

/**
 * `GET /api/smyy/cases/{protoId}` 的瘦元数据。
 *
 * 后端只给标量字段、hasXxx 标记与两个可直接使用的资源路径：
 * - videoUrl/videoName：站点根相对路径（/case-files/...），不再给 videoFile 对象；
 * - replayUrl：仅 replayFileName 非空时给出；只有老数据没有文件名时才带 replayHtml。
 * 内容字段保留为可选，是为了兼容旧后端快照；新后端不会返回它们。
 */
export type CaseDetailMeta = Omit<OutsourcedCase, CaseDetailContentField>
  & Partial<Pick<OutsourcedCase, CaseDetailContentField>>
  & {
    hasGuide?: boolean
    hasAnimation?: boolean
    hasCode?: boolean
    hasResult?: boolean
    hasOriginal?: boolean
    hasAttachment?: boolean
    hasVideo?: boolean
    videoUrl?: string | null
    videoName?: string | null
    replayUrl?: string | null
  }

/** `GET /api/smyy/cases/{protoId}/sections/{section}` 的响应。字段缺失按 null 处理。 */
export interface CaseSectionPayload {
  protoId: string
  section: CaseDetailSection
  version: number
  guideHtml?: string | null
  guideFilesJson?: string | null
  animationHtml?: string | null
  animationSegmentsJson?: string | null
  codeText?: string | null
  codeFilesJson?: string | null
  resultHtml?: string | null
  resultFilesJson?: string | null
  originalFilesJson?: string | null
  attachmentFilesJson?: string | null
}

/**
 * 案例列表卡片（后端 CaseCard 的 1:1 映射，2026-11-19 列表瘦身）。
 *
 * 列表接口只返回卡片字段与板块存在性标记，不再携带任何正文；
 * 正文改由 `GET /cases/{protoId}`（见 OutsourcedCase）按需加载。
 */
export interface OutsourcedCaseCard {
  id: string
  protoId: string
  slug: string
  title: string
  tag: string | null
  category: string | null
  year: string | null
  problemType: string | null
  problemCode: string | null
  summary: string | null
  coverImage: string | null
  pinned: boolean
  /** 是否在首页对外展示；未返回时按 true 兼容旧快照。 */
  visible?: boolean
  viewCount: number
  source: string
  status: 'DRAFT' | 'PUBLISHED' | 'BLANK'
  /** 板块是否已有内容：由后端按文件路径 / 文件清单 / 内联正文判定。 */
  hasVideo?: boolean
  hasGuide: boolean
  hasAnimation: boolean
  hasCode: boolean
  hasResult: boolean
  hasReplay: boolean
  hasOriginal: boolean
  version: number
  createdAt: string
  updatedAt: string
}

export interface CaseSectionInput {
  videoFile?: CaseVideoFile | { token: string } | null
  guide?: string | null
  animation?: string | null
  code?: string | null
  result?: string | null
  replay?: string | null
  /** 复现 HTML 的上传原名：后端落盘时用它当文件名（不再自动重命名）。 */
  replayFileName?: string | null
  animationSegments?: string | null
  guideFiles?: string | null
  codeFiles?: string | null
  resultFiles?: string | null
  /** 题目附件集合（2026-10-26）：与成果同一套三种条目形态（token / text / path）。 */
  attachmentFiles?: string | null
  /** 原题文件集合（2026-12-01）：PDF 走二进制 token，HTML 走 text，落盘 <protoId>/original/。 */
  originalFiles?: string | null
}

/** 提交 / 编辑案例的请求体。新建时 protoId 传 'auto'，编号由后端按顺序分配。 */
export interface CaseUpsertInput {
  protoId: string
  title: string
  tag?: string | null
  year: string
  category: string
  problemType: string
  problemCode?: string | null
  summary?: string | null
  /** 封面路径；不传表示不改动已有封面。 */
  coverImage?: string | null
  pinned?: boolean
  visible?: boolean
  sections: CaseSectionInput
}

export type CaseDictType = 'CATEGORY' | 'PROBLEM_TYPE' | 'PROBLEM_CODE'

/** 赛别 / 题型 / 题号字典 + 年份区间（下限 1985，上限由服务器当前年份决定）。 */
export interface BatchCaseVisibilityInput {
  visible: boolean
  protoIds?: string[]
  category?: string
  problemType?: string
}

export interface BatchCaseVisibilityResult {
  visible: boolean
  updated: number
  protoIds: string[]
}

export interface CaseDicts {
  categories: string[]
  problemTypes: string[]
  problemCodes: string[]
  yearMin: number
  yearMax: number
  years?: string[]
}

export interface PublicCasePage {
  items: OutsourcedCaseCard[]
  total: number
  page: number
  size: number
}

export interface PublicCaseQuery {
  page: number
  size: number
  category?: string
  problemType?: string
  year?: string
}

async function publicCatalogRequest<T>(
  path: string,
  params: Record<string, string>,
  fromList: (items: OutsourcedCaseCard[]) => T,
  signal?: AbortSignal,
): Promise<T> {
  try {
    return await http.get<T>(path, params, { signal, timeoutMs: 15_000 })
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error
    // shortcut: 旧后端按次读取全量公开列表，后端补齐分页接口后自动使用服务端分页。
    return fromList(await outsourcedCaseApi.list(false, signal))
  }
}

function casePage(items: OutsourcedCaseCard[], page: number, size: number): PublicCasePage {
  return { items: items.slice((page - 1) * size, page * size), total: items.length, page, size }
}

export const outsourcedCaseApi = {
  publicPage: (query: PublicCaseQuery, signal?: AbortSignal) =>
    publicCatalogRequest('/api/smyy/cases/paged', {
      page: String(query.page), size: String(query.size), category: query.category || '',
      problemType: query.problemType || '', year: query.year || '',
    }, items => casePage(items.filter(item =>
      (!query.category || mainContestName(item.category) === mainContestName(query.category))
      && (!query.problemType || item.problemType === query.problemType)
      && (!query.year || item.year === query.year),
    ), query.page, query.size), signal),
  featuredPage: (page: number, size: number, signal?: AbortSignal) =>
    publicCatalogRequest('/api/smyy/cases/featured', {
      page: String(page), size: String(size),
    }, items => casePage(items.filter(item => item.pinned), page, size), signal),
  publicTitles: (ids: string[]) =>
    publicCatalogRequest('/api/smyy/cases/titles', { ids: ids.join(',') }, items =>
      Object.fromEntries(items.filter(item => ids.includes(item.protoId)).map(item => [item.protoId, item.title])),
    ),
  list: async (admin = false, signal?: AbortSignal) => {
    const path = admin ? '/api/smyy/admin/cases' : '/api/smyy/cases'
    /* 案例库是首页首屏数据，不能等默认的 60 秒：15 秒拿不到就让调用方回落内置题库 */
    const response = await http.get<{ items: OutsourcedCaseCard[] }>(
      path,
      undefined,
      { signal, timeoutMs: 15_000 },
    )
    if (!Array.isArray(response?.items)) throw new Error('案例库返回的列表格式不正确')
    return response.items
  },
  /** 只取 lean 元数据；正文按 section 懒加载，避免一次详情拖回几 MB 正文。 */
  get: (protoId: string, signal?: AbortSignal) =>
    http.get<CaseDetailMeta>(`/api/smyy/cases/${encodeURIComponent(protoId)}`, undefined, { signal, timeoutMs: 15_000 }),
  /** 单个正文分段；固定 6 个 section，缺失字段按 null 处理。 */
  getSection: (protoId: string, section: CaseDetailSection, signal?: AbortSignal) =>
    http.get<CaseSectionPayload>(
      `/api/smyy/cases/${encodeURIComponent(protoId)}/sections/${encodeURIComponent(section)}`,
      undefined,
      { signal, timeoutMs: 15_000 },
    ),
  /** 老数据复现正文没有独立 URL 时才需要；URL 由 meta.replayUrl 直接给出。 */
  getReplay: (url: string, signal?: AbortSignal) =>
    http.getText(url, undefined, { signal, timeoutMs: 15_000 }),
  /**
   * 浏览次数 +1：打开案例详情时调用。
   *
   * <p>单独一个写接口，不走 `get`：详情接口还会被「进演示 / 复现」复用，
   * 用读接口计数会把预览也算成浏览。</p>
   */
  addView: (protoId: string) =>
    http.post<{ protoId: string; views: number }>(
      `/api/smyy/cases/${encodeURIComponent(protoId)}/view`,
      undefined,
      { timeoutMs: 8_000 },
    ),
  dicts: async (): Promise<CaseDicts> => {
    const dicts = await http.get<CaseDicts>('/api/smyy/case-dicts')
    if (dicts.years) return dicts
    const items = await outsourcedCaseApi.list()
    return { ...dicts, years: [...new Set(items.map(item => item.year).filter((year): year is string => !!year))].sort().reverse() }
  },
  /**
   * 删除字典项。仍有案例在用时后端返回 409，前端直接把后端文案展示给用户。
   */
  removeDict: (dictType: CaseDictType, value: string) =>
    http.delete<void>('/api/smyy/admin/case-dicts', {
      params: { dictType, value },
      timeoutMs: 15_000,
    }),
  upsert: (data: CaseUpsertInput) => http.post<OutsourcedCase>('/api/smyy/admin/cases', data, { timeoutMs: 300_000 }),
  /**
   * 二进制文件暂存上传（PDF / Word / Excel / 图片 / 题目附件）。
   * 返回 token，提交案例时放进对应板块条目；后端 upsert 时搬到案例目录。
   * `attachment` 是题目附件专用分类，落盘到 <protoId>/attachments/（不套分类子目录）。
   */
  uploadResultAsset: (file: File, category: ResultCategory | 'attachment' | 'video' | 'original') => {
    const fd = new FormData()
    fd.append('file', file, file.name)
    fd.append('category', category)
    return http.upload<StagedCaseAsset>('/api/smyy/admin/case-assets', fd, { timeoutMs: 300_000 })
  },
  replaceSection: (protoId: string, section: CaseSection, content: string | null) =>
    http.put<OutsourcedCase>(`/api/smyy/admin/cases/${encodeURIComponent(protoId)}/sections/${section}`, { content }, { timeoutMs: 300_000 }),
  /** 置顶开关：只动 pinned，不涨版本号、不碰内容文件。
   *  显式 15s 超时：http 的业务请求默认没有超时，一旦请求挂住，
   *  页面里的 pinBusy 会一直非空，按钮点下去全部静默无反应。 */
  pin: (protoId: string, pinned: boolean) =>
    http.put<OutsourcedCase>(`/api/smyy/admin/cases/${encodeURIComponent(protoId)}/pin`, { pinned }, { timeoutMs: 15000 }),
  /** 首页展示开关：只动 visible，不涨版本号、不碰内容文件。 */
  setVisibility: (protoId: string, visible: boolean) =>
    http.put<OutsourcedCase>(`/api/smyy/admin/cases/${encodeURIComponent(protoId)}/visibility`, { visible }, { timeoutMs: 15000 }),
  /** 按条件批量设置首页展示开关（指定编号、赛别或主题型）。 */
  setVisibilityBatch: (payload: BatchCaseVisibilityInput) =>
    http.put<BatchCaseVisibilityResult>('/api/smyy/admin/cases/visibility/batch', payload, { timeoutMs: 30000 }),
  /** 删除：后端连带删 entries 子表与 public/cases/<protoId> 目录。 */
  remove: (protoId: string) => http.delete<void>(`/api/smyy/admin/cases/${encodeURIComponent(protoId)}`),

  /* ── 封面（2026-10-26）──────────────────────────────────────────
     封面此前一直是「前端硬编码 + 静态图兜底」，后端 /covers 从来没有实现过。
     现在 DB 有 cover_image 列，两条写入通道：手动上传、调生图模型重新生成。 */

  /** 上传一张本地图片作为封面，落盘 <protoId>/cover/ 并更新 DB。 */
  uploadCover: (protoId: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file, file.name)
    return http.upload<OutsourcedCase>(`/api/smyy/admin/cases/${encodeURIComponent(protoId)}/cover`, fd)
  },

}
