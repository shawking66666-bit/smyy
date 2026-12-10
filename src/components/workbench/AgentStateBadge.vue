<template>
  <div ref="root" class="agent-state" :class="['state-' + state, { 'sync-error': syncError }]" @keydown.esc.stop="close(true)">
    <span class="as-clock" :class="{ disconnected: syncError || connection === '同步异常' }" :title="clockDetail" role="status">
      <Clock /><time>{{ elapsedText }}</time><span v-if="syncError || connection === '同步异常'" class="as-connection">同步异常</span>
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
        <div v-if="state === 'waiting' || state === 'failed' || syncError" class="as-actions">
          <button v-if="state === 'waiting'" type="button" class="as-action" @click="showConfirmation"><span>查看待确认项</span><Right /></button>
          <button v-if="state === 'failed' || syncError" type="button" class="as-action" @click="manualSync"><span>重新同步</span><Refresh /></button>
          <button v-if="state === 'failed'" type="button" class="as-action secondary" @click="dismissError"><span>忽略提示</span></button>
        </div>
        <footer class="as-foot">{{ clockDetail }}</footer>
      </section>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ArrowDown, CircleCheck, Clock, Close, Document, Loading, Refresh, Right, VideoPause, Warning } from '@element-plus/icons-vue'
import {
  agentDismissTerminal, agentMonitor, agentRuns, isActiveAgentState, type AgentState,
} from '@/stores/workbenchAgent'
import { currentId, currentTask, refreshTaskExecution, taskExecutions } from '@/stores/tasks'
import { AGENT_ID } from '@/config'
import { fetchSessionClockDetailed, formatSessionElapsed } from '@/api/sessionClock'
import { isTaskPhaseLabel } from '@/utils/analysis/taskPhase'

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const panelId = 'agent-activity-' + useId()
const labels: Record<AgentState, string> = {
  idle: '等待指令', connecting: '连接中', thinking: '正在处理', waiting: '等待确认',
  background: '后台运行', completed: '本轮结束', failed: '运行失败', cancelling: '正在取消', recovering: '正在同步',
  paused: '已暂停',
}
const mainRun = computed(() => agentRuns.find(r => r.id === agentMonitor.activeId))
const execution = computed(() => taskExecutions.value[currentId.value])
const state = computed<AgentState>(() => {
  if (mainRun.value) return agentMonitor.state
  if (execution.value?.status === 'waiting') return 'waiting'
  if (execution.value?.status === 'running') return 'background'
  if (execution.value?.status === 'stopping') return 'cancelling'
  if (currentTask()?.paused) return 'paused'
  return 'idle'
})
const label = computed(() => {
  if (syncError.value && (!mainRun.value || !isActiveAgentState(mainRun.value.state)) && state.value !== 'failed') return '连接异常'
  if (!mainRun.value && currentTask()?.paused) return labels.paused
  if (!mainRun.value && (!execution.value || execution.value.status === 'unknown')) return '状态待同步'
  if (!mainRun.value && execution.value?.status === 'stopped') return '已停止'
  return displayState(state.value)
})
/* 步骤名只表示任务阶段：对话追问/重连等通用通道名不顶替当前任务阶段。 */
const subject = computed(() => {
  if (mainRun.value && isActiveAgentState(agentMonitor.state)) {
    if (mainRun.value.channel === 'chat' && !isTaskPhaseLabel(mainRun.value.label)) {
      return currentTask()?.commandPhase || '题目分析'
    }
    return mainRun.value.label || currentTask()?.commandPhase || '题目分析'
  }
  return currentTask()?.commandPhase || '题目分析'
})
const elapsed = ref<number | null>(null)
const runStartSeq = ref<number | null>(null)
/* 本地滴答：运行中秒级推进显示，不必为了刷新秒数反复打后端 */
const clockNow = ref(Date.now())
const connection = ref('待同步')
const syncedAt = ref(0)
const syncFailCount = ref(0)
const syncError = ref(false)
/* 只有真正在跑时才向后端要时间；空闲/结束后不再轮询 */
const BUSY_STATES: AgentState[] = ['connecting', 'thinking', 'background', 'waiting', 'recovering', 'cancelling']
const busy = computed(() => BUSY_STATES.includes(state.value))
const usingLocalClock = computed(() => elapsed.value === null && busy.value && agentMonitor.startedAt > 0)
const elapsedMs = computed<number | null>(() => {
  if (elapsed.value !== null) {
    const extra = busy.value && syncedAt.value ? Math.max(0, clockNow.value - syncedAt.value) : 0
    return elapsed.value + extra
  }
  if (busy.value && agentMonitor.startedAt > 0) {
    return Math.max(0, clockNow.value - agentMonitor.startedAt)
  }
  return null
})
const elapsedText = computed(() => formatSessionElapsed(elapsedMs.value))
const clockDetail = computed(() => {
  if (syncError.value || connection.value === '同步异常') return '同步异常 · 点击上方重新同步'
  if (usingLocalClock.value) return '本地计时中 · 等待服务端校准'
  if (!currentTask()?.threadId) return '尚未开始本轮任务'
  const time = syncedAt.value ? new Date(syncedAt.value).toLocaleTimeString('zh-CN', { hour12: false }) : ''
  if (busy.value) return time ? `运行中自动同步 · ${time}` : '运行中 · 正在同步计时'
  return time ? `已同步 · ${time}` : '等待服务端同步'
})
const SYNC_MS = 15_000
const IDLE_SYNC_MS = 30_000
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
  if (reset) {
    elapsed.value = null
    runStartSeq.value = null
    syncedAt.value = 0
    syncFailCount.value = 0
    syncError.value = false
    connection.value = '待同步'
  }
  const thread = currentTask()?.threadId
  if (!thread) { connection.value = '尚未开始'; return }
  try {
    const snapshot = await fetchSessionClockDetailed(AGENT_ID, thread)
    if (!mounted || generation !== clockGeneration) return
    const nowMs = Date.now()
    const currentDisplayed = elapsed.value !== null
      ? elapsed.value + (busy.value && syncedAt.value ? Math.max(0, nowMs - syncedAt.value) : 0)
      : null
    const sameRun = snapshot.runStartSeq !== null && snapshot.runStartSeq === runStartSeq.value
    const clampBackward = busy.value && sameRun && snapshot.elapsedMs !== null && currentDisplayed !== null
      && snapshot.elapsedMs < currentDisplayed && (currentDisplayed - snapshot.elapsedMs) <= 5000
    elapsed.value = clampBackward ? currentDisplayed : snapshot.elapsedMs
    runStartSeq.value = snapshot.runStartSeq
    syncedAt.value = nowMs
    syncFailCount.value = 0
    syncError.value = false
    connection.value = snapshot.elapsedMs === null ? '计时待同步' : '计时已同步'
    if (snapshot.busy === false && execution.value?.status === 'running' && currentId.value) {
      void refreshTaskExecution(currentId.value)
    } else if (snapshot.busy === true && !busy.value && currentId.value) {
      void refreshTaskExecution(currentId.value)
    }
  } catch {
    if (!mounted || generation !== clockGeneration) return
    syncFailCount.value += 1
    if (syncFailCount.value >= 2) syncError.value = true
    connection.value = '同步异常'
  }
  const hidden = typeof document !== 'undefined' && document.hidden
  if (mounted && generation === clockGeneration && !hidden) {
    if (busy.value) {
      clockTimer = setTimeout(() => void syncClock(), SYNC_MS)
    } else if (!currentTask()?.paused && currentTask()?.threadId) {
      clockTimer = setTimeout(() => void syncClock(), IDLE_SYNC_MS)
    }
  }
}
const detail = computed(() => {
  if (agentMonitor.detail) return agentMonitor.detail
  if (syncError.value) return '暂时无法获取最新状态，请检查网络或点击下方重新同步'
  if (state.value === 'paused' || currentTask()?.paused) return '当前任务已暂停，你可以在对话区继续提问或推进任务'
  if (label.value === '状态待同步') return '正在等待当前会话的运行状态'
  return '可以在对话区继续提问或推进任务'
})
const spinning = computed(() => ['connecting', 'thinking', 'background', 'recovering', 'cancelling'].includes(state.value))
const statusIcon = computed(() => {
  if (state.value === 'failed' || (syncError.value && !spinning.value)) return Warning
  if (state.value === 'paused') return VideoPause
  if (spinning.value) return Loading
  if (state.value === 'waiting') return Clock
  if (state.value === 'completed') return CircleCheck
  return Document
})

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
function manualSync(): void {
  if (currentId.value) void refreshTaskExecution(currentId.value)
  void syncClock()
}
function dismissError(): void {
  agentDismissTerminal()
  close(true)
}
function displayState(value: AgentState): string { return labels[value] }
function onDocPointer(event: PointerEvent): void {
  if (event.target instanceof Node && !root.value?.contains(event.target)) close()
}
function onVisibilityChange(): void {
  if (!mounted || document.hidden) return
  if (busy.value || syncError.value) void syncClock()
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
onMounted(() => {
  mounted = true
  if (busy.value) startTicker()
  void syncClock(true)
  document.addEventListener('pointerdown', onDocPointer, true)
  document.addEventListener('visibilitychange', onVisibilityChange)
})
onBeforeUnmount(() => {
  mounted = false; clockGeneration++
  if (clockTimer) clearTimeout(clockTimer)
  stopTicker()
  document.removeEventListener('pointerdown', onDocPointer, true)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

<style scoped lang="scss">
.agent-state{position:relative;display:flex;align-items:center;gap:10px;flex:0 1 auto;min-width:0;--as-accent:var(--c-primary-ink);--as-soft:var(--c-primary-soft)}
.as-clock{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;background:var(--c-bg);border:1px solid var(--c-line-soft,#eaf5f4);color:var(--c-muted);font-size:12px;white-space:nowrap;transition:color .2s,border-color .2s;animation:as-appear .2s ease}.as-clock svg{width:14px;height:14px}.as-clock time{font-variant-numeric:tabular-nums}.as-connection{font-size:11px;font-weight:600}.as-clock.disconnected{color:var(--c-error);background:var(--c-error-soft);border-color:color-mix(in srgb,var(--c-error) 30%,transparent)}@keyframes as-appear{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}
.state-waiting{--as-accent:var(--c-warn-ink);--as-soft:var(--c-warn-soft)}
.state-paused{--as-accent:var(--c-ink-2);--as-soft:var(--c-bg)}
.state-failed,.sync-error{--as-accent:var(--c-error);--as-soft:var(--c-error-soft)}
.state-idle{--as-accent:var(--c-muted);--as-soft:var(--c-bg)}
.as-chip{display:flex;align-items:center;gap:8px;max-width:300px;height:34px;padding:0 13px;border:1px solid var(--c-line);border-radius:999px;background:var(--c-surface);color:var(--as-accent);font:inherit;font-size:12px;white-space:nowrap;cursor:pointer;box-shadow:var(--shadow-card);transition:background .2s,border-color .2s,box-shadow .2s,transform .2s}
.sync-error .as-chip,.state-failed .as-chip{border-color:color-mix(in srgb,var(--c-error) 45%,var(--c-line))}
.as-chip:hover,.as-chip.open{background:var(--as-soft);border-color:var(--c-line-strong);box-shadow:var(--shadow-sm)}
.as-chip:hover{transform:translateY(-1px)}.as-chip:active{transform:scale(.98)}
button:focus-visible{outline:2px solid var(--c-primary);outline-offset:3px}
button svg{width:14px;height:14px;flex-shrink:0}.as-icon{width:16px;height:16px;flex-shrink:0}
.as-chip-text{overflow:hidden;text-overflow:ellipsis}.as-subject{color:var(--c-ink);font-weight:600}
.as-caret{width:12px;transition:transform .22s}.as-caret.rotated{transform:rotate(180deg)}
.spinning{animation:as-spin 1.2s linear infinite}@keyframes as-spin{to{transform:rotate(360deg)}}
.as-panel{position:absolute;top:calc(100% + 12px);right:0;z-index:70;width:350px;max-width:calc(100vw - 24px);max-height:min(75dvh,600px);overflow:auto;padding:18px;border:1px solid var(--c-line);border-radius:var(--radius-lg,18px);background:var(--c-surface);box-shadow:var(--shadow-float),0 14px 40px color-mix(in srgb,var(--c-ink) 10%,transparent);color:var(--c-ink);text-align:left;transform-origin:top right}
.as-heading{display:flex;align-items:center;justify-content:space-between;color:var(--c-muted);font-size:11px;letter-spacing:.08em}
.as-icon-button{display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;color:var(--c-muted);transition:background .2s,transform .2s}.as-icon-button:hover{background:var(--c-bg);transform:scale(1.05)}
.as-current{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:8px}.as-current h3{font-size:16px;font-weight:600;line-height:1.5;overflow-wrap:anywhere}.as-state-label{flex-shrink:0;padding:3px 10px;border-radius:999px;background:var(--as-soft);color:var(--as-accent);font-size:11px;font-weight:700}
.as-detail{margin:10px 0 14px;color:var(--c-ink-2);font-size:12px;line-height:1.8;overflow-wrap:anywhere}
.as-actions{display:flex;gap:8px;margin-bottom:14px}
.as-action{display:flex;align-items:center;justify-content:space-between;flex:1;padding:9px 14px;border-radius:999px;background:var(--c-primary);color:var(--c-surface);font-size:12px;font-weight:600;transition:background .2s,transform .2s}.as-action:hover{background:var(--c-primary-ink)}.as-action:active{transform:scale(.98)}
.as-action.secondary{flex:0 0 auto;justify-content:center;background:var(--c-bg);color:var(--c-ink-2);border:1px solid var(--c-line)}.as-action.secondary:hover{background:var(--c-line)}
.as-foot{font-size:11px;color:var(--c-muted);line-height:1.6}
.as-pop-enter-active,.as-pop-leave-active{transition:opacity .2s ease,transform .2s ease}.as-pop-enter-from,.as-pop-leave-to{opacity:0;transform:translateY(-6px) scale(.97)}
@media(max-width:600px){.agent-state{gap:6px}.as-connection{display:none}.as-chip{max-width:180px;padding:0 9px}.as-panel{position:fixed;top:130px;right:12px;width:350px;max-height:calc(100dvh - 150px)}}
@media(prefers-reduced-motion:reduce){.agent-state *{animation:none!important;transition:none!important}}
</style>
