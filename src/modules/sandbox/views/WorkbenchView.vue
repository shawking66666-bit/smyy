<template>
  <div class="workbench">
    <!-- 顶栏：赛题 + 问题 Tab + 运行状态 -->
    <div class="wb-top">
      <div class="ttl">{{ problem?.title ?? problemId }}</div>

      <div class="q-tabs">
        <button
          v-for="q in problem?.questions ?? []"
          :key="q"
          class="q-tab"
          :class="{ on: q === activeQ }"
          @click="activeQ = q"
        >
          {{ q }}
        </button>
      </div>

      <div class="run-state" :class="sandbox.state">
        <span class="d" />
        <span>{{ stateText }}</span>
      </div>
    </div>

    <!-- 会话提示条：把「一题一会话」显式告诉使用者 -->
    <div class="sess-bar">
      <span class="k">会话</span>
      <code>{{ sandbox.sessionId || '（未建立）' }}</code>
      <span class="hint">切问题 Tab 不会换会话，环境不变</span>
      <button class="btn tiny" @click="reload">刷新产物</button>
    </div>

    <!-- 三栏 -->
    <div class="wb-body">
      <ChatPanel />
      <RunPanel />
      <ArtifactPanel />
    </div>

    <!-- 底部附件条 -->
    <FileBar />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import ArtifactPanel from '@/modules/sandbox/components/ArtifactPanel.vue'
import ChatPanel from '@/modules/sandbox/components/ChatPanel.vue'
import FileBar from '@/modules/sandbox/components/FileBar.vue'
import RunPanel from '@/modules/sandbox/components/RunPanel.vue'
import { findProblem } from '@/modules/sandbox/data/problems'
import { useProblemSessionStore } from '@/modules/sandbox/stores/problemSession'
import { useSandboxStore } from '@/modules/sandbox/stores/sandbox'

const props = defineProps<{ problemId: string }>()

const sandbox = useSandboxStore()
const ps = useProblemSessionStore()

const problem = computed(() => findProblem(props.problemId))
const activeQ = ref(problem.value?.questions[0] ?? '问题一')

const stateText = computed(() => {
  if (sandbox.state === 'running') return '运行中'
  if (sandbox.state === 'error') return '出错'
  return '空闲'
})

/** 进题：建立（或复用）会话映射，再绑定到 store */
async function bind(): Promise<void> {
  const tid = ps.enterProblem(props.problemId)
  await sandbox.attach(props.problemId, tid)
}

function reload(): void {
  void sandbox.refreshTree()
  void sandbox.loadAttachments()
}

// 切题时重绑（切问题 Tab 不触发这里 —— 这是关键）
watch(() => props.problemId, () => void bind(), { immediate: true })

onBeforeUnmount(() => sandbox.detach())
</script>

<style scoped lang="scss">
.workbench {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.wb-top {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 10px 18px;
  background: var(--c-surface);
  border-bottom: 1px solid var(--c-line);
  flex-shrink: 0;

  .ttl {
    font-weight: 600;
    font-size: 14px;
    color: var(--c-ink);
    max-width: 360px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.q-tabs {
  display: flex;
  gap: 4px;

  .q-tab {
    padding: 4px 12px;
    border: 1px solid var(--c-line);
    border-radius: 999px;
    background: transparent;
    color: var(--c-ink-2);
    font-size: 12px;
    transition: all 0.15s ease;

    &:hover {
      border-color: var(--c-primary);
      color: var(--c-primary-ink);
    }

    &.on {
      background: var(--c-primary);
      border-color: var(--c-primary);
      color: #fff;
      font-weight: 600;
    }
  }
}

.run-state {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  font-size: 12px;
  color: var(--c-muted);

  .d {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--c-line-strong);
  }

  &.running .d {
    background: var(--c-warn);
    animation: pulse 1s infinite;
  }

  &.error .d {
    background: var(--c-error);
  }
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

.sess-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 18px;
  background: var(--c-primary-soft);
  border-bottom: 1px solid var(--c-line);
  font-size: 12px;
  color: var(--c-ink-2);
  flex-shrink: 0;

  .k {
    color: var(--c-muted);
  }

  code {
    font-size: 12px;
    color: var(--c-primary-ink);
  }

  .hint {
    color: var(--c-muted);
    margin-left: 4px;
  }

  .btn.tiny {
    margin-left: auto;
    padding: 2px 10px;
    font-size: 12px;
  }
}

/* 三栏：左固定 / 中自适应 / 右固定 */
.wb-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 380px minmax(0, 1fr) 320px;
  gap: 1px;
  background: var(--c-line);
}

@media (max-width: 1180px) {
  .wb-body {
    grid-template-columns: 1fr;
  }
}
</style>
