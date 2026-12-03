<template>
  <div ref="root" class="agent-state" :class="'state-' + state" @keydown.esc.stop="close(true)">
    <span class="as-clock" :class="{ disconnected: connection === '同步异常' }" :title="clockDetail" role="status">
      <Clock /><time>{{ elapsedText }}</time><span v-if="connection === '同步异常'" class="as-connection">{{ connection }}</span>
    </span>
    <button ref="trigger" type="button" class="as-chip" :class="{ open }" :aria-expanded="open"
      :aria-controls="panelId" :title="subject + ' · ' + label" @click="open = !open">
      <component :is="statusIcon" class="as-icon" :class="{ spinning }" aria-hidden="true" />
      <Transition name="as-pop" mode="out-in"><span :key="subject" class="as-chip-text as-subject">{{ subject }}</span></Transition>
      <ArrowDown class="as-caret" :class="{ rotated: open }" aria-hidden="true" />
    </button>
    <Transition name="as-pop">
      <section v-if="open" :id="panelId" class="as-panel" aria-label="当前阶段与同步状态">
        <header class="as-heading"><span>当前任务</span><button type="button" class="as-icon-button" aria-label="关闭任务记录" @click="close(true)"><Close /></button></header>
        <div class="as-current"><h3>{{ subject || '智能体工作状态' }}</h3><span class="as-state-label" role="status">{{ label }}</span></div>
        <p class="as-detail">{{ detail }}</p>
        <button v-if="state === 'waiting'" type="button" class="as-action" @click="showConfirmation"><span>查看待确认项</span><Right /></button>
        <footer class="as-foot">{{ clockDetail }}</footer>
      </section>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ArrowDown, CircleCheck, Clock, Close, Document, Loading, Right, Warning } from '@element-plus/icons-vue'
import {
  agentMonitor, agentRuns, isActiveAgentState, type AgentState,
} from '@/stores/workbenchAgent'
import { currentId, currentTask, taskExecutions } from '@/stores/tasks'
import { AGENT_ID } from '@/config'
import { fetchSessionClock, formatSessionElapsed } from '@/api/sessionClock'

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const panelId = 'agent-activity-' + useId()
const labels: Record<AgentState, string> = {
  idle: '等待指令', connecting: '连接中', thinking: '正在处理', waiting: '等待确认',
  background: '后台运行', completed: '本轮结束', failed: '运行失败', cancelling: '正在取消', recovering: '正在同步',
}
const mainRun = computed(() => agentRuns.find(r => r.id === agentMonitor.activeId))
const execution = computed(() => taskExecutions.value[currentId.value])
const state = computed<AgentState>(() => {
  if (mainRun.value) return agentMonitor.state
  if (execution.value?.status === 'waiting') return 'waiting'
  if (execution.value?.status === 'running') return 'background'
  if (execution.value?.status === 'stopping') return 'cancelling'
  return 'idle'
})
const label = computed(() => {
  if (!mainRun.value && (!execution.value || execution.value.status === 'unknown')) return '状态待同步'
  if (!mainRun.value && execution.value?.status === 'stopped') return '已停止'
  return displayState(state.value)
})
/* 步骤名：运行中跟随聚合主 run 的实时标签（动画 / 代码 / 对话 / 分析各自的通道记录，
   指令阶段会在 RUN_STARTED 时把标签换成阶段名）；空闲才显示任务上记录的指令阶段。
   早先一律读 commandPhase —— 它只在用户发阶段指令时写入一次，智能体自主推进后
   徽章就停在上一个阶段不动了（2026-11-10 用户报「没有完全同步步骤」） */
const subject = computed(() => {
  if (mainRun.value && isActiveAgentState(agentMonitor.state)) return mainRun.value.label || currentTask()?.commandPhase || '题目分析'
  return currentTask()?.commandPhase || '题目分析'
})
const elapsed = ref<number | null>(null)
/* 本地滴答：运行中秒级推进显示，不必为了刷新秒数反复打后端 */
const clockNow = ref(Date.now())
const elapsedText = computed(() => {
  const extra = busy.value && syncedAt.value ? Math.max(0, clockNow.value - syncedAt.value) : 0
  return formatSessionElapsed(elapsed.value === null ? null : elapsed.value + extra)
})
const connection = ref('待同步')
const syncedAt = ref(0)
const clockDetail = computed(() => `最近一轮运行时间（${connection.value}）· 运行中每 15 秒同步${syncedAt.value ? ' 上次成功同步 ' + new Date(syncedAt.value).toLocaleTimeString('zh-CN') : ''}`)
/* 只有真正在跑时才向后端要时间；空闲/结束后不再轮询 */
const BUSY_STATES: AgentState[] = ['connecting', 'thinking', 'background', 'waiting', 'recovering', 'cancelling']
const busy = computed(() => BUSY_STATES.includes(state.value))
const SYNC_MS = 15_000
let clockTimer: ReturnType<typeof setTimeout> | undefined
let tickTimer: ReturnType<typeof setInterval> | undefined
let clockGeneration = 0
let mounted = false
function startTicker(): void {
  if (tickTimer != null) return
  clockNow.value = Date.now()
  tickTimer = setInterval(() => { clockNow.value = Date.now() }, 1000)
}
function stopTicker(): void {
  if (tickTimer == null) return
  clearInterval(tickTimer)
  tickTimer = undefined
}
async function syncClock(reset = false): Promise<void> {
  const generation = ++clockGeneration
  if (clockTimer) clearTimeout(clockTimer)
  if (reset) { elapsed.value = null; syncedAt.value = 0; connection.value = '待同步' }
  const thread = currentTask()?.threadId
  if (!thread) { connection.value = '尚未开始'; return }
  try {
    const value = await fetchSessionClock(AGENT_ID, thread)
    if (!mounted || generation !== clockGeneration) return
    elapsed.value = value
    syncedAt.value = Date.now()
    connection.value = value === null ? '计时待同步' : '计时已同步'
  } catch {
    if (!mounted || generation !== clockGeneration) return
    connection.value = '同步异常'
  }
  if (mounted && generation === clockGeneration && busy.value && !document.hidden) {
    clockTimer = setTimeout(() => void syncClock(), SYNC_MS)
  }
}
const detail = computed(() => agentMonitor.detail || (label.value === '状态待同步'
  ? '正在等待当前会话的运行状态' : currentTask()?.paused ? '当前任务已暂停 你可以在任务列表中继续' : '可以在对话区继续提问或推进任务'))
const spinning = computed(() => ['connecting', 'thinking', 'background', 'recovering', 'cancelling'].includes(state.value))
const statusIcon = computed(() => spinning.value ? Loading : state.value === 'waiting' ? Clock : state.value === 'failed' ? Warning : state.value === 'completed' ? CircleCheck : Document)

function close(restoreFocus = false): void {
  open.value = false
  if (restoreFocus) trigger.value?.focus()
}
function showConfirmation(): void {
  if (document.getElementById('wrail')?.classList.contains('min')) document.getElementById('rail-min')?.click()
  document.querySelector<HTMLButtonElement>('[data-rail="gate"]')?.click()
  close()
  const card = document.querySelector<HTMLElement>('#rail-gate-list .rail-gate-card:not(.decided) .gate-card:not(.done), #rail-gate-list .rail-gate-card:not(.decided)')
  const target = card?.querySelector<HTMLElement>('input, select, textarea, button') || document.querySelector<HTMLElement>('[data-rail="gate"]')
  target?.focus()
}
function displayState(value: AgentState): string { return labels[value] }
function clock(at: number): string { return new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }) }
function onDocPointer(event: PointerEvent): void {
  if (event.target instanceof Node && !root.value?.contains(event.target)) close()
}
watch(currentId, () => close(), { flush: 'sync' })
watch(() => currentTask()?.threadId, () => { if (mounted) void syncClock(true) })
/* 开始跑才启动同步与本地滴答；跑完立即停掉，避免空闲时反复打后端 */
watch(busy, value => {
  if (!mounted) return
  if (value) {
    startTicker()
    void syncClock()
  } else {
    if (clockTimer) { clearTimeout(clockTimer); clockTimer = undefined }
    stopTicker()
    /* 收尾时补一次，把最终用时对齐后端 */
    void syncClock()
  }
}, { flush: 'post' })
/* 页面切回来且仍在跑时补一次 */
watch(() => document.hidden, hidden => { if (mounted && !hidden && busy.value) void syncClock() })
onMounted(() => {
  mounted = true
  if (busy.value) startTicker()
  void syncClock(true)
  document.addEventListener('pointerdown', onDocPointer, true)
})
onBeforeUnmount(() => {
  mounted = false; clockGeneration++
  if (clockTimer) clearTimeout(clockTimer)
  stopTicker()
  document.removeEventListener('pointerdown', onDocPointer, true)
})
</script>

<style scoped lang="scss">
.agent-state{position:relative;display:flex;align-items:center;gap:12px;flex:0 1 auto;min-width:0;--as-accent:var(--c-primary-ink);--as-soft:var(--c-primary-soft)}
.as-clock{display:flex;align-items:center;gap:6px;color:var(--c-muted);font-size:12px;white-space:nowrap;transition:color .2s;animation:as-appear .2s ease}.as-clock svg{width:14px;height:14px}.as-clock time{font-variant-numeric:tabular-nums}.as-connection{font-size:11px;font-weight:600}.as-clock.disconnected{color:var(--c-error)}@keyframes as-appear{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}
.state-waiting{--as-accent:var(--c-warn-ink);--as-soft:var(--c-warn-soft)}
.state-failed{--as-accent:var(--c-error);--as-soft:var(--c-error-soft)}
.state-idle{--as-accent:var(--c-muted);--as-soft:var(--c-bg)}
.as-chip{display:flex;align-items:center;gap:8px;max-width:300px;height:34px;padding:0 12px;border:1px solid var(--c-line);border-radius:999px;background:var(--c-surface);color:var(--as-accent);font:inherit;font-size:12px;white-space:nowrap;cursor:pointer;transition:background .2s,border-color .2s,box-shadow .2s,transform .2s}
.as-chip:hover,.as-chip.open{background:var(--as-soft);border-color:var(--c-line-strong);box-shadow:var(--shadow-sm)}
.as-chip:hover{transform:translateY(-1px)}.as-chip:active{transform:scale(.98)}
button:focus-visible,summary:focus-visible{outline:2px solid var(--c-primary);outline-offset:3px}
button svg{width:14px;height:14px;flex-shrink:0}.as-icon{width:16px;height:16px;flex-shrink:0}
.as-chip-text{overflow:hidden;text-overflow:ellipsis}.as-subject{color:var(--c-ink);font-weight:600}.as-separator{color:var(--c-line-strong);padding:0 2px}
.as-count{padding:1px 5px;border-radius:6px;background:var(--as-soft)}
.as-caret{width:12px;transition:transform .22s}.as-caret.rotated{transform:rotate(180deg)}
.spinning{animation:as-spin 1.2s linear infinite}@keyframes as-spin{to{transform:rotate(360deg)}}
.as-panel{position:absolute;top:calc(100% + 12px);right:0;z-index:70;width:350px;max-width:calc(100vw - 24px);max-height:min(75dvh,600px);overflow:auto;padding:18px;border:1px solid var(--c-line);border-radius:16px;background:var(--c-surface);box-shadow:var(--shadow-md),0 14px 40px color-mix(in srgb,var(--c-ink) 10%,transparent);color:var(--c-ink);text-align:left;transform-origin:top right}
.as-heading{display:flex;align-items:center;justify-content:space-between;color:var(--c-muted);font-size:11px;letter-spacing:.08em}
.as-icon-button{display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:7px;color:var(--c-muted);transition:background .2s,transform .2s}.as-icon-button:hover{background:var(--c-bg);transform:scale(1.05)}
.as-current{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px}.as-current h3{font-size:16px;font-weight:600;line-height:1.5;overflow-wrap:anywhere}.as-state-label{flex-shrink:0;padding:3px 8px;border-radius:6px;background:var(--as-soft);color:var(--as-accent);font-size:11px}
.as-detail{margin:10px 0 14px;color:var(--c-ink-2);font-size:12px;line-height:1.8;overflow-wrap:anywhere}
.as-action{display:flex;align-items:center;justify-content:space-between;width:100%;padding:10px 12px;margin-bottom:16px;border-radius:9px;background:var(--c-primary);color:var(--c-surface);font-size:12px;transition:background .2s,transform .2s}.as-action:hover{background:var(--c-primary-ink)}.as-action:active{transform:scale(.98)}
.as-history{border-top:1px solid var(--c-line);padding-top:14px}.as-history h4{font-weight:500;font-size:11px;color:var(--c-muted);margin-bottom:12px}
.as-timeline{list-style:none;margin:0;padding:0}.as-history-row{position:relative;display:flex;align-items:flex-start;gap:10px;padding:0 0 15px;font-size:12px}
.as-history-row:not(:last-child)::before{content:'';position:absolute;left:7px;top:20px;bottom:3px;width:1px;background:var(--c-line)}
.as-history-icon{width:16px;height:16px;margin-top:2px;flex-shrink:0;color:var(--c-muted)}.as-history-row>div{min-width:0;flex:1}.as-history-row b{font-weight:500;line-height:1.7}.as-history-row p{margin-top:3px;color:var(--c-muted);font-size:11px;line-height:1.6;overflow-wrap:anywhere}.as-history-row time{font-size:10px;color:var(--c-muted);padding-top:3px;white-space:nowrap;font-variant-numeric:tabular-nums}
.as-runs{border-top:1px solid var(--c-line);padding-top:10px}.as-runs summary{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--c-muted);cursor:pointer;list-style:none;padding:4px 0}.as-runs summary::-webkit-details-marker{display:none}.as-runs summary svg{width:12px;height:12px;margin-left:auto;transition:transform .2s}.as-runs[open] summary svg{transform:rotate(180deg)}
.as-run{padding:10px 0;border-bottom:1px solid var(--c-line)}.as-run:last-child{border:0}.as-run-top{display:flex;align-items:center;gap:8px;font-size:11px}.as-run-top b{font-weight:500;flex:1}.as-run-top span{color:var(--c-muted)}.as-run p{margin-top:5px;font-size:11px;color:var(--c-muted);line-height:1.7;overflow-wrap:anywhere}
.as-cancel{padding:2px 7px;border:1px solid var(--c-line);border-radius:6px;color:var(--c-error);transition:background .2s,transform .2s}.as-cancel:hover{background:var(--c-error-soft)}.as-cancel:active{transform:scale(.96)}.as-cancel:disabled{opacity:.6;cursor:wait}
.as-empty,.as-foot{font-size:11px;color:var(--c-muted);line-height:1.7}.as-empty{padding:14px 0}.as-foot{margin-top:12px;font-size:10px}.as-error{margin-top:10px;color:var(--c-error);font-size:12px}
.as-pop-enter-active,.as-pop-leave-active{transition:opacity .2s ease,transform .2s ease}.as-pop-enter-from,.as-pop-leave-to{opacity:0;transform:translateY(-6px) scale(.97)}
.as-row-enter-active,.as-row-leave-active,.as-row-move{transition:opacity .2s,transform .2s}.as-row-enter-from,.as-row-leave-to{opacity:0;transform:translateY(-4px)}
@supports(interpolate-size:allow-keywords){.as-runs{interpolate-size:allow-keywords}.as-runs::details-content{block-size:0;opacity:0;overflow:clip;transition:block-size .2s,opacity .2s,content-visibility .2s allow-discrete}.as-runs[open]::details-content{block-size:auto;opacity:1}}
@media(max-width:600px){.agent-state{gap:6px}.as-connection{display:none}.as-chip{max-width:180px;padding:0 9px}.as-panel{position:fixed;top:130px;right:12px;width:350px;max-height:calc(100dvh - 150px)}}
@media(prefers-reduced-motion:reduce){.agent-state *,.agent-state *::details-content{animation:none!important;transition:none!important}}
</style>
