<template>
  <Teleport to="body">
    <Transition name="member-payment" @after-leave="emit('active-change', false)">
      <component :is="modal ? 'dialog' : 'section'" v-if="request" ref="surface"
        class="member-payment-confirm" :class="{ 'is-modal': modal, 'is-above': above }"
        :style="modal ? {} : placement" role="dialog" :aria-modal="modal ? 'true' : 'false'"
        aria-labelledby="member-payment-title" @cancel.prevent="settle(false)" @click="onSurfaceClick">
        <div class="member-payment-inner">
          <button class="member-payment-close" type="button" aria-label="取消付费操作" @click="settle(false)"><Close aria-hidden="true" /></button>
          <h2 id="member-payment-title"><Lock aria-hidden="true" />{{ titleText }}</h2>
          <p v-if="request.kind === 'paper' || request.kind === 'casePack'" class="member-payment-subject">{{ request.title }}</p>
          <div class="member-payment-cost">本次需要 <strong>{{ price }}</strong> 积分</div>
          <p class="member-payment-balance">个人积分 {{ member.balance }} · 团队积分 {{ member.teamBalance }} · 个人总积分 {{ member.totalBalance }}</p>
          <p class="member-payment-note">{{ noteText }}</p>
          <p class="member-payment-note">优先扣团队积分，不足部分再扣个人积分</p>
          <div class="member-payment-actions">
            <button class="member-payment-cancel" type="button" @click="settle(false)">取消</button>
            <button class="member-payment-submit" type="button" @click="settle(true)">{{ submitText }}<ArrowRight aria-hidden="true" /></button>
          </div>
        </div>
      </component>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { ArrowRight, Close, Lock } from '@element-plus/icons-vue'
import { useMemberStore } from '@/stores/member'
import { refreshCasePaymentLabels, type MemberPaymentRequest } from '@/utils/memberPayment'

const emit = defineEmits<{ 'active-change': [active: boolean] }>()
const member = useMemberStore()
const route = useRoute()
const request = shallowRef<MemberPaymentRequest | null>(null)
const surface = ref<HTMLElement | null>(null)
const placement = ref<Record<string, string>>({})
const above = ref(false)
const modal = computed(() => !request.value?.anchor)
const price = computed(() => {
  if (request.value?.kind === 'paper') return member.pricePaper
  if (request.value?.kind === 'casePack') return member.priceCasePack
  return member.priceNew
})
const titleText = computed(() => {
  if (request.value?.kind === 'paper') return '解锁这道赛题'
  if (request.value?.kind === 'casePack') return '解锁案例资料打包下载'
  return '开始新题演易'
})
const noteText = computed(() => {
  if (request.value?.kind === 'paper') return '解锁后可重复查看 不再扣分'
  if (request.value?.kind === 'casePack') return '解锁后该案例资料可重复打包下载 不再扣分'
  return '确认后开始演易 同题已付费不重复扣分'
})
const submitText = computed(() => {
  if (request.value?.kind === 'paper') return '确认解锁'
  if (request.value?.kind === 'casePack') return '确认扣分并下载'
  return '确认扣分并开始'
})
let resolveConfirmation: ((accepted: boolean) => void) | undefined
let pointerX = 0

async function ask(options: MemberPaymentRequest): Promise<boolean> {
  settle(false)
  request.value = options
  emit('active-change', true)
  const decision = new Promise<boolean>(resolve => { resolveConfirmation = resolve })
  await nextTick()
  if (surface.value instanceof HTMLDialogElement) surface.value.showModal()
  else {
    position()
    surface.value?.querySelector<HTMLButtonElement>('.member-payment-cancel')?.focus({ preventScroll: true })
  }
  return decision
}

function settle(accepted: boolean): void {
  const anchor = request.value?.anchor
  resolveConfirmation?.(accepted)
  resolveConfirmation = undefined
  request.value = null
  if (!accepted && anchor?.isConnected) anchor.focus({ preventScroll: true })
}

function position(): void {
  const anchor = request.value?.anchor
  if (!anchor || !surface.value) return
  const rect = anchor.getBoundingClientRect()
  const box = surface.value.getBoundingClientRect()
  above.value = rect.bottom + box.height + 12 > window.innerHeight && rect.top > box.height + 12
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - box.width - 12))
  placement.value = {
    left: `${left}px`,
    top: `${Math.max(12, Math.min(above.value ? rect.top - box.height - 10 : rect.bottom + 10, window.innerHeight - box.height - 12))}px`,
    '--member-payment-arrow': `${Math.max(20, Math.min(box.width - 24, rect.left + rect.width / 2 - left))}px`,
  }
}

function onSurfaceClick(event: MouseEvent): void {
  if (modal.value && event.target === surface.value) settle(false)
}

function onPointerDown(event: PointerEvent): void {
  pointerX = event.clientX
  if (modal.value || !request.value) return
  const target = event.target as Node
  if (!surface.value?.contains(target) && !request.value.anchor?.contains(target)) settle(false)
}

function onPointerMove(event: PointerEvent): void {
  if (request.value?.anchor?.closest('#car-track') && event.buttons && Math.abs(event.clientX - pointerX) > 6) settle(false)
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') settle(false)
}

function onCarouselTransition(event: TransitionEvent): void {
  if (event.propertyName === 'transform' && (event.target as HTMLElement).id === 'car-track' && request.value?.anchor?.closest('#car-track')) settle(false)
}

watch(() => route.fullPath, () => settle(false))
watch(() => member.overview, refreshCasePaymentLabels, { flush: 'post' })
onMounted(() => {
  refreshCasePaymentLabels()
  document.addEventListener('pointerdown', onPointerDown)
  document.addEventListener('pointermove', onPointerMove)
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('transitionrun', onCarouselTransition)
  window.addEventListener('resize', position)
  window.addEventListener('scroll', position, true)
})
onUnmounted(() => {
  settle(false)
  document.removeEventListener('pointerdown', onPointerDown)
  document.removeEventListener('pointermove', onPointerMove)
  document.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('transitionrun', onCarouselTransition)
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', position, true)
})
defineExpose({ ask })
</script>

<style scoped>
.member-payment-confirm{position:fixed;z-index:90;width:310px;max-width:calc(100vw - 24px);padding:0;border:1px solid #bddbd7;border-radius:14px;background:#fff;color:#17343e;box-shadow:0 12px 36px rgba(21,63,69,.16);box-sizing:border-box;font:14px/1.6 Inter,'Microsoft YaHei',sans-serif;text-align:left}
.member-payment-inner{position:relative;padding:22px}
.member-payment-confirm:not(.is-modal)::before{content:'';position:absolute;left:var(--member-payment-arrow,24px);top:-6px;width:10px;height:10px;background:#fff;border-top:1px solid #bddbd7;border-left:1px solid #bddbd7;transform:rotate(45deg)}
.member-payment-confirm.is-above::before{top:auto;bottom:-6px;transform:rotate(225deg)}
.member-payment-confirm.is-modal{inset:0;margin:auto;width:390px;max-height:calc(100dvh - 32px)}
.member-payment-confirm::backdrop{background:rgba(15,35,40,.32);backdrop-filter:blur(2px)}
.member-payment-confirm h2{display:flex;align-items:center;gap:9px;margin:0 24px 10px 0;font-size:16px;line-height:1.5;font-weight:700}
.member-payment-confirm svg{width:17px;height:17px;flex-shrink:0}
.member-payment-confirm h2 svg{color:#0b6e68}
.member-payment-subject{margin:0 0 15px;color:#72858e;font-size:12px;overflow-wrap:anywhere;max-height:64px;overflow:auto}
.member-payment-cost{font-size:13px;margin:0 0 3px}
.member-payment-cost strong{font-size:23px;font-weight:700;color:#0b6e68;font-variant-numeric:tabular-nums}
.member-payment-balance,.member-payment-note{margin:0 0 8px;font-size:12px;color:#72858e}
.member-payment-note{margin-bottom:3px}
.member-payment-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:20px}
.member-payment-confirm button{font:inherit;cursor:pointer;transition:background .18s,transform .18s,box-shadow .18s}
.member-payment-confirm button:hover{transform:translateY(-1px)}
.member-payment-confirm button:active{transform:scale(.97)}
.member-payment-confirm button:focus-visible{outline:2px solid #0b6e68;outline-offset:3px}
.member-payment-close{position:absolute;top:10px;right:10px;width:28px;height:28px;display:grid;place-items:center;border:0;border-radius:7px;background:transparent;color:#72858e}
.member-payment-close:hover{background:#eef8f7}
.member-payment-cancel{border:0;border-radius:9px;padding:9px 12px;background:transparent;color:#72858e;font-size:12px!important}
.member-payment-submit{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:9px 14px;border:0;border-radius:9px;background:#0b6e68;color:#fff;font-size:12px!important;font-weight:600!important}
.member-payment-submit:hover{background:#095b57;box-shadow:0 3px 10px rgba(11,110,104,.15)}
.member-payment-enter-active,.member-payment-leave-active{transition:opacity .18s,transform .18s cubic-bezier(.2,.8,.2,1)}
.member-payment-enter-from,.member-payment-leave-to{opacity:0;transform:translateY(6px) scale(.98)}
@media(max-width:600px){.member-payment-submit,.member-payment-cancel{min-height:44px}.member-payment-close{width:34px;height:34px}}
@media(prefers-reduced-motion:reduce){.member-payment-confirm,.member-payment-confirm button{transition:none!important}}
</style>

<style>
.gcard>.case-payment-label{margin-top:12px;padding-top:11px;border-top:1px solid #dcedee;color:#0b6e68;font-size:12px;font-weight:600}
.cbar .hint.home-payment-price{display:block;flex:0 1 auto;min-width:0;margin:0;color:var(--c-muted,#57727c);font-family:var(--font-sans,'Microsoft YaHei',sans-serif);font-size:13px;font-weight:400;line-height:1.6;text-align:left}
@media(max-width:820px){.cbar .hint.home-payment-price{flex-basis:100%;order:1;margin-top:4px}}
</style>
