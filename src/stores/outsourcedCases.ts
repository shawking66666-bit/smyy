import { computed, ref } from 'vue'

import { outsourcedCaseApi, type CaseDicts, type OutsourcedCase } from '@/api/outsourcedCases'

const cases = ref<OutsourcedCase[]>([])
const loading = ref(false)
const loaded = ref(false)
const error = ref('')

export const caseByProtoId = computed<Record<string, OutsourcedCase>>(() => {
  const map: Record<string, OutsourcedCase> = {}
  for (const item of cases.value) map[item.protoId] = item
  return map
})

export function outsourcedCases(): OutsourcedCase[] {
  return cases.value
}

/** 置顶案例 —— 首页轮播只认这一批（2026-10-22）。 */
export function pinnedOutsourcedCases(): OutsourcedCase[] {
  return cases.value.filter((item) => item.pinned)
}

export function outsourcedCase(protoId: string | null | undefined): OutsourcedCase | null {
  if (!protoId) return null
  return caseByProtoId.value[protoId] ?? null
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

/** 同一时刻只跑一个列表请求；相同 admin 口径的调用复用同一个 Promise（别让并发调用者拿到「立刻返回」的假结果） */
let loadPromise: Promise<void> | null = null
let loadPromiseAdmin = false
let loadedAdmin: boolean | null = null

export function loadOutsourcedCases(admin = false): Promise<void> {
  if (loadPromise) {
    if (loadPromiseAdmin === admin) return loadPromise
    /* 口径不同：排队，等当前这次结束后再按新口径拉一次 */
    return loadPromise.then(() => loadOutsourcedCases(admin))
  }
  if (loaded.value && loadedAdmin === admin) return Promise.resolve()
  // 切换公共/管理列表时，不把上一种口径的数据展示在等待新请求的页面上。
  if (loadedAdmin !== null && loadedAdmin !== admin) {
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
      loadedAdmin = admin
    } catch (e) {
      error.value = e instanceof Error ? e.message : '案例库加载失败'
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
  if (loadPromise) await loadPromise
  loaded.value = false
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
