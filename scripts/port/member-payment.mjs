import fs from 'node:fs'
import path from 'node:path'

export function updateMemberPayment(source) {
  let updated = source.replace(/\r\n/g, '\n')
  updated = updated.replace(/^      <p v-if="memberStore.overview" class="home-payment-price">.*<\/p>\n/gm, '')
  if (!updated.includes('class="hint home-payment-price"')) {
    const oldHint = '<span class="hint">题目支持 PDF / Word / 图片；附件支持 Excel / CSV 等数据文件</span>'
    if (!updated.includes(oldHint)) throw new Error('找不到首页输入区提示文字')
    updated = updated.replace(oldHint, `<span v-if="memberStore.overview" class="hint home-payment-price">{{ memberStore.pointsGating ? '新题演易 ' + memberStore.priceNew + ' 积分 / 道 · 同题已付费不重复扣分' : '学校版免积分' }}</span>`)
  }
  if (updated.includes('const memberPaymentGuards = useMemberPayment(')) return updated.replace(/\n/g, source.includes('\r\n') ? '\r\n' : '\n')
  const siteImport = "import SiteNav from '@/components/site/SiteNav.vue'"
  if (!updated.includes(siteImport) || !updated.includes('<SiteNav ')) throw new Error('找不到站点外壳接入点')
  updated = updated.replace(siteImport, `${siteImport}\nimport MemberPaymentConfirm from '@/components/site/MemberPaymentConfirm.vue'\nimport { useMemberPayment } from '@/hooks/useMemberPayment'`)
  if (!updated.includes("import { useMemberStore } from '@/stores/member'")) updated = updated.replace(siteImport, `${siteImport}\nimport { useMemberStore } from '@/stores/member'`)
  if (!updated.includes('const memberStore = useMemberStore()')) updated = updated.replace('setPrototypeNavHooks({', 'const memberStore = useMemberStore()\n\nsetPrototypeNavHooks({')
  updated = updated.replace(/(<SiteNav[^>]*\/>)/, '$1\n<MemberPaymentConfirm ref="memberPaymentConfirm" @active-change="paymentPromptActive = $event" />')
  updated = updated.replace('const route = useRoute()', `const memberPaymentConfirm = ref<InstanceType<typeof MemberPaymentConfirm> | null>(null)
const paymentPromptActive = ref(false)
const route = useRoute()`)
  updated = updated.replace('ref="homeInvitePrompt" />', ':suspended="paymentPromptActive" ref="homeInvitePrompt" />')
  updated = updated.replace('setPrototypeNavHooks({', `const memberPaymentGuards = useMemberPayment(
  request => memberPaymentConfirm.value?.ask(request) ?? Promise.resolve(false),
  message => toastTip(message),
)
watch(paymentPromptActive, active => {
  if (active) core.stopCarousel()
  else if (route.name === 'home') core.startCarousel()
})

setPrototypeNavHooks({`)
  const sandbox = '  /* ── 沙箱衔接'
  const end = updated.indexOf(sandbox, updated.indexOf('setPrototypeNavHooks({'))
  if (end < 0) throw new Error('找不到导航闸门边界')
  const existing = updated.lastIndexOf('  /* 详情页是付费内容', end)
  const start = existing >= updated.indexOf('setPrototypeNavHooks({') ? existing : end
  updated = updated.slice(0, start) + '  ...memberPaymentGuards,\n\n' + updated.slice(end)
  return updated.replace(/\n/g, source.includes('\r\n') ? '\r\n' : '\n')
}

export function generateMemberPayment(root) {
  const file = path.join(root, 'src/views/PrototypeShell.vue')
  const source = fs.readFileSync(file, 'utf8')
  const updated = updateMemberPayment(source)
  if (source !== updated) fs.writeFileSync(file, updated)
}
