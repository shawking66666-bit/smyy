<template>
  <div class="art-view">
    <div class="head">
      <div class="heading-row">
        <h1>产物浏览</h1>
        <button class="btn tiny" type="button" :aria-expanded="showInfo" aria-controls="artifact-info"
          @click="showInfo = !showInfo">{{ showInfo ? '收起环境信息' : '显示环境信息' }}</button>
      </div>
      <p class="lead">
        查看当前会话的文件与运行结果
      </p>
      <div class="sess">
        <span class="k">会话</span>
        <code :title="sandbox.sessionId">{{ sandbox.sessionId || '（未建立）' }}</code>
      </div>
    </div>

    <div class="split" :class="{ focused: !showInfo }">
      <div class="col tree-col">
        <ArtifactPanel />
      </div>
      <Transition name="info">
      <div v-if="showInfo" id="artifact-info" class="col meta-col">
        <div class="meta-card">
          <div class="t">环境信息</div>
          <dl>
            <dt>赛题</dt>
            <dd>{{ problemId }}</dd>
            <dt>会话数</dt>
            <dd>1（一题一会话）</dd>
            <dt>产物文件</dt>
            <dd>{{ sandbox.tree?.length ?? 0 }} 个</dd>
            <dt>数据来源</dt>
            <dd>
              <span v-if="sandbox.isMock" class="mock-flag">MOCK</span>
              <span v-else>真实后端</span>
            </dd>
          </dl>
          <details class="retention">
          <summary>保留策略</summary>
          <p v-if="sandbox.retentionDays > 0">
            产物保留 {{ sandbox.retentionDays }} 天，到期由后端自动清理。
          </p>
          <p v-else>保留期限暂未提供，重要产物请及时下载</p>
          </details>
        </div>
      </div>
      </Transition>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import ArtifactPanel from '@/components/sandbox/ArtifactPanel.vue'
import { useProblemSessionStore } from '@/stores/problemSession'
import { useSandboxStore } from '@/stores/sandbox'

const props = defineProps<{ problemId: string }>()
const showInfo = ref(true)
const sandbox = useSandboxStore()
const ps = useProblemSessionStore()

async function bind(): Promise<void> {
  const tid = ps.enterProblem(props.problemId)
  // 只绑定上下文与产物，不重放对话
  if (sandbox.sessionId !== tid) await sandbox.attach(props.problemId, tid)
  else await sandbox.refreshTree()
}

watch(() => props.problemId, () => void bind(), { immediate: true })
onBeforeUnmount(() => sandbox.detach())
</script>

<style scoped lang="scss">
.art-view {
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  overflow: auto;
  padding: 20px 24px 24px;
  font-family: var(--font-sans);
}

.head {
  flex: none;
  margin-bottom: 14px;

  h1 {
    margin: 0 0 6px;
    font-size: 20px;
  }

  .lead {
    margin: 0 0 10px;
    color: var(--c-muted);
    font-size: 13px;
    line-height: 1.8;
  }
}

.heading-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.head { position: relative; display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 4px 14px; padding-right: 150px; }
.head h1, .head .lead { margin: 0; }
.sess { grid-column: 1 / -1; }
.heading-row .btn { position: absolute; right: 0; top: 0; min-height: 32px; }
.retention { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--c-line); }
.retention summary { cursor: pointer; color: var(--c-ink-2); font-size: 12px; }
.retention p { padding-top: 8px; }
.retention summary:focus-visible, .btn:focus-visible { outline: 2px solid var(--c-primary); outline-offset: 3px; }
@media (prefers-reduced-motion: no-preference) {
  .art-view { animation: artifact-in .2s ease both; }
  .info-enter-active, .info-leave-active { transition: opacity .16s ease, transform .16s ease; }
  .info-enter-from, .info-leave-to { opacity: 0; transform: translateX(6px); }
  @media (min-width: 981px) {
    .split { transition: grid-template-columns .2s ease, gap .2s ease; }
    .info-leave-active { position: absolute; right: 0; top: 0; width: 248px; }
  }
}
@keyframes artifact-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }

.sess {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;

  .k {
    color: var(--c-muted);
  }

  code {
    color: var(--c-primary-ink);
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .btn.tiny {
    padding: 1px 10px;
    font-size: 12px;
  }
}

.split {
  position: relative;
  display: grid;
  flex: 1;
  min-height: 360px;
  grid-template-columns: minmax(0, 1fr) 248px;
  gap: 16px;
  align-items: stretch;

  &.focused { grid-template-columns: minmax(0, 1fr) 0px; gap: 0; }
}

.col {
  min-width: 0;
}

.tree-col {
  min-height: 0;
  border: 1px solid var(--c-line);
  border-radius: var(--radius);
  overflow: hidden;
  background: var(--c-surface);
}

.meta-col {
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: auto;
}

.meta-card {
  padding: 14px 16px;
  background: var(--c-surface);
  border: 1px solid var(--c-line);
  border-radius: var(--radius);

  .t {
    margin-bottom: 10px;
    font-weight: 600;
    font-size: 13px;
    color: var(--c-ink-2);
  }

  p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.8;
    color: var(--c-muted);

    &.warn {
      color: var(--c-warn-ink);
    }
  }

  dl {
    display: grid;
    grid-template-columns: 72px 1fr;
    gap: 6px 10px;
    margin: 0;
    font-size: 12.5px;

    dt {
      color: var(--c-muted);
    }

    dd {
      margin: 0;
      color: var(--c-ink);
      word-break: break-all;
    }
  }
}

@media (max-width: 980px) {
  .split { display: flex; flex-direction: column; flex: none; }
  .tree-col { height: max(420px, 68dvh); flex: none; }
  .meta-col { overflow: visible; }
}

@media (max-width: 600px) {
  .art-view { padding: 16px 14px 24px; }
  .head { display: block; margin-bottom: 12px; padding-right: 0; }
  .head .lead { margin: 4px 0; }
  .heading-row .btn { position: static; flex-shrink: 0; }
  .sess { flex-wrap: wrap; }
  .sess code { min-width: 0; overflow-wrap: anywhere; }
  .heading-row { align-items: flex-start; }
}
</style>
