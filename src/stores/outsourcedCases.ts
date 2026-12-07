import { computed, ref } from 'vue'

import {
  outsourcedCaseApi,
  type CaseDicts,
  type OutsourcedCase,
  type OutsourcedCaseCard,
} from '@/api/outsourcedCases'

const cases = ref<OutsourcedCaseCard[]>([])
const publicCards = ref<Record<string, OutsourcedCaseCard>>({})
const publicTitles = ref<Record<string, string>>({})
const pendingPublicTitles = new Set<string>()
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
    batch.forEach(id => pendingPublicTitles.add(id))
    try {
      const found = await outsourcedCaseApi.publicTitles(batch)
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

/**
 * 详情按需加载（2026-11-19 列表瘦身后必需）：列表不再带正文，
 * 管理页编辑、详情页渲染、沙盒附件清单都从这里拿全量 CaseView。
 *
 * <p>单飞：同一 protoId 的并发调用共用同一个请求；成功后写入缓存，
 * 之后同步读取走 caseDetail()，避免每次渲染都打详情接口。</p>
 */
/* 用响应式对象而非普通 Map：沙盒/工作台的 computed 读 caseDetail()，
   详情异步加载完成后这些计算属性要能自动重算。 */
const detailCache = ref<Record<string, OutsourcedCase>>({})
const detailPending = new Map<string, Promise<OutsourcedCase>>()

export function caseDetail(protoId: string | null | undefined): OutsourcedCase | null {
  if (!protoId) return null
  return detailCache.value[String(protoId)] ?? null
}

export function ensureCaseDetail(
  protoId: string | null | undefined,
  signal?: AbortSignal,
): Promise<OutsourcedCase> {
  const id = String(protoId ?? '').trim()
  if (!id) return Promise.reject(new Error('缺少案例编号'))
  const cached = detailCache.value[id]
  if (cached) return Promise.resolve(cached)
  const inflight = detailPending.get(id)
  if (inflight) return inflight
  const job = outsourcedCaseApi
    .get(id, signal)
    .then((detail) => {
      detailCache.value[id] = detail
      return detail
    })
    .finally(() => {
      detailPending.delete(id)
    })
  detailPending.set(id, job)
  return job
}

/** 后台改过正文 / 置顶后清掉详情缓存，避免编辑弹窗与详情页继续显示旧正文。 */
export function invalidateCaseDetail(protoId?: string): void {
  if (protoId) {
    delete detailCache.value[String(protoId)]
    invalidateCaseReplay(protoId)
    return
  }
  detailCache.value = {}
  invalidateCaseReplay()
}

/** 保存正文后刷新：详情缓存换新的，列表卡片只更新卡片字段（正文不再进列表）。 */
export async function refreshCaseMaterials(protoId: string): Promise<void> {
  const updated = await outsourcedCaseApi.get(protoId)
  detailCache.value[protoId] = updated
  const index = cases.value.findIndex(item => item.protoId === protoId)
  if (index >= 0) {
    const card = cases.value[index]
    cases.value = cases.value.map((item, position) => position === index
      ? { ...card, title: updated.title, summary: updated.summary, coverImage: updated.coverImage,
          pinned: updated.pinned, visible: updated.visible, status: updated.status, version: updated.version,
          hasVideo: !!updated.videoFile,
          hasGuide: !!updated.guideHtml || !!updated.guideFilesJson,
          hasAnimation: !!updated.animationHtml || !!updated.animationSegmentsJson,
          hasCode: !!updated.codeText || !!updated.codeFilesJson,
          hasResult: !!updated.resultHtml || !!updated.resultFilesJson,
          hasReplay: !!updated.replayHtml || !!updated.replayFileName,
          hasOriginal: !!updated.originalFilesJson }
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
   列表接口**不返回正文**（`replayHtml` 恒为空，单条 1.9MB 的首屏代价太大），
   只有 `GET /cases/{protoId}` 才带内容。于是首页「进入演示」过去拿不到正文，
   只能落到写死的内置静态页（文件名一改版就 404，表现为点了没反应）。
   这里按需拉一次并缓存：演示/复现都走它，和后台看到的是同一份最新文件。 */
const replayHtmlCache = new Map<string, string>()
const replayPending = new Map<string, Promise<string>>()

/**
 * 取某案例的复现正文（按需请求详情接口，失败返回空串）。
 *
 * @param protoId 案例编号
 * @returns 复现 HTML；没有复现或请求失败时为空串
 */
export function ensureCaseReplay(protoId: string | null | undefined): Promise<string> {
  const id = String(protoId ?? '').trim()
  if (!id) return Promise.resolve('')
  const cached = replayHtmlCache.get(id)
  if (cached !== undefined) return Promise.resolve(cached)
  const inflight = replayPending.get(id)
  if (inflight) return inflight
  const job = ensureCaseDetail(id)
    .then((detail) => {
      const html = String(detail?.replayHtml ?? '')
      replayHtmlCache.set(id, html)
      return html
    })
    .catch(() => '')
    .finally(() => {
      replayPending.delete(id)
    })
  replayPending.set(id, job)
  return job
}

/** 后台改过复现文件后清掉缓存，避免继续演示旧版本 */
export function invalidateCaseReplay(protoId?: string): void {
  if (protoId) {
    replayHtmlCache.delete(String(protoId))
    return
  }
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
