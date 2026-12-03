import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

import { ApiError } from '@/api/http'
import { INSUFFICIENT_STATUS, memberApi, type MemberOverview } from '@/api/member'
import { useUserStore } from '@/stores/user'

/**
 * 会员积分状态。
 *
 * 只缓存"会跨页面复用"的东西：余额、价格、已购权益。
 * 流水 / 订单 / 佣金这些只在各自页面用一次，页面内自己拉，不往全局塞。
 */
export const useMemberStore = defineStore('member', () => {
  const overview = ref<MemberOverview | null>(null)
  const loading = ref(false)
  const error = ref('')
  /** 最近一次"余额不足"的提示，供积分墙展示 */
  const lastShortfall = ref<{ need: number; balance: number; teamBalance: number; totalBalance: number; message: string } | null>(null)
  const userStore = useUserStore()

  const balance = computed(() => overview.value?.balance ?? 0)
  /** 团队积分：当前成员在团队的剩余额度，后端 overview 直接给权威值。 */
  const teamBalance = computed(() => overview.value?.teamBalance ?? 0)
  /** 个人总积分 = 个人积分 + 团队积分；老后端缺字段时本地兜底计算。 */
  const totalBalance = computed(() => overview.value?.totalBalance ?? balance.value + teamBalance.value)
  /** 累计消耗也按个人/团队两本账展示。 */
  const personalSpent = computed(() => overview.value?.spent ?? 0)
  const teamSpent = computed(() => overview.value?.teamSpent ?? 0)
  const pricePaper = computed(() => overview.value?.pricePaper ?? 50)
  const priceCasePack = computed(() => overview.value?.priceCasePack ?? 200)
  const priceNew = computed(() => overview.value?.priceNew ?? 800)
  const inviteCode = computed(() => overview.value?.inviteCode ?? '')
  const ownedPapers = computed(() => new Set(overview.value?.ownedPapers ?? []))
  const ownedCasePacks = computed(() => new Set(overview.value?.ownedCasePacks ?? []))
  const chargedWorks = computed(() => new Set(overview.value?.chargedWorks ?? []))
  /** 积分计费总开关：false=学校版免积分（查看/新增赛题均不扣费）。来自后端 pointsGating。 */
  const pointsGating = computed(() => overview.value?.pointsGating ?? true)

  let loadPromise: Promise<void> | null = null

  async function refresh(): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      overview.value = await memberApi.overview()
    } catch (e) {
      error.value = e instanceof Error ? e.message : '积分信息加载失败'
    } finally {
      loading.value = false
    }
  }

  /** 并发调用复用同一次请求（导航栏、页面挂载常同时触发）。 */
  function ensureLoaded(): Promise<void> {
    /* /member/overview 依赖登录态：未登录时直接返回，避免首页/登录页打 401。 */
    if (!userStore.isLogged) {
      reset()
      return Promise.resolve()
    }
    if (overview.value) return Promise.resolve()
    if (!loadPromise) {
      loadPromise = refresh().finally(() => {
        loadPromise = null
      })
    }
    return loadPromise
  }

  /** 登录态变化后必须清缓存，否则会看到上一个账号的余额。 */
  function reset(): void {
    overview.value = null
    error.value = ''
    lastShortfall.value = null
  }

  function applyBalance(next: number): void {
    if (overview.value) overview.value = { ...overview.value, balance: next }
  }

  function markPaperOwned(paperId: string): void {
    if (!overview.value) return
    if (overview.value.ownedPapers.includes(paperId)) return
    overview.value = { ...overview.value, ownedPapers: [...overview.value.ownedPapers, paperId] }
  }

  function markCasePackOwned(paperId: string): void {
    if (!overview.value) return
    const current = overview.value.ownedCasePacks ?? []
    if (current.includes(paperId)) return
    overview.value = { ...overview.value, ownedCasePacks: [...current, paperId] }
  }

  function markWorkCharged(workKey: string): void {
    if (!overview.value) return
    if (overview.value.chargedWorks.includes(workKey)) return
    overview.value = { ...overview.value, chargedWorks: [...overview.value.chargedWorks, workKey] }
  }

  /**
   * 统一处理计费接口的失败：402 表示余额不足，转成积分墙需要的结构。
   * 其它错误继续抛给调用方。
   */
  function captureShortfall(e: unknown, price: number): boolean {
    if (e instanceof ApiError && e.status === INSUFFICIENT_STATUS) {
      lastShortfall.value = {
        need: price,
        balance: balance.value,
        teamBalance: teamBalance.value,
        totalBalance: totalBalance.value,
        message: e.message,
      }
      return true
    }
    return false
  }

  /**
   * 确保某道真题已解锁（买断）：已购直接放行，未购调计费接口。
   *
   * 余额不足（402）时写入 lastShortfall 并返回 false，由调用方拦截进入。
   * 其它错误同样返回 false——闸门宁紧勿松，但错误信息已落到 lastShortfall/error。
   */
  async function ensurePaperUnlocked(paperId: string): Promise<boolean> {
    if (ownedPapers.value.has(paperId)) return true
    await ensureLoaded()
    // 学校版：积分门禁关闭，查看真题直接放行，不调计费接口
    if (!pointsGating.value) return true
    if (ownedPapers.value.has(paperId)) return true
    try {
      const result = await memberApi.unlockPaper(paperId)
      applyBalance(result.balance)
      markPaperOwned(paperId)
      // 混合支付会同时动团队额度，个人余额字段不足以刷新总积分，回拉一次权威值。
      void refresh()
      return true
    } catch (e) {
      captureShortfall(e, pricePaper.value)
      if (!(e instanceof ApiError && e.status === INSUFFICIENT_STATUS)) {
        error.value = e instanceof Error ? e.message : '解锁失败'
      }
      return false
    }
  }

  /**
   * 确保某案例的资料打包下载已买断：已买断直接放行，未买断调计费接口。
   *
   * 口径与 ensurePaperUnlocked 一致：402 落 lastShortfall，其余错误落 error。
   */
  async function ensureCasePackUnlocked(paperId: string): Promise<boolean> {
    if (ownedCasePacks.value.has(paperId)) return true
    await ensureLoaded()
    if (!pointsGating.value) return true
    if (ownedCasePacks.value.has(paperId)) return true
    try {
      const result = await memberApi.unlockCasePack(paperId)
      applyBalance(result.balance)
      markCasePackOwned(paperId)
      void refresh()
      return true
    } catch (e) {
      captureShortfall(e, priceCasePack.value)
      if (!(e instanceof ApiError && e.status === INSUFFICIENT_STATUS)) {
        error.value = e instanceof Error ? e.message : '解锁失败'
      }
      return false
    }
  }

  /**
   * 确保某道新题已扣过费（进入拆解闸门）：已扣直接放行，未扣调计费接口。
   *
   * 口径与 ensurePaperUnlocked 一致：402 落 lastShortfall，其余错误落 error。
   */
  async function ensureWorkCharged(workKey: string): Promise<boolean> {
    if (chargedWorks.value.has(workKey)) return true
    await ensureLoaded()
    // 学校版：积分门禁关闭，新题演易直接放行，不调计费接口
    if (!pointsGating.value) return true
    if (chargedWorks.value.has(workKey)) return true
    try {
      const result = await memberApi.chargeWork(workKey)
      applyBalance(result.balance)
      markWorkCharged(workKey)
      void refresh()
      return true
    } catch (e) {
      captureShortfall(e, priceNew.value)
      if (!(e instanceof ApiError && e.status === INSUFFICIENT_STATUS)) {
        error.value = e instanceof Error ? e.message : '扣费失败'
      }
      return false
    }
  }

  return {
    overview,
    loading,
    error,
    balance,
    teamBalance,
    totalBalance,
    personalSpent,
    teamSpent,
    pricePaper,
    priceCasePack,
    priceNew,
    inviteCode,
    ownedPapers,
    ownedCasePacks,
    chargedWorks,
    pointsGating,
    lastShortfall,
    refresh,
    ensureLoaded,
    reset,
    applyBalance,
    markPaperOwned,
    markCasePackOwned,
    markWorkCharged,
    captureShortfall,
    ensurePaperUnlocked,
    ensureCasePackUnlocked,
    ensureWorkCharged,
  }
})
