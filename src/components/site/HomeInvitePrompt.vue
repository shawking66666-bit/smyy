<template>
  <Teleport to="body" :disabled="isNarrow">
  <Transition name="home-invite" appear>
    <aside v-if="visible && member.inviteCode && !suspended" class="home-invite-prompt" aria-labelledby="home-invite-title">
      <button class="invite-close" type="button" aria-label="关闭邀请提示" @click="dismiss"><Close aria-hidden="true" /></button>
      <div class="invite-heading">
        <span class="invite-symbol"><Share aria-hidden="true" /></span>
        <div>
          <h2 id="home-invite-title">把好用的工具分享给用户</h2>
          <p><InviteRewardHint /></p>
        </div>
      </div>
      <div class="invite-code-label">你的邀请码</div>
      <div class="invite-code">{{ member.inviteCode }}</div>
      <div class="invite-actions">
        <button class="invite-copy" type="button" @click="copyLink">
          <Check v-if="copied" aria-hidden="true" /><CopyDocument v-else aria-hidden="true" />
          <Transition name="invite-label" mode="out-in"><span :key="String(copied)">{{ copied ? '邀请链接已复制' : '复制邀请链接' }}</span></Transition>
        </button>
        <RouterLink :to="{ name: 'member-center', query: { tab: 'invite' } }" class="invite-details">查看奖励<ArrowRight aria-hidden="true" /></RouterLink>
      </div>
      <Transition name="invite-label">
        <div v-if="copyFailed" class="invite-copy-fallback">
          <p role="status">无法自动复制 请选中下方链接复制</p>
          <input ref="linkInput" :value="registerUrl" readonly aria-label="邀请注册链接" @focus="linkInput?.select()" />
        </div>
      </Transition>
      <span class="invite-sr-only" role="status">{{ copied ? '邀请链接已复制' : '' }}</span>
      <label class="invite-day"><input v-model="hideToday" type="checkbox" />今日不再主动提示</label>
    </aside>
  </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ArrowRight, Check, Close, CopyDocument, Share } from '@element-plus/icons-vue'
import { useMemberStore } from '@/stores/member'
import { useUserStore } from '@/stores/user'
import { createInviteRegisterUrl } from '@/utils/memberInvite'
import InviteRewardHint from '@/components/site/InviteRewardHint.vue'

const member = useMemberStore()
defineProps<{ suspended?: boolean }>()
const user = useUserStore()
const router = useRouter()
const visible = ref(false)
// 桌面端必须脱离带 transform 动画的 hero-inner，否则 fixed 会相对它定位。
// 窄屏邀请框仍留在原位置参与页面排版。
const narrowQuery = window.matchMedia('(max-width: 820px)')
const isNarrow = ref(narrowQuery.matches)
function onNarrowChange(event: MediaQueryListEvent): void { isNarrow.value = event.matches }
const hideToday = ref(true)
const copied = ref(false)
const copyFailed = ref(false)
const linkInput = ref<HTMLInputElement | null>(null)
const storageKey = `smyy:home-invite-dismissed:${user.user?.userId || user.user?.username}`
const registerUrl = computed(() => createInviteRegisterUrl(router, member.inviteCode))
let showTimer: ReturnType<typeof setTimeout> | undefined
let copiedTimer: ReturnType<typeof setTimeout> | undefined

watch(() => member.inviteCode, code => {
  clearTimeout(showTimer)
  if (!code || dismissedToday()) return
  showTimer = setTimeout(() => {
    if (document.activeElement?.id !== 'home-input') visible.value = true
  }, 3000)
}, { immediate: true })

function open(): void {
  clearTimeout(showTimer)
  if (!member.inviteCode) {
    void router.push({ name: 'member-center', query: { tab: 'invite' } })
    return
  }
  visible.value = true
}

function dismiss(): void {
  visible.value = false
  copied.value = false
  copyFailed.value = false
  try {
    if (hideToday.value) localStorage.setItem(storageKey, localDay())
    else localStorage.removeItem(storageKey)
  } catch { /* 存储被禁用时仍允许正常关闭。 */ }
}

async function copyLink(): Promise<void> {
  copyFailed.value = false
  copied.value = false
  clearTimeout(copiedTimer)
  try {
    await navigator.clipboard.writeText(registerUrl.value)
    copied.value = true
    copiedTimer = setTimeout(() => { copied.value = false }, 2200)
  } catch {
    copyFailed.value = true
    await nextTick()
    linkInput.value?.select()
  }
}

function localDay(): string {
  const now = new Date()
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`
}

function dismissedToday(): boolean {
  try { return localStorage.getItem(storageKey) === localDay() } catch { return false }
}

onMounted(() => narrowQuery.addEventListener('change', onNarrowChange))

onUnmounted(() => {
  narrowQuery.removeEventListener('change', onNarrowChange)
  clearTimeout(showTimer)
  clearTimeout(copiedTimer)
})

defineExpose({ open })
</script>

<style scoped>
.home-invite-prompt{position:fixed;right:28px;bottom:28px;z-index:45;width:344px;max-width:calc(100vw - 32px);padding:22px;border:1px solid #dcedee;border-radius:16px;background:#fff;color:#14333b;text-align:left;box-shadow:0 12px 40px rgba(20,63,68,.14);font:14px/1.6 Inter,'Microsoft YaHei',sans-serif}
.home-invite-prompt button,.home-invite-prompt a{transition:background .18s,color .18s,transform .18s,box-shadow .18s}
.home-invite-prompt button:hover,.home-invite-prompt a:hover{transform:translateY(-1px)}
.home-invite-prompt button:active,.home-invite-prompt a:active{transform:scale(.97)}
.home-invite-prompt :is(button,a,input):focus-visible{outline:2px solid #0b6e68;outline-offset:3px}
.home-invite-prompt svg{width:16px;height:16px;flex-shrink:0}
.invite-close{position:absolute;right:9px;top:9px;display:grid;place-items:center;width:30px;height:30px;border:0;border-radius:7px;background:transparent;color:#6e828b;cursor:pointer}
.invite-close:hover{background:#eff8f7;color:#14333b}
.invite-heading{display:flex;align-items:center;gap:10px;padding-right:8px;margin-bottom:18px}
.invite-symbol{display:grid;place-items:center;flex-shrink:0;width:36px;height:36px;border-radius:11px;background:#eff8f7;color:#0b6e68}
.invite-symbol svg{width:20px;height:20px}
.invite-heading h2{margin:0;font-size:14px;line-height:1.5;font-weight:700}
.invite-heading p{margin:4px 0 0;font-size:12px;color:#6e828b}
.invite-code-label{font-size:12px;color:#6e828b;margin-bottom:4px}
.invite-code{font:600 20px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:1.2px;overflow-wrap:anywhere}
.invite-actions{display:flex;align-items:center;gap:13px;margin-top:17px}
.invite-copy{display:inline-flex;align-items:center;justify-content:center;gap:7px;flex:1;min-width:0;min-height:40px;padding:9px 11px;border:0;border-radius:9px;background:#0b6e68;color:#fff;font-family:inherit;font-size:12px;font-weight:600;line-height:1.4;cursor:pointer}
.invite-copy:hover{background:#095b57;box-shadow:0 3px 10px rgba(11,110,104,.14)}
.invite-details{display:inline-flex;align-items:center;gap:4px;color:#0b6e68;font-size:12px;text-decoration:none;white-space:nowrap;min-height:40px}
.invite-details:hover{color:#095b57}
.invite-day{display:flex;align-items:center;gap:7px;margin-top:15px;color:#6e828b;font-size:12px;cursor:pointer}
.invite-day input{accent-color:#0b6e68;margin:0;width:14px;height:14px;transition:transform .18s}
.invite-day:hover input{transform:scale(1.06)}
.invite-copy-fallback{margin-top:12px}
.invite-copy-fallback p{margin:0 0 6px;font-size:12px;color:#6e828b}
.invite-copy-fallback input{width:100%;min-width:0;box-sizing:border-box;border:1px solid #dcedee;border-radius:7px;background:#f5fafb;padding:8px;color:#14333b;font-size:12px}
.invite-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.home-invite-enter-active,.home-invite-leave-active{transition:opacity .24s ease,transform .24s cubic-bezier(.2,.8,.2,1)}
.home-invite-enter-from,.home-invite-leave-to{opacity:0;transform:translateY(12px) scale(.97)}
.invite-label-enter-active,.invite-label-leave-active{transition:opacity .16s ease,transform .16s ease}
.invite-label-enter-from,.invite-label-leave-to{opacity:0;transform:translateY(3px)}
@media(max-width:820px){.home-invite-prompt{position:relative;right:auto;bottom:auto;z-index:auto;width:100%;max-width:none;box-sizing:border-box;margin:20px 0 0;padding:20px;box-shadow:0 5px 22px rgba(20,63,68,.07)}.invite-close{width:36px;height:36px}.invite-details,.invite-copy{min-height:44px}.invite-day{min-height:32px}.invite-copy-fallback input{font-size:16px}}
@media(prefers-reduced-motion:reduce){.home-invite-prompt *,.home-invite-enter-active,.home-invite-leave-active{transition:none!important}}
</style>
