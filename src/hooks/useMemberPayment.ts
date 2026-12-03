import { useRoute, useRouter } from 'vue-router'
import { useMemberStore } from '@/stores/member'
import { useUserStore } from '@/stores/user'
import { PROBLEMS } from '@/legacy/prototype/data/problems'
import { caseDetail } from '@/stores/outsourcedCases'
import type { MemberPaymentRequest } from '@/utils/memberPayment'

export function useMemberPayment(confirm: (request: MemberPaymentRequest) => Promise<boolean>, notify: (message: string) => void) {
  const member = useMemberStore()
  const user = useUserStore()
  const route = useRoute()
  const router = useRouter()

  return {
    async guardDetail(protoId: string): Promise<boolean> {
      if (!user.isLogged) {
        void router.push({ name: 'login', query: { redirect: `/p/${protoId}` } })
        return false
      }
      await member.ensureLoaded()
      if (!member.overview) {
        notify(member.error || '积分信息暂时无法读取 请稍后重试')
        if (route.path.startsWith('/p/')) void router.replace('/')
        return false
      }
      const needsConfirmation = member.pointsGating && member.pricePaper > 0 && !member.ownedPapers.has(protoId)
      if (needsConfirmation) {
        const focused = document.activeElement?.closest<HTMLElement>('[data-pay-case]')
        const accepted = await confirm({
          kind: 'paper',
          title: PROBLEMS.find(item => item.id === protoId)?.title || caseDetail(protoId)?.title || protoId,
          anchor: route.name === 'home' && focused?.dataset.payCase === protoId ? focused : null,
        })
        if (!accepted) {
          if (route.path.startsWith('/p/')) void router.replace('/')
          return false
        }
      }
      member.lastShortfall = null
      if (await member.ensurePaperUnlocked(protoId)) {
        if (needsConfirmation) notify('解锁成功 后续查看不再扣分')
        return true
      }
      showFailure('查看这道真题')
      if (route.path.startsWith('/p/')) void router.replace('/')
      return false
    },
    async guardWork({ protoId, caseId, title, free }: { protoId?: string; caseId?: string; title?: string; free?: boolean }): Promise<boolean> {
      if (!user.isLogged) {
        void router.push({ name: 'login', query: { redirect: route.fullPath || '/' } })
        return false
      }
      if (free) return true
      await member.ensureLoaded()
      if (!member.overview) { notify(member.error || '积分信息暂时无法读取 请稍后重试'); return false }
      const workKey = caseId || `title:${title}`
      const owned = protoId ? member.ownedPapers.has(protoId) : member.chargedWorks.has(workKey)
      const price = protoId ? member.pricePaper : member.priceNew
      if (member.pointsGating && price > 0 && !owned && !await confirm({ kind: protoId ? 'paper' : 'work', title: title || '当前题目' })) return false
      member.lastShortfall = null
      const ok = protoId ? await member.ensurePaperUnlocked(protoId) : await member.ensureWorkCharged(workKey)
      if (!ok) showFailure(protoId ? '这道真题' : '开始一道新题')
      return ok
    },
    async guardCasePack(protoId: string, title?: string): Promise<boolean> {
      if (!user.isLogged) {
        void router.push({ name: 'login', query: { redirect: route.fullPath || `/p/${protoId}` } })
        return false
      }
      await member.ensureLoaded()
      if (!member.overview) {
        notify(member.error || '积分信息暂时无法读取 请稍后重试')
        return false
      }
      const needsConfirmation = member.pointsGating && member.priceCasePack > 0 && !member.ownedCasePacks.has(protoId)
      if (needsConfirmation) {
        const accepted = await confirm({
          kind: 'casePack',
          title: title || PROBLEMS.find(item => item.id === protoId)?.title || caseDetail(protoId)?.title || protoId,
        })
        if (!accepted) return false
      }
      member.lastShortfall = null
      if (await member.ensureCasePackUnlocked(protoId)) {
        if (needsConfirmation) notify('解锁成功 后续打包下载该案例资料不再扣分')
        return true
      }
      showFailure('打包下载该案例资料')
      return false
    },
  }

  function showFailure(what: string): void {
    const shortfall = member.lastShortfall
    notify(shortfall
      ? `${shortfall.message}：${what}需要 ${shortfall.need} 积分，当前可用 ${shortfall.totalBalance} 积分（个人 ${shortfall.balance} + 团队 ${shortfall.teamBalance}），可到「积分中心」充值后再试`
      : member.error || '积分校验失败 请稍后重试')
  }
}
