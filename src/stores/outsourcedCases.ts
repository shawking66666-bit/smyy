import { computed, ref } from 'vue'

import {
  CASE_DETAIL_SECTIONS,
  outsourcedCaseApi,
  type CaseDetailMeta,
  type CaseDetailSection,
  type CaseDicts,
  type CaseSectionPayload,
  type OutsourcedCase,
  type OutsourcedCaseCard,
} from '@/api/outsourcedCases'
import { invalidateCaseInputParseCache } from '@/data/caseInputs'
import { invalidateCaseMaterialParseCache, invalidateCaseMaterialArchiveCache } from '@/utils/caseMaterialArchive'

const cases = ref<OutsourcedCaseCard[]>([])
const publicCards = ref<Record<string, OutsourcedCaseCard>>({})
const publicTitles = ref<Record<string, string>>({})
const pendingPublicTitles = new Map<string, Promise<Record<string, string>>>()
const missingPublicTitles = new Set<string>()
const loading = ref(false)
const loaded = ref(false)
const error = ref('')

/** 旧版全量公开列表快照的键，仅用于清理已存入浏览器的数据。 */
const PUBLIC_CASE_CACHE_KEY = 'smyy.cases.public.v1'
try {
  if (typeof localStorage !== 'undefined') localStorage.removeItem(PUBLIC_CASE_CACHE_KEY)
} catch {
  // 禁用本地存储时仍可正常按页读取案例。
}

/** 修改展示开关或置顶后清掉首页快照，避免回到首页或刷新时闪出旧列表。 */
export function invalidatePublicCaseCache(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(PUBLIC_CASE_CACHE_KEY)
  } catch {
    // 隐私模式忽略
  }
  if (loadedAdmin.value === false) {
    loaded.value = false
  }
  publicCards.value = {}
  publicTitles.value = {}
  missingPublicTitles.clear()
}

/** Only cards reached through a grid page or carousel window are retained. */
export function rememberPublicCaseCards(items: OutsourcedCaseCard[]): void {
  const next = { ...publicCards.value }
  for (const item of items) {
    if (item?.protoId) {
      next[item.protoId] = item
      publicTitles.value[item.protoId] = item.title
      missingPublicTitles.delete(item.protoId)
    }
  }
  const ids = Object.keys(next)
  for (const id of ids.slice(0, Math.max(0, ids.length - 100))) delete next[id]
  publicCards.value = next
}

export async function ensurePublicCaseTitles(ids: string[]): Promise<void> {
  const missing = [...new Set(ids.filter(id => /^p[1-9]\d*$/.test(id)))]
    .filter(id => !publicTitles.value[id]
      && !publicCards.value[id]
      && !pendingPublicTitles.has(id)
      && !missingPublicTitles.has(id))
  for (let start = 0; start < missing.length; start += 50) {
    const batch = missing.slice(start, start + 50)
    const request = outsourcedCaseApi.publicTitles(batch)
    batch.forEach(id => pendingPublicTitles.set(id, request))
    try {
      const found = await request
      publicTitles.value = { ...publicTitles.value, ...found }
      for (const id of batch) {
        if (found[id]) {
          missingPublicTitles.delete(id)
        } else {
          missingPublicTitles.add(id)
        }
      }
      for (const id of missingPublicTitles) {
        if (missingPublicTitles.size <= 500) break
        missingPublicTitles.delete(id)
      }
    } finally {
      batch.forEach(id => pendingPublicTitles.delete(id))
    }
  }
}

/** 付费确认必须等到题名可用，不能因其他入口正在请求或曾经查空就直接放弃。 */
export async function resolvePaymentTitle(id: string): Promise<string> {
  const pending = pendingPublicTitles.get(id)
  if (pending) return (await pending)[id] || ''
  missingPublicTitles.delete(id)
  await ensurePublicCaseTitles([id])
  return publicCaseTitle(id)
}

export function publicCaseTitle(id: string): string {
  return publicTitles.value[id] || ''
}

export const caseByProtoId = computed<Record<string, OutsourcedCaseCard>>(() => {
  const map: Record<string, OutsourcedCaseCard> = { ...publicCards.value }
  for (const item of cases.value) map[item.protoId] = item
  return map
})

export function outsourcedCases(): OutsourcedCaseCard[] {
  return cases.value
}

/* ================= 详情：meta + section 分层缓存 =================
   `GET /cases/{id}` 现在只返回 lean 元数据，正文按 6 个 section 单独取。
   caseDetail() 仍返回同步可读的「合并视图」，老消费点不用整体改写；
   ensureCaseDetail() 只拉 meta，正文由 ensureCaseSection() 按 protoId:section 单飞。 */
const metaCache = ref<Record<string, CaseDetailMeta>>({})
const sectionCache = ref<Record<string, Partial<Record<CaseDetailSection, CaseSectionPayload>>>>({})
const metaPending = new Map<string, Promise<CaseDetailMeta>>()
const sectionPending = new Map<string, Promise<CaseSectionPayload>>()
const metaGenerations = new Map<string, number>()
const sectionGenerations = new Map<string, number>()

const SECTION_FIELDS: Record<CaseDetailSection, readonly string[]> = {
  guide: ['guideHtml', 'guideFilesJson'],
  animation: ['animationHtml', 'animationSegmentsJson'],
  code: ['codeText', 'codeFilesJson'],
  result: ['resultHtml', 'resultFilesJson'],
  original: ['originalFilesJson'],
  attachment: ['attachmentFilesJson'],
}

/* 合并视图里正文字段一律有值（null 代表尚未加载），避免 archive 把空壳误判成完整详情。 */
const DETAIL_DEFAULTS: Record<string, null> = {
  guideHtml: null, guideFilesJson: null, guideFileName: null,
  animationHtml: null, animationSegmentsJson: null, animationFileName: null,
  codeText: null, codeFilesJson: null, codeFileName: null,
  resultHtml: null, resultFilesJson: null, resultFileName: null,
  originalFilesJson: null, attachmentFilesJson: null,
  replayHtml: null, replayFileName: null,
}

/** meta 只给 videoUrl/videoName；还原成老代码认识的 videoFile（path 仍是 /case-files/ 之前的相对路径）。 */
function videoFileFromMeta(meta: CaseDetailMeta): OutsourcedCase['videoFile'] {
  if (meta.videoFile) return meta.videoFile
  const raw = typeof meta.videoUrl === 'string' ? meta.videoUrl.trim() : ''
  if (!raw) return null
  const path = raw.startsWith('/case-files/')
    ? raw.slice('/case-files/'.length)
    : raw.replace(/^\/+/, '')
  const name = meta.videoName || path.split('/').filter(Boolean).pop() || '讲解视频.mp4'
  return { name, path, size: 0, url: raw }
}

function mergedCaseDetail(id: string): OutsourcedCase | null {
  const meta = metaCache.value[id]
  if (!meta) return null
  const merged: Record<string, unknown> = {
    ...DETAIL_DEFAULTS,
    ...meta,
    replayFileName: meta.replayFileName ?? meta.replayUrl?.replace(/^\/case-files\//, '') ?? null,
    videoFile: videoFileFromMeta(meta),
  }
  const loaded = sectionCache.value[id] ?? {}
  for (const section of CASE_DETAIL_SECTIONS) {
    const payload = loaded[section]
    if (!payload) continue
    for (const field of SECTION_FIELDS[section]) {
      const value = (payload as unknown as Record<string, unknown>)[field]
      if (value !== undefined && value !== null) merged[field] = value
    }
  }
  merged.hasVideo = !!merged.videoFile || !!meta.hasVideo
  merged.hasGuide = !!meta.hasGuide || !!(merged.guideHtml || merged.guideFilesJson)
  merged.hasAnimation = !!meta.hasAnimation || !!(merged.animationHtml || merged.animationSegmentsJson)
  merged.hasCode = !!meta.hasCode || !!(merged.codeText || merged.codeFilesJson)
  merged.hasResult = !!meta.hasResult || !!(merged.resultHtml || merged.resultFilesJson)
  merged.hasReplay = !!meta.hasReplay || !!meta.replayUrl || !!merged.replayHtml
  merged.hasOriginal = !!meta.hasOriginal || !!merged.originalFilesJson
  return merged as unknown as OutsourcedCase
}

/* 计算属性而不是每次新建普通对象：section 到位后依赖 caseDetail() 的 computed 要能自动重算。 */
const detailView = computed<Record<string, OutsourcedCase>>(() => {
  const out: Record<string, OutsourcedCase> = {}
  for (const id of Object.keys(metaCache.value)) {
    const detail = mergedCaseDetail(id)
    if (detail) out[id] = detail
  }
  return out
})

/** 同步读取已合并的详情；未加载 / 只加载了 meta 时对应正文为 null。 */
export function caseDetail(protoId: string | null | undefined): OutsourcedCase | null {
  if (!protoId) return null
  return detailView.value[String(protoId)] ?? null
}

/** 只加载 lean 元数据；返回合并视图是为了让老调用方无需改类型。 */
export function ensureCaseDetail(
  protoId: string | null | undefined,
  signal?: AbortSignal,
): Promise<OutsourcedCase> {
  const id = String(protoId ?? '').trim()
  if (!id) return Promise.reject(new Error('缺少案例编号'))
  const cached = detailView.value[id]
  if (cached) return Promise.resolve(cached)
  const inflight = metaPending.get(id)
  if (inflight) return inflight.then(() => detailView.value[id]!)
  const generation = metaGenerations.get(id) ?? 0
  let job: Promise<CaseDetailMeta>
  job = outsourcedCaseApi
    .get(id, signal)
    .then((meta) => {
      if ((metaGenerations.get(id) ?? 0) === generation) {
        metaCache.value = { ...metaCache.value, [id]: meta }
      }
      return meta
    })
    .finally(() => {
      if (metaPending.get(id) === job) metaPending.delete(id)
    })
  metaPending.set(id, job)
  return job.then(() => detailView.value[id] ?? mergedCaseDetail(id)!)
}

/** 单个 section 单飞；同一 protoId:section 的并发调用共用一次请求。 */
export async function ensureCaseSection(
  protoId: string | null | undefined,
  section: CaseDetailSection,
  signal?: AbortSignal,
): Promise<CaseSectionPayload | null> {
  const id = String(protoId ?? '').trim()
  if (!id || !CASE_DETAIL_SECTIONS.includes(section)) return Promise.resolve(null)
  await ensureCaseDetail(id, signal)
  const meta = metaCache.value[id]!
  // 旧接口以显式 null 表示空板块；新版 meta 不包含这些字段。
  if (SECTION_FIELDS[section].every(field => Object.prototype.hasOwnProperty.call(meta, field))) {
    return { ...meta, protoId: id, section } as CaseSectionPayload
  }
  if (sectionCache.value[id]?.[section]) return Promise.resolve(sectionCache.value[id][section]!)
  const key = `${id}:${section}`
  const inflight = sectionPending.get(key)
  if (inflight) return inflight
  const generation = sectionGenerations.get(key) ?? 0
  let job: Promise<CaseSectionPayload>
  job = outsourcedCaseApi
    .getSection(id, section, signal)
    .then((payload) => {
      if ((sectionGenerations.get(key) ?? 0) === generation) {
        sectionCache.value = {
          ...sectionCache.value,
          [id]: { ...(sectionCache.value[id] ?? {}), [section]: payload },
        }
      }
      return payload
    })
    .finally(() => {
      if (sectionPending.get(key) === job) sectionPending.delete(key)
    })
  sectionPending.set(key, job)
  return job
}

/** 一次取回多个 section（编辑回填、打包下载这类需要全量内容的场景）。 */
export async function ensureCaseSections(
  protoId: string | null | undefined,
  sections: readonly CaseDetailSection[] = CASE_DETAIL_SECTIONS,
  signal?: AbortSignal,
): Promise<OutsourcedCase | null> {
  const id = String(protoId ?? '').trim()
  if (!id) return null
  await ensureCaseDetail(id, signal)
  await Promise.all([...new Set(sections)].map(section =>
    ensureCaseSection(id, section, signal),
  ))
  return caseDetail(id)
}

/** 沙箱数据入口只需要 result/attachment 两段，不要为了输入框把全量正文拉回来。 */
export async function ensureCaseInputs(
  protoId: string | null | undefined,
  signal?: AbortSignal,
): Promise<OutsourcedCase | null> {
  const detail = await ensureCaseDetail(protoId, signal)
  if (!detail) return null
  const wanted: CaseDetailSection[] = []
  if (detail.hasResult && !detail.resultFilesJson) wanted.push('result')
  if (detail.hasAttachment && !detail.attachmentFilesJson) wanted.push('attachment')
  if (wanted.length) await ensureCaseSections(detail.protoId, wanted, signal)
  return caseDetail(detail.protoId)
}

/** 后台改过正文 / 置顶后清掉 meta、section、复现与解析缓存。 */
export function invalidateCaseDetail(protoId?: string): void {
  if (protoId) {
    const id = String(protoId)
    metaGenerations.set(id, (metaGenerations.get(id) ?? 0) + 1)
    metaPending.delete(id)
    metaCache.value = Object.fromEntries(Object.entries(metaCache.value).filter(([key]) => key !== id))
    sectionCache.value = Object.fromEntries(Object.entries(sectionCache.value).filter(([key]) => key !== id))
    for (const section of CASE_DETAIL_SECTIONS) {
      const key = `${id}:${section}`
      sectionGenerations.set(key, (sectionGenerations.get(key) ?? 0) + 1)
      sectionPending.delete(key)
    }
    invalidateCaseReplay(id)
    invalidateCaseMaterialArchiveCache(id)
    invalidateCaseInputParseCache()
    invalidateCaseMaterialParseCache()
    return
  }
  metaGenerations.clear()
  sectionGenerations.clear()
  metaPending.clear()
  sectionPending.clear()
  metaCache.value = {}
  sectionCache.value = {}
  invalidateCaseReplay()
  invalidateCaseMaterialArchiveCache()
  invalidateCaseInputParseCache()
  invalidateCaseMaterialParseCache()
}

/** 保存正文后刷新：meta 与正文都换位，列表卡片只更新卡片字段（正文不进列表）。 */
export async function refreshCaseMaterials(protoId: string): Promise<void> {
  invalidateCaseDetail(protoId)
  const updated = await ensureCaseDetail(protoId)
  await ensureCaseSections(protoId)
  const detail = caseDetail(protoId) ?? updated
  const index = cases.value.findIndex(item => item.protoId === protoId)
  if (index >= 0) {
    const card = cases.value[index]
    cases.value = cases.value.map((item, position) => position === index
      ? { ...card, title: detail.title, summary: detail.summary, coverImage: detail.coverImage,
          pinned: detail.pinned, visible: detail.visible, status: detail.status, version: detail.version,
          hasVideo: !!detail.videoFile,
          hasGuide: !!detail.guideHtml || !!detail.guideFilesJson,
          hasAnimation: !!detail.animationHtml || !!detail.animationSegmentsJson,
          hasCode: !!detail.codeText || !!detail.codeFilesJson,
          hasResult: !!detail.resultHtml || !!detail.resultFilesJson,
          hasReplay: !!detail.replayUrl || !!detail.replayHtml,
          hasOriginal: !!detail.originalFilesJson }
      : item)
  }
}

/** 置顶案例 —— 首页轮播只认这一批（2026-10-22）。 */
export function pinnedOutsourcedCases(): OutsourcedCaseCard[] {
  return cases.value.filter((item) => item.pinned)
}

export function outsourcedCase(protoId: string | null | undefined): OutsourcedCaseCard | null {
  if (!protoId) return null
  return caseByProtoId.value[protoId] ?? null
}

/**
 * 记一次浏览（2026-11-03）：打开案例详情时调用。
 *
 * <p>先在本地 +1 再发请求：计数是统计数据，接口慢或失败都不该拖住详情页；
 * 请求回来后用服务端的真实值覆盖（可能已被别人 +1）。</p>
 *
 * @param protoId 案例编号
 * @returns 自增后的浏览次数；请求失败时退化为本地值
 */
export function recordCaseView(protoId: string | null | undefined): Promise<number> {
  const id = String(protoId ?? '').trim()
  if (!id) return Promise.resolve(0)
  return outsourcedCaseApi
    .addView(id)
    .then((result) => {
      const views = Number(result?.views ?? 0)
      const item = caseByProtoId.value[id]
      if (item && views) item.viewCount = views
      return views
    })
    /* 未登录（401）或接口异常时不编造数字：宁可卡片继续显示真实值，
       也不要在没算上账的时候先 +1 骗用户。 */
    .catch(() => 0)
}

export function hasPublishedCase(protoId: string | null | undefined): boolean {
  const item = outsourcedCase(protoId)
  return !!item && item.status === 'PUBLISHED'
}

/**
 * 最近一次案例库加载失败的原因（空串＝没失败）。
 *
 * 为什么要单独暴露：`loadOutsourcedCases` 把 401 / 404 / 超时一律收进 error 字段，
 * 而此前**没有任何地方读它** —— 于是「后端没起」「接口 404」「未登录」在前端
 * 长得一模一样：详情页四个面板全是占位，用户只看到「什么都没有」。
 * 2026-10-16 定位该现象时就是被这一点拖长了排查。
 */
export function outsourcedCaseError(): string {
  return error.value
}

/* ================= 复现正文按需拉取 =================
   新后端 meta 给 replayUrl（/case-files/... 可直接 GET），只有老数据没有独立文件时
   才在 meta 里带 replayHtml。优先取 URL，避免为了演示把整段复现正文塞进 meta；
   没有 URL 才回落到老字段。 */
const replayHtmlCache = new Map<string, string>()
const replayPending = new Map<string, Promise<string>>()
const replayGenerations = new Map<string, number>()

/**
 * 取某案例的复现正文（优先 replayUrl，失败返回空串）。
 *
 * @param protoId 案例编号
 * @returns 复现 HTML；没有复现或请求失败时为空串
 */
export function ensureCaseReplay(
  protoId: string | null | undefined,
  signal?: AbortSignal,
): Promise<string> {
  const id = String(protoId ?? '').trim()
  if (!id) return Promise.resolve('')
  const cached = replayHtmlCache.get(id)
  if (cached !== undefined) return Promise.resolve(cached)
  const inflight = replayPending.get(id)
  if (inflight) return inflight
  const generation = replayGenerations.get(id) ?? 0
  let job: Promise<string>
  job = ensureCaseDetail(id, signal)
    .then(async (detail) => {
      let html = ''
      if (detail?.replayUrl) {
        html = await outsourcedCaseApi.getReplay(detail.replayUrl, signal)
      } else {
        html = String(detail?.replayHtml ?? '')
      }
      if ((replayGenerations.get(id) ?? 0) === generation) replayHtmlCache.set(id, html)
      return html
    })
    .catch(() => '')
    .finally(() => {
      if (replayPending.get(id) === job) replayPending.delete(id)
    })
  replayPending.set(id, job)
  return job
}

/** 后台改过复现文件后清掉缓存，避免继续演示旧版本 */
export function invalidateCaseReplay(protoId?: string): void {
  if (protoId) {
    const id = String(protoId)
    replayGenerations.set(id, (replayGenerations.get(id) ?? 0) + 1)
    replayPending.delete(id)
    replayHtmlCache.delete(id)
    return
  }
  replayGenerations.clear()
  replayPending.clear()
  replayHtmlCache.clear()
}

/** 同一时刻只跑一个列表请求；相同 admin 口径的调用复用同一个 Promise（别让并发调用者拿到「立刻返回」的假结果） */
let loadPromise: Promise<void> | null = null
let loadPromiseAdmin = false
const loadedAdmin = ref<boolean | null>(null)
// 旧版全量快照不再参与首页初始化；首页只保留分页和轮播实际访问的卡片。
/** 首屏那次失败是否已经自动补过（只补一次，避免后端真挂时反复打） */
let autoRetried = false
let autoRetryTimer: ReturnType<typeof setTimeout> | null = null

function clearAutoRetry(): void {
  if (autoRetryTimer !== null) {
    clearTimeout(autoRetryTimer)
    autoRetryTimer = null
  }
}

/** null 表示尚无公共列表；空数组表示服务端确认没有案例。 */
export function publicOutsourcedCases(): OutsourcedCaseCard[] | null {
  return loadedAdmin.value === false ? cases.value : null
}

export function loadOutsourcedCases(admin = false): Promise<void> {
  if (admin) clearAutoRetry()
  if (loadPromise) {
    if (loadPromiseAdmin === admin) return loadPromise
    /* 口径不同：排队，等当前这次结束后再按新口径拉一次 */
    return loadPromise.then(() => loadOutsourcedCases(admin))
  }
  if (loaded.value && loadedAdmin.value === admin) return Promise.resolve()
  // 切换公共/管理列表时，不把上一种口径的数据展示在等待新请求的页面上。
  if (loadedAdmin.value !== null && loadedAdmin.value !== admin) {
    loadedAdmin.value = null
    cases.value = []
    loaded.value = false
  }
  loading.value = true
  error.value = ''
  loadPromiseAdmin = admin
  loadPromise = (async () => {
    try {
      cases.value = await outsourcedCaseApi.list(admin)
      loaded.value = true
      loadedAdmin.value = admin
      autoRetried = false
    } catch (e) {
      error.value = e instanceof Error ? e.message : '案例库加载失败'
      /* 首屏这一次失败（冷启动后端、15s 超时、网络抖动）不该让整个会话停在
         兜底题库上 —— 不重试的话首页「精选案例」就一直是内置数据。
         只自动补一次：后端真挂了也不会变成循环打接口。 */
      if (!admin && !autoRetried) {
        autoRetried = true
        clearAutoRetry()
        /* 不写 window.setTimeout：单测里这段代码在 Node 下跑，没有 window */
        autoRetryTimer = setTimeout(() => {
          autoRetryTimer = null
          if (loadedAdmin.value === true || loadPromise !== null) return
          void loadOutsourcedCases(admin)
        }, 800)
      }
    } finally {
      loading.value = false
      loadPromise = null
      loadPromiseAdmin = false
    }
  })()
  return loadPromise
}

/**
 * 强制重新加载：先等在飞的这次结束，再发起一次新的。
 * 不能直接走 `loadOutsourcedCases` —— 那会在有请求在飞时把旧结果当成本次结果返回。
 */
export async function reloadOutsourcedCases(admin = false): Promise<void> {
  clearAutoRetry()
  if (loadPromise) await loadPromise
  loaded.value = false
  /* 手动强制重载：把自动补拉的机会还回去，这次失败仍可补一次 */
  autoRetried = false
  await loadOutsourcedCases(admin)
}

/* ================= 字典缓存 =================
   赛别 / 题型 / 题号由后端 smyy_case_dict 驱动（加新值只改表，不改前端）。
   案例管理页和后续筛选都可能用到，这里做一次会话级缓存；后端不可用时返回 null，
   由调用方回落到内置的同类清单。 */
let dictsCache: CaseDicts | null = null
let dictsPromise: Promise<CaseDicts | null> | null = null

export async function loadCaseDicts(): Promise<CaseDicts | null> {
  if (dictsCache) return dictsCache
  if (dictsPromise) return dictsPromise
  dictsPromise = outsourcedCaseApi
    .dicts()
    .then((value) => {
      dictsCache = value
      return value
    })
    .catch(() => null)
    .finally(() => {
      dictsPromise = null
    })
  return dictsPromise
}

export function caseDicts(): CaseDicts | null {
  return dictsCache
}

export function invalidateCaseDicts(): void {
  dictsCache = null
}

export function outsourcedCaseState() {
  return { cases, loading, loaded, error, caseByProtoId }
}
