<template>
  <section class="panel chat">
    <div class="p-head">
      <span>对话</span>
      <span class="count">{{ sandbox.messages.length }}</span>
    </div>

    <div ref="scroller" class="p-body">
      <div v-if="!sandbox.messages.length" class="empty-hint">
        在下面描述你要做的事，或直接贴一段代码让智能体运行。
      </div>

      <div v-for="m in sandbox.messages" :key="m.id" class="msg" :class="m.role">
        <div class="who">{{ m.role === 'user' ? '我' : '智能体' }}</div>
        <div class="bubble">{{ m.text || '…' }}</div>
      </div>

      <div v-if="sandbox.state === 'running'" class="msg assistant">
        <div class="who">智能体</div>
        <div class="bubble typing"><i /><i /><i /></div>
      </div>

      <div v-if="sandbox.runError" class="err">{{ sandbox.runError }}</div>
    </div>

    <div class="p-foot">
      <textarea
        v-model="draft"
        class="input"
        rows="3"
        placeholder="例如：把附件 1 读进来，按 144 段做数据清洗"
        @keydown.enter.exact.prevent="submit"
      />
      <div class="actions">
        <span class="tip">Enter 发送 · Shift+Enter 换行</span>
        <button v-if="sandbox.state === 'running'" class="btn" @click="sandbox.stop()">停止</button>
        <button class="btn primary" :disabled="!canSend" @click="submit">发送</button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useProblemSessionStore } from '@/modules/sandbox/stores/problemSession'
import { useSandboxStore } from '@/modules/sandbox/stores/sandbox'

const props = withDefaults(defineProps<{ prefill?: string }>(), { prefill: '' })

const sandbox = useSandboxStore()
const ps = useProblemSessionStore()

/**
 * 输入框内容。
 *
 * 初始值来自 `prefill` —— 从站点对话「进入沙箱运行」过来时，那边会把
 * 「跑哪个文件」写成一句话带过来；用户确认一眼再点发送，比空着框子凭记忆打要好。
 * 只在 prefill 变化时覆盖：用户自己敲的内容不会被抹掉。
 */
const draft = ref(props.prefill)
const scroller = ref<HTMLElement | null>(null)

watch(
  () => props.prefill,
  (v) => {
    if (v) draft.value = v
  },
)

const canSend = computed(() => draft.value.trim().length > 0 && sandbox.state !== 'running')

/** 发消息：**每轮新消息换新 runId**（resume 才复用，见 beginRun / runIdForResume） */
function submit(): void {
  if (!canSend.value) return
  const text = draft.value
  draft.value = ''
  const runId = ps.beginRun(sandbox.problemId)
  void sandbox.send(text, { threadId: sandbox.sessionId, runId })
}

// 新消息滚到底
watch(
  () => [sandbox.messages.length, sandbox.state],
  async () => {
    await nextTick()
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  },
)
</script>

<style scoped lang="scss">
.panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--c-surface);
}

.p-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  border-bottom: 1px solid var(--c-line);
  font-size: 13px;
  font-weight: 600;
  color: var(--c-ink-2);
  flex-shrink: 0;

  .count {
    padding: 0 6px;
    border-radius: 999px;
    background: var(--c-bg);
    color: var(--c-muted);
    font-size: 11px;
    font-weight: 400;
  }
}

.p-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 14px;
}

.msg {
  margin-bottom: 14px;

  .who {
    margin-bottom: 4px;
    color: var(--c-muted);
    font-size: 11px;
  }

  .bubble {
    padding: 8px 12px;
    border-radius: var(--radius);
    font-size: 13px;
    line-height: 1.7;
    white-space: pre-wrap;
    word-break: break-word;
  }

  &.user .bubble {
    background: var(--c-blue);
    color: #fff;
  }

  &.assistant .bubble {
    background: var(--c-bg);
    color: var(--c-ink);
    border: 1px solid var(--c-line);
  }
}

.typing {
  display: flex;
  gap: 4px;
  align-items: center;
  width: fit-content;

  i {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--c-muted);
    animation: blink 1.2s infinite;

    &:nth-child(2) { animation-delay: 0.2s; }
    &:nth-child(3) { animation-delay: 0.4s; }
  }
}

@keyframes blink {
  0%, 100% { opacity: 0.25; }
  50% { opacity: 1; }
}

.err {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  background: var(--c-error-soft);
  color: var(--c-error);
  font-size: 12px;
}

.p-foot {
  padding: 10px 14px;
  border-top: 1px solid var(--c-line);
  flex-shrink: 0;
}

.input {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--c-line-strong);
  border-radius: var(--radius-sm);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.6;
  color: var(--c-ink);
  resize: vertical;

  &:focus {
    outline: none;
    border-color: var(--c-primary);
  }
}

.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;

  .tip {
    color: var(--c-muted);
    font-size: 11px;
    margin-right: auto;
  }
}
</style>
