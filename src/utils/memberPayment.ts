import { useMemberStore } from '@/stores/member'
import { useUserStore } from '@/stores/user'

export interface MemberPaymentRequest {
  kind: 'paper' | 'work' | 'casePack'
  title: string
  anchor?: HTMLElement | null
}

export function casePaymentLabel(id: string): string {
  const member = useMemberStore()
  if (!useUserStore().isLogged) return '登录后查看'
  if (!member.overview) return '正在读取积分信息'
  if (!member.pointsGating || member.pricePaper === 0) return '免费查看'
  return member.ownedPapers.has(id) ? '已解锁 · 不再扣分' : `${member.pricePaper} 积分解锁`
}

export function refreshCasePaymentLabels(): void {
  document.querySelectorAll<HTMLElement>('[data-payment-label]').forEach(node => {
    node.textContent = casePaymentLabel(node.dataset.paymentLabel!)
  })
}
