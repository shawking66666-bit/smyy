import { computed, ref, watch } from 'vue'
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

  let pending: Promise<void> | null = null
  let requestVersion = 0
  let sessionVersion = 0
  let needsRefresh = true

  function refresh(): Promise<void> {
    const version = ++requestVersion
    loading.value = true
    error.value = ''
    pending = memberApi.overview().then(data => {
      if (version === requestVersion) {
        overview.value = data
        needsRefresh = false
      }
    }).catch((e: unknown) => {
      if (version === requestVersion) {
        needsRefresh = true
        error.value = e instanceof Error ? e.message : '积分信息加载失败'
      }
    }).finally(() => {
      if (version === requestVersion) {
        pending = null
        loading.value = false
      }
    })
    return pending
  }

  function ensureLoaded(): Promise<void> {
    if (!userStore.isLogged) {
      reset()
      return Promise.resolve()
    }
    if (pending) return pending
    if (overview.value && !needsRefresh) return Promise.resolve()
    return refresh()
  }

  function reset(): void {
    sessionVersion++
    requestVersion++
    pending = null
    needsRefresh = true
    loading.value = false
    overview.value = null
    error.value = ''
    lastShortfall.value = null
  }

  watch(() => userStore.isLogged && (userStore.user?.userId || userStore.user?.username),
    reset, { flush: 'sync' })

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

  async function ensurePurchase(
    key: string,
    ownedField: 'ownedPapers' | 'ownedCasePacks' | 'chargedWorks',
    purchase: (key: string) => Promise<unknown>,
    price: () => number,
  ): Promise<boolean> {
    const session = sessionVersion
    await ensureLoaded()
    if (session !== sessionVersion || !overview.value) return false
    if (!pointsGating.value || overview.value[ownedField]?.includes(key)) return true
    try {
      await purchase(key)
      if (session !== sessionVersion) return false
      // 消费已提交。即使随后读取总览失败，也保留本次权益并在下次进入时重试读取。
      const owned = overview.value[ownedField] ?? []
      if (!owned.includes(key)) overview.value[ownedField] = [...owned, key]
      await refresh()
      return session === sessionVersion
    } catch (e) {
      if (session === sessionVersion && !captureShortfall(e, price())) {
        error.value = e instanceof Error ? e.message : '扣费失败'
      }
      return false
    }
  }

  function ensurePaperUnlocked(paperId: string): Promise<boolean> {
    return ensurePurchase(paperId, 'ownedPapers', memberApi.unlockPaper, () => pricePaper.value)
  }

  function ensureCasePackUnlocked(paperId: string): Promise<boolean> {
    return ensurePurchase(paperId, 'ownedCasePacks', memberApi.unlockCasePack, () => priceCasePack.value)
  }

  function ensureWorkCharged(workKey: string): Promise<boolean> {
    return ensurePurchase(workKey, 'chargedWorks', memberApi.chargeWork, () => priceNew.value)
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
    captureShortfall,
    ensurePaperUnlocked,
    ensureCasePackUnlocked,
    ensureWorkCharged,
  }
})
