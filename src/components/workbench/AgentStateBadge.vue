<template>
  <div ref="root" class="agent-state">
    <button
      type="button"
      class="as-chip"
      :class="[`state-${state}`, { live: isActive, open }]"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :title="detail ? `${label} · ${detail}` : label"
      @click.stop="open = !open"
    >
      <span class="as-dot" aria-hidden="true"><i /></span>
      <span class="as-text">
        <b>{{ label }}</b>
        <span v-if="isActive && elapsed" class="as-time">{{ elapsed }}</span>
      </span>
      <span class="as-live" v-if="activeCount > 1">{{ activeCount }} 路</span>
      <svg class="as-caret" width="11" height="11" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"
        aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>

    <transition name="as-pop">
      <div v-if="open" class="as-panel" role="dialog" aria-label="智能体工作状态监控" @click.stop>
        <header class="as-head">
          <div>
            <div class="as-title">智能体工作状态</div>
            <div class="as-sub">由分析 / 动画 / 代码三条通道的事件流实时推导</div>
          </div>
          <span class="as-overall" :class="`state-${state}`">{{ label }}</span>
        </header>

        <p v-if="detail" class="as-detail">{{ detail }}</p>

        <div v-if="rows.length" class="as-runs">
          <div v-for="r in rows" :key="r.id" class="as-run" :class="`state-${r.state}`">
            <span class="as-run-dot" aria-hidden="true" />
            <div class="as-run-main">
              <div class="as-run-top">
                <b>{{ r.label }}</b>
                <span class="as-run-state">{{ stateLabel(r.state) }}</span>
                <template v-if="isRunActive(r)">
                  <span class="as-run-time">{{ runElapsed(r) }}</span>
                  <button
                    v-if="canCancelAgentRun(r)"
                    type="button"
                    class="as-cancel"
                    @click="onCancel(r, $event)"
                  >取消</button>
                </template>
              </div>
              <div class="as-run-detail">{{ r.detail }}</div>
              <div v-if="metaOf(r)" class="as-run-meta">{{ metaOf(r) }}</div>
            </div>
          </div>
        </div>
        <div v-else class="as-empty">还没有智能体运行记录。开题或发一句话后，这里会实时显示它在做什么。</div>

        <div v-if="recent.length" class="as-history">
          <div class="as-history-title">最近状态变化</div>
          <div v-for="(h, i) in recent" :key="`${h.at}-${i}`" class="as-history-row">
            <span class="as-h-time">{{ clock(h.at) }}</span>
            <span class="as-h-name" :title="h.label">{{ h.label }}</span>
            <span class="as-h-move">
              <em :class="`state-${h.from}`">{{ stateLabel(h.from) }}</em>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
              <em :class="`state-${h.to}`">{{ stateLabel(h.to) }}</em>
            </span>
          </div>
        </div>

        <footer class="as-foot">
          <span>取消会同时中断后端这一轮，已落盘的产物保留</span>
        </footer>
      </div>
    </transition>
  </div>
</template>

<script setup lang="ts">
/**
 * 工作台顶栏的智能体状态徽标（2026-10-25）
 *
 * 只读 `stores/workbenchAgent` 的聚合快照：
 *   · 徽标常显当前主状态 + 已用时，鼠标悬停/点击可展开监控面板；
 *   · 面板按通道列出全部运行记录（含刚结束的），可对活动通道单独取消；
 *   · 时间每秒自走，状态本身由 store 的 reactive 驱动，不需要轮询接口。
 *
 * 这一轮挂在工作台顶栏（#/work）的 `.wtop` 里；样式自成一体（scoped），
 * 不依赖 prototype.scss 里那套只对 #view-work 生效的选择器。
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

import {
  agentHistory,
  agentMonitor,
  agentRuns,
  AGENT_STATE_LABEL,
  canCancelAgentRun,
  cancelAgentRun,
  isActiveAgentState,
  stateLabel,
  type AgentRunView,
  type AgentState,
} from '@/stores/workbenchAgent'

const open = ref(false)
const root = ref<HTMLElement | null>(null)
const now = ref(Date.now())
let tick = 0

const state = computed<AgentState>(() => agentMonitor.state)
const label = computed(() => AGENT_STATE_LABEL[agentMonitor.state])
const detail = computed(() => agentMonitor.detail)
const isActive = computed(() => isActiveAgentState(agentMonitor.state))
const elapsed = computed(() => formatElapsed(now.value - agentMonitor.startedAt))
const activeCount = computed(() => agentRuns.filter((r) => isActiveAgentState(r.state)).length)

/** 活动通道排前面，其次按最近更新排 */
const rows = computed(() =>
  [...agentRuns].sort((a, b) => {
    const aa = isActiveAgentState(a.state) ? 1 : 0
    const bb = isActiveAgentState(b.state) ? 1 : 0
    return bb - aa || b.updatedAt - a.updatedAt
  }),
)
const recent = computed(() => agentHistory.slice(-6).reverse())

function isRunActive(r: AgentRunView): boolean {
  return isActiveAgentState(r.state)
}

function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return ''
  const total = Math.floor(ms / 1000)
  if (total < 60) return `${total}s`
  const m = Math.floor(total / 60)
  const s = total % 60
  if (m < 60) return `${m}m${String(s).padStart(2, '0')}s`
  const h = Math.floor(m / 60)
  return `${h}h${String(m % 60).padStart(2, '0')}m`
}

function runElapsed(r: AgentRunView): string {
  return r.startedAt ? formatElapsed(now.value - r.startedAt) : ''
}

function metaOf(r: AgentRunView): string {
  const bits: string[] = []
  if (r.think) bits.push(`思考 ${r.think} 段`)
  if (r.tools) bits.push(`工具 ${r.tools} 次`)
  if (r.lastTool) bits.push(`最近：${r.lastTool}`)
  if (r.textLength) bits.push(`输出 ${r.textLength} 字`)
  return bits.join(' · ')
}

function clock(at: number): string {
  const d = new Date(at)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

async function onCancel(r: AgentRunView, ev: MouseEvent): Promise<void> {
  ev.stopPropagation()
  await cancelAgentRun(r.id)
}

function onDocPointer(ev: PointerEvent): void {
  if (!open.value) return
  const node = root.value
  if (node && ev.target instanceof Node && node.contains(ev.target)) return
  open.value = false
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === 'Escape') open.value = false
}

onMounted(() => {
  tick = window.setInterval(() => {
    now.value = Date.now()
  }, 1000)
  document.addEventListener('pointerdown', onDocPointer, true)
  document.addEventListener('keydown', onKey)
})

onBeforeUnmount(() => {
  window.clearInterval(tick)
  document.removeEventListener('pointerdown', onDocPointer, true)
  document.removeEventListener('keydown', onKey)
})
</script>

<style scoped lang="scss">
.agent-state {
  position: relative;
  flex-shrink: 0;

  --as-idle: #8fa6ad;
  --as-connecting: #1e6fa8;
  --as-thinking: #12a594;
  --as-waiting: #d9901c;
  --as-background: #5b6ee0;
  --as-completed: #2ba471;
  --as-failed: #d95c45;
  --as-cancelling: #c0392b;
  --as-recovering: #17a2c4;
}

.as-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--line, #dcedee);
  border-radius: 999px;
  background: #fff;
  color: var(--ink-2, #3d6570);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition: border-color .18s ease, box-shadow .18s ease, background .18s ease;

  &:hover,
  &.open {
    background: var(--blue-50, #effaf8);
    border-color: var(--blue-200, #b8e8e2);
    box-shadow: 0 2px 8px rgba(11, 110, 104, .08);
  }

  &:focus-visible {
    outline: 2px solid var(--blue-500, #2ec4b0);
    outline-offset: 2px;
  }
}

.as-text {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  white-space: nowrap;

  b {
    font-size: 12px;
    font-weight: 700;
    color: var(--ink, #0b2e36);
  }
}

.as-time {
  color: var(--ink-3, #7c99a1);
  font-variant-numeric: tabular-nums;
  font-size: 11px;
}

.as-live {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--blue-100, #dff4f1);
  color: var(--blue-700, #12a594);
  font-size: 10.5px;
  font-weight: 700;
}

.as-caret {
  color: var(--ink-4, #a9bec2);
  transition: transform .18s ease;
}

.as-chip.open .as-caret {
  transform: rotate(180deg);
}

/* ── 状态点 ─────────────────────────────────────────────────────────── */

.as-dot {
  position: relative;
  display: inline-flex;
  width: 8px;
  height: 8px;
  flex: 0 0 auto;

  i {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--as-idle);
  }
}

.as-chip.state-connecting .as-dot i { background: var(--as-connecting); }
.as-chip.state-thinking .as-dot i { background: var(--as-thinking); }
.as-chip.state-waiting .as-dot i { background: var(--as-waiting); }
.as-chip.state-background .as-dot i { background: var(--as-background); }
.as-chip.state-completed .as-dot i { background: var(--as-completed); }
.as-chip.state-failed .as-dot i { background: var(--as-failed); }
.as-chip.state-cancelling .as-dot i { background: var(--as-cancelling); }
.as-chip.state-recovering .as-dot i { background: var(--as-recovering); }

.as-chip.live .as-dot::after {
  content: "";
  position: absolute;
  inset: -3px;
  border-radius: 50%;
  border: 1.5px solid currentColor;
  color: var(--as-thinking);
  animation: asRing 1.8s ease-out infinite;
  opacity: .5;
}

.as-chip.state-connecting .as-dot::after { color: var(--as-connecting); }
.as-chip.state-waiting .as-dot::after { color: var(--as-waiting); }
.as-chip.state-background .as-dot::after { color: var(--as-background); }
.as-chip.state-cancelling .as-dot::after { color: var(--as-cancelling); }
.as-chip.state-recovering .as-dot::after { color: var(--as-recovering); }

@keyframes asRing {
  0% { transform: scale(.7); opacity: .65; }
  100% { transform: scale(1.9); opacity: 0; }
}

/* ── 面板 ───────────────────────────────────────────────────────────── */

.as-panel {
  position: absolute;
  top: calc(100% + 9px);
  right: 0;
  z-index: 70;
  width: 350px;
  max-width: min(350px, calc(100vw - 32px));
  max-height: min(70vh, 560px);
  overflow: auto;
  padding: 14px 15px 12px;
  border: 1px solid var(--line, #dcedee);
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 18px 48px rgba(11, 46, 54, .16), 0 2px 10px rgba(11, 46, 54, .06);
  text-align: left;
}

.as-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;

  .as-title {
    color: var(--ink, #0b2e36);
    font-size: 13.5px;
    font-weight: 800;
    letter-spacing: .2px;
  }

  .as-sub {
    margin-top: 2px;
    color: var(--ink-3, #7c99a1);
    font-size: 11px;
  }
}

.as-overall {
  flex: 0 0 auto;
  padding: 3px 9px;
  border-radius: 999px;
  background: #f1f5f6;
  color: var(--ink-2, #3d6570);
  font-size: 11.5px;
  font-weight: 700;

  &.state-connecting { color: var(--as-connecting); background: rgba(30, 111, 168, .1); }
  &.state-thinking { color: var(--as-thinking); background: rgba(18, 165, 148, .12); }
  &.state-waiting { color: var(--as-waiting); background: rgba(217, 144, 28, .12); }
  &.state-background { color: var(--as-background); background: rgba(91, 110, 224, .12); }
  &.state-completed { color: var(--as-completed); background: rgba(43, 164, 113, .12); }
  &.state-failed { color: var(--as-failed); background: rgba(217, 92, 69, .12); }
  &.state-cancelling { color: var(--as-cancelling); background: rgba(192, 57, 43, .1); }
  &.state-recovering { color: var(--as-recovering); background: rgba(23, 162, 196, .12); }
}

.as-detail {
  margin: 10px 0 0;
  padding: 8px 10px;
  border-radius: 9px;
  background: var(--blue-50, #effaf8);
  color: var(--ink-2, #3d6570);
  font-size: 12px;
  line-height: 1.6;
}

.as-runs {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.as-run {
  display: flex;
  gap: 9px;
  padding: 9px 10px;
  border: 1px solid var(--line-2, #eaf5f5);
  border-radius: 10px;
  background: #fcfefe;

  &.state-failed { border-color: rgba(217, 92, 69, .22); background: rgba(217, 92, 69, .03); }
  &.state-waiting { border-color: rgba(217, 144, 28, .25); background: rgba(217, 144, 28, .04); }
  &.state-completed { border-color: rgba(43, 164, 113, .2); }
}

.as-run-dot {
  flex: 0 0 auto;
  width: 7px;
  height: 7px;
  margin-top: 5px;
  border-radius: 50%;
  background: var(--as-idle);
}

.as-run.state-connecting .as-run-dot { background: var(--as-connecting); }
.as-run.state-thinking .as-run-dot { background: var(--as-thinking); }
.as-run.state-waiting .as-run-dot { background: var(--as-waiting); }
.as-run.state-background .as-run-dot { background: var(--as-background); }
.as-run.state-completed .as-run-dot { background: var(--as-completed); }
.as-run.state-failed .as-run-dot { background: var(--as-failed); }
.as-run.state-cancelling .as-run-dot { background: var(--as-cancelling); }
.as-run.state-recovering .as-run-dot { background: var(--as-recovering); }

.as-run-main {
  flex: 1 1 auto;
  min-width: 0;
}

.as-run-top {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;

  b {
    overflow: hidden;
    color: var(--ink, #0b2e36);
    font-size: 12.5px;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.as-run-state {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 999px;
  background: #f1f5f6;
  color: var(--ink-2, #3d6570);
  font-size: 10.5px;
  font-weight: 700;
}

.as-run.state-connecting .as-run-state { color: var(--as-connecting); background: rgba(30, 111, 168, .1); }
.as-run.state-thinking .as-run-state { color: var(--as-thinking); background: rgba(18, 165, 148, .12); }
.as-run.state-waiting .as-run-state { color: var(--as-waiting); background: rgba(217, 144, 28, .12); }
.as-run.state-background .as-run-state { color: var(--as-background); background: rgba(91, 110, 224, .12); }
.as-run.state-completed .as-run-state { color: var(--as-completed); background: rgba(43, 164, 113, .12); }
.as-run.state-failed .as-run-state { color: var(--as-failed); background: rgba(217, 92, 69, .12); }
.as-run.state-cancelling .as-run-state { color: var(--as-cancelling); background: rgba(192, 57, 43, .1); }
.as-run.state-recovering .as-run-state { color: var(--as-recovering); background: rgba(23, 162, 196, .12); }

.as-run-time {
  flex: 0 0 auto;
  color: var(--ink-3, #7c99a1);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.as-cancel {
  flex: 0 0 auto;
  margin-left: auto;
  padding: 2px 8px;
  border: 1px solid rgba(192, 57, 43, .3);
  border-radius: 999px;
  background: #fff;
  color: var(--as-cancelling);
  font-size: 11px;
  line-height: 16px;
  cursor: pointer;
  transition: background .15s ease, border-color .15s ease;

  &:hover {
    background: rgba(192, 57, 43, .07);
    border-color: rgba(192, 57, 43, .55);
  }
}

.as-run-detail {
  margin-top: 4px;
  color: var(--ink-2, #3d6570);
  font-size: 11.5px;
  line-height: 1.55;
  word-break: break-word;
}

.as-run-meta {
  margin-top: 3px;
  color: var(--ink-3, #7c99a1);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.as-empty {
  margin-top: 12px;
  padding: 12px 10px;
  border: 1px dashed var(--line, #dcedee);
  border-radius: 10px;
  color: var(--ink-3, #7c99a1);
  font-size: 11.5px;
  line-height: 1.65;
}

.as-history {
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px solid var(--line-2, #eaf5f5);
}

.as-history-title {
  margin-bottom: 6px;
  color: var(--ink-3, #7c99a1);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: .4px;
}

.as-history-row {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 3px 0;
  color: var(--ink-3, #7c99a1);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}

.as-h-time {
  flex: 0 0 auto;
}

.as-h-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--ink-2, #3d6570);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.as-h-move {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;

  em {
    font-style: normal;
    font-weight: 700;
  }
}

.as-h-move .state-connecting { color: var(--as-connecting); }
.as-h-move .state-thinking { color: var(--as-thinking); }
.as-h-move .state-waiting { color: var(--as-waiting); }
.as-h-move .state-background { color: var(--as-background); }
.as-h-move .state-completed { color: var(--as-completed); }
.as-h-move .state-failed { color: var(--as-failed); }
.as-h-move .state-cancelling { color: var(--as-cancelling); }
.as-h-move .state-recovering { color: var(--as-recovering); }
.as-h-move .state-idle { color: var(--as-idle); }

.as-foot {
  margin-top: 10px;
  color: var(--ink-4, #a9bec2);
  font-size: 10.5px;
  line-height: 1.5;
}

/* ── 过渡与响应式 ───────────────────────────────────────────────────── */

.as-pop-enter-active,
.as-pop-leave-active {
  transition: opacity .16s ease, transform .16s ease;
}

.as-pop-enter-from,
.as-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(.985);
}

@media (max-width: 1180px) {
  /* 徽标始终贴在工作台顶栏右侧：面板继续以右缘对齐，改左对齐会直接溢出视口 */
  .as-text {
    b { font-size: 11.5px; }
  }

  .as-time {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .as-chip,
  .as-caret,
  .as-cancel,
  .as-pop-enter-active,
  .as-pop-leave-active {
    transition: none;
  }

  .as-chip.live .as-dot::after {
    animation: none;
  }
}
</style>