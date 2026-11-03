<template>
  <div ref="root" class="agent-state" :class="'state-' + state" @keydown.esc.stop="close(true)">
    <button ref="trigger" type="button" class="as-chip" :class="{ open }" :aria-expanded="open"
      :aria-controls="panelId" :title="subject + ' · ' + label" @click="open = !open">
      <component :is="statusIcon" class="as-icon" :class="{ spinning }" aria-hidden="true" />
      <span class="as-chip-text"><span v-if="subject" class="as-subject">{{ subject }}<span class="as-separator"> · </span></span>{{ label }}</span>
      <span v-if="activeCount > 1" class="as-count">{{ activeCount }}</span>
      <ArrowDown class="as-caret" :class="{ rotated: open }" aria-hidden="true" />
    </button>
    <Transition name="as-pop">
      <section v-if="open" :id="panelId" class="as-panel" aria-label="当前任务与最近活动">
        <header class="as-heading"><span>当前任务</span><button type="button" class="as-icon-button" aria-label="关闭任务记录" @click="close(true)"><Close /></button></header>
        <div class="as-current"><h3>{{ subject || '智能体工作状态' }}</h3><span class="as-state-label" role="status">{{ label }}</span></div>
        <p class="as-detail">{{ detail }}</p>
        <button v-if="state === 'waiting'" type="button" class="as-action" @click="showConfirmation"><span>查看待确认项</span><Right /></button>
        <div v-if="recent.length" class="as-history">
          <h4>最近活动</h4>
          <TransitionGroup name="as-row" tag="ol" class="as-timeline">
            <li v-for="h in recent" :key="h.at + '-' + h.id + '-' + h.to" class="as-history-row">
              <component :is="h.to === 'failed' ? Warning : h.to === 'waiting' ? Clock : h.to === 'completed' ? CircleCheck : Document" class="as-history-icon" aria-hidden="true" />
              <div><b>{{ h.label }} · {{ displayState(h.to) }}</b><p>{{ h.detail }}</p></div><time>{{ clock(h.at) }}</time>
            </li>
          </TransitionGroup>
        </div>
        <p v-else class="as-empty">尚无当前任务的活动记录</p>
        <details v-if="rows.length" class="as-runs">
          <summary>运行详情<span>{{ rows.length }}</span><ArrowDown /></summary>
          <div class="as-run-list">
            <div v-for="r in rows" :key="r.id" class="as-run">
              <div class="as-run-top"><b>{{ r.label }}</b><span>{{ displayState(r.state) }}</span>
                <button v-if="canCancelAgentRun(r)" type="button" class="as-cancel" :disabled="cancelling === r.id" @click="onCancel(r)">{{ cancelling === r.id ? '正在取消' : '取消' }}</button>
              </div><p>{{ r.detail }}</p>
            </div>
          </div>
        </details>
        <p v-if="error" class="as-error" role="alert">{{ error }}</p>
        <footer class="as-foot">活动记录反映运行状态 不代表结果已通过审核</footer>
      </section>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { ArrowDown, CircleCheck, Clock, Close, Document, Loading, Right, Warning } from '@element-plus/icons-vue'
import {
  agentHistory, agentMonitor, agentRuns, agentClearHistory, canCancelAgentRun, cancelAgentRun,
  isActiveAgentState, type AgentRunView, type AgentState,
} from '@/stores/workbenchAgent'
import { currentId, currentTask, taskExecutions } from '@/stores/tasks'
import { workbenchProgress } from '@/stores/analysis'

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const panelId = 'agent-activity-' + useId()
const error = ref('')
const cancelling = ref('')
const labels: Record<AgentState, string> = {
  idle: '等待指令', connecting: '连接中', thinking: '正在处理', waiting: '等待确认',
  background: '后台运行', completed: '本轮结束', failed: '运行失败', cancelling: '正在取消', recovering: '正在同步',
}
const phases: Record<string, string> = {
  S0: '题目整备', S1A: '整题分析', S1B: '逐问分析', S2: '分析动画', S3: '解题代码',
  S4: '结果核验', S5A: '论文初稿框架', S5B: '标准化论文', S5: '论文',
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
const subject = computed(() => {
  const phase = workbenchProgress.taskId === currentId.value ? phases[workbenchProgress.phase.toUpperCase()] : ''
  return phase || mainRun.value?.label || ''
})
const detail = computed(() => agentMonitor.detail || (label.value === '状态待同步'
  ? '正在等待当前会话的运行状态' : currentTask()?.paused ? '当前任务已暂停 你可以在任务列表中继续' : '可以在对话区继续提问或推进任务'))
const spinning = computed(() => ['connecting', 'thinking', 'background', 'recovering', 'cancelling'].includes(state.value))
const statusIcon = computed(() => spinning.value ? Loading : state.value === 'waiting' ? Clock : state.value === 'failed' ? Warning : state.value === 'completed' ? CircleCheck : Document)
const activeCount = computed(() => agentRuns.filter(r => isActiveAgentState(r.state)).length)
const rows = computed(() => [...agentRuns].sort((a, b) => Number(isActiveAgentState(b.state)) - Number(isActiveAgentState(a.state)) || b.updatedAt - a.updatedAt))
const recent = computed(() => agentHistory.slice(-4).reverse())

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
async function onCancel(run: AgentRunView): Promise<void> {
  cancelling.value = run.id
  error.value = ''
  try { await cancelAgentRun(run.id) }
  catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
  finally { cancelling.value = '' }
}
function onDocPointer(event: PointerEvent): void {
  if (event.target instanceof Node && !root.value?.contains(event.target)) close()
}
watch(currentId, () => { close(); error.value = ''; agentClearHistory() }, { flush: 'sync' })
onMounted(() => document.addEventListener('pointerdown', onDocPointer, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocPointer, true))
</script>

<style scoped lang="scss">
.agent-state{position:relative;flex:0 1 auto;min-width:0;--as-accent:var(--c-primary-ink);--as-soft:var(--c-primary-soft)}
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
@media(max-width:600px){.as-chip{max-width:180px;padding:0 9px}.as-subject{display:none}.as-panel{position:fixed;top:130px;right:12px;width:350px;max-height:calc(100dvh - 150px)}}
@media(prefers-reduced-motion:reduce){.agent-state *,.agent-state *::details-content{animation:none!important;transition:none!important}}
</style>
