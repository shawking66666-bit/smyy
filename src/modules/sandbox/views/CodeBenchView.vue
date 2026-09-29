<template>
  <div class="codebench">
    <!-- 顶栏 -->
    <div class="cb-top">
      <div class="ttl">内置代码台</div>
      <div class="sub">不经智能体，点一下直接跑</div>
      <div class="run-state" :class="sandbox.state">
        <span class="d" />
        <span>{{ stateText }}</span>
      </div>
    </div>

    <!-- 通道说明：必须如实告诉使用者本地执行不是隔离沙箱 -->
    <div class="chan-bar">
      <span class="badge">本地执行</span>
      <span class="note">
        代码在<em>本页面内</em>执行，不是隔离沙箱 —— 只用于跑下方内置的可信代码。
        要跑自己粘贴的任意代码，请用工作台里由后端执行的通道。
      </span>
    </div>

    <div class="cb-body">
      <!-- 左：代码清单 -->
      <aside class="list">
        <!-- 来源一：内置代码 -->
        <div class="list-head">
          <span>内置代码</span>
          <span class="dim">{{ snippets.length }} 段</span>
        </div>
        <button
          v-for="s in snippets"
          :key="s.id"
          class="item"
          :class="{ on: src === 'builtin' && s.id === activeId }"
          @click="pick(s.id)"
        >
          <div class="t">{{ s.title }}</div>
          <div class="s">{{ s.summary }}</div>
          <div class="tagline">
            <span v-if="s.question" class="q">{{ s.question }}</span>
            <span v-for="t in s.tags" :key="t" class="tag">{{ t }}</span>
          </div>
        </button>

        <!-- 来源二：产物目录（智能体生成的文件） -->
        <div class="list-head second">
          <span>产物目录</span>
          <span class="dim">{{ runnableFiles.length }} 个可运行</span>
        </div>

        <div v-if="!artifactPath" class="art-hint">
          先选一道赛题，才能看到那个会话的产物文件。
          <button class="btn tiny" @click="goPickProblem">去选题</button>
        </div>
        <div v-else-if="artLoading" class="art-hint">读取产物目录…</div>
        <div v-else-if="!files.length" class="art-hint">
          这个会话还没有产物文件。让智能体先生成初版代码，或去工作台跑一次。
        </div>
        <template v-else>
          <button
            v-for="f in files"
            :key="f.path"
            class="item art"
            :class="{ on: src === 'artifact' && f.path === activeArtifact }"
            :disabled="!isRunnable(f.path)"
            @click="pickArtifact(f)"
          >
            <div class="t">
              <span class="mark" :class="isRunnable(f.path) ? 'code' : 'data'">
                {{ isRunnable(f.path) ? '跑' : '数' }}
              </span>
              {{ f.name }}
            </div>
            <div v-if="!isRunnable(f.path)" class="s">{{ whyNotRunnable(f.path) }}</div>
          </button>
        </template>
      </aside>

      <!-- 中：代码 + 结果 -->
      <main class="main">
        <template v-if="active">
          <div class="code-head">
            <span class="name">{{ activeTitle }}</span>
            <span v-if="src === 'artifact'" class="src-badge">产物目录</span>
            <span class="dim">{{ activeNote }}</span>
          </div>

          <div class="editor">
            <pre class="lineno"><span v-for="n in lineCount" :key="n">{{ n }}</span></pre>
            <textarea
              v-model="code"
              class="code"
              spellcheck="false"
              wrap="off"
              @keydown.ctrl.enter.prevent="run"
              @keydown.meta.enter.prevent="run"
            />
          </div>

          <div class="actions">
            <button class="btn primary" :disabled="running" @click="run">
              {{ running ? '运行中…' : '运行（Ctrl+Enter）' }}
            </button>
            <button class="btn" @click="resetCode">还原代码</button>
            <button class="btn" @click="copyCode">复制</button>
            <span v-if="copied" class="copied">已复制</span>
            <!-- 产物文件：改完能存回去，闭环才算真闭上 -->
            <button
              v-if="src === 'artifact'"
              class="btn"
              :disabled="!dirty || savingArt"
              @click="saveBack"
            >
              {{ savingArt ? '保存中…' : '存回产物目录' }}
            </button>
            <span v-if="saveMsg" class="save-msg" :class="{ ok: saveOk }">{{ saveMsg }}</span>
            <span class="dim tip">{{ src === 'artifact' ? '改动需点「存回产物目录」才落盘' : '改动只在本页，不会写回文件' }}</span>
          </div>
        </template>
        <div v-else class="empty-pick">左侧选一段内置代码，或选产物目录里的文件</div>

        <!-- 输出区 -->
        <div class="out-head">
          <span class="k">执行输出</span>
          <span v-if="latest" class="meta">
            退出码
            <b :class="latest.exitCode === 0 ? 'ok' : 'bad'">{{ latest.exitCode ?? '—' }}</b>
            <span class="dim">·</span>
            <span class="dim">{{ latest.elapsedMs ?? '—' }} ms</span>
          </span>
          <button v-if="sandbox.execs.length" class="btn tiny" @click="sandbox.clearExecs()">
            清空
          </button>
        </div>

        <div class="out">
          <template v-if="latest">
            <pre v-if="latest.stdout" class="std">{{ latest.stdout }}</pre>
            <pre v-if="latest.stderr" class="err">{{ latest.stderr }}</pre>
            <div v-if="!latest.stdout && !latest.stderr" class="none">（没有输出）</div>

            <details class="raw">
              <summary>原始输出</summary>
              <pre>{{ latest.raw }}</pre>
            </details>
          </template>
          <div v-else class="none">还没跑过 —— 点上面的「运行」</div>
        </div>
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import { BUILTIN_SNIPPETS, findSnippet } from '@/modules/sandbox/data/builtinCode'
import { isRunnable, whyNotRunnable } from '@/modules/sandbox/engine/runnable'
import { useProblemSessionStore } from '@/modules/sandbox/stores/problemSession'
import { useSandboxStore } from '@/modules/sandbox/stores/sandbox'
import type { ArtifactNode } from '@/modules/sandbox/types/sandbox'

const router = useRouter()
const sandbox = useSandboxStore()
const ps = useProblemSessionStore()

/* ── 来源：内置代码 / 产物目录 ─────────────────────────────── */
type Src = 'builtin' | 'artifact'
const src = ref<Src>('builtin')

const snippets = BUILTIN_SNIPPETS
const activeId = ref(snippets[0]?.id ?? '')
const activeArtifact = ref('')
const active = computed(() => findSnippet(activeId.value))
/** 当前编辑内容是哪一段的（用于还原时判断基准） */
const artifactBaseline = ref('')

/** 编辑中的代码（与来源分离，改了可还原） */
const code = ref(active.value?.code ?? '')
const copied = ref(false)
const dirty = ref(false)
const savingArt = ref(false)
const saveMsg = ref('')
const saveOk = ref(false)

/** 当前赛题对应的会话（代码台不要求先建会话，但产物目录需要） */
const artifactPath = computed(() => ps.currentProblemId)
const artLoading = computed(() => sandbox.treeLoading)
const files = computed<ArtifactNode[]>(() =>
  (sandbox.tree ?? []).filter((n) => n.type !== 'dir'),
)
/** 只有可运行的才给「跑」标记 —— 但数据文件也列出来，用户可能想改 */
const runnableFiles = computed(() => files.value.filter((f) => isRunnable(f.path)))

const running = computed(() => sandbox.state === 'running')
const latest = computed(() => sandbox.latestExec)
const lineCount = computed(() => code.value.split('\n').length)
const stateText = computed(() => {
  if (sandbox.state === 'running') return '运行中'
  if (sandbox.state === 'error') return '有错误'
  return '空闲'
})

const activeTitle = computed(() =>
  src.value === 'artifact' ? activeArtifact.value : (active.value?.title ?? ''),
)
const activeNote = computed(() =>
  src.value === 'artifact'
    ? (sandbox.tree ?? []).find((f) => f.path === activeArtifact.value)?.path ?? ''
    : (active.value?.dataNote ?? ''),
)

/* ── 选择 ─────────────────────────────────────────────────── */

/** 换一段内置代码 */
function pick(id: string): void {
  src.value = 'builtin'
  activeId.value = id
  code.value = findSnippet(id)?.code ?? ''
  dirty.value = false
  saveMsg.value = ''
  sandbox.clearExecs()
}

/** 换一个产物文件：从后端拉内容进编辑器 */
async function pickArtifact(node: ArtifactNode): Promise<void> {
  if (!isRunnable(node.path)) return
  src.value = 'artifact'
  activeArtifact.value = node.path
  dirty.value = false
  saveMsg.value = ''
  sandbox.clearExecs()
  await sandbox.openFile(node)
  const text = sandbox.content?.content ?? ''
  code.value = text
  artifactBaseline.value = text
}

function resetCode(): void {
  code.value = src.value === 'artifact' ? artifactBaseline.value : (active.value?.code ?? '')
  dirty.value = false
}

async function copyCode(): Promise<void> {
  try {
    await navigator.clipboard.writeText(code.value)
    copied.value = true
    window.setTimeout(() => (copied.value = false), 1500)
  } catch {
    copied.value = false
  }
}

/* ── 运行 ─────────────────────────────────────────────────── */

async function run(): Promise<void> {
  if (running.value) return
  if (src.value === 'artifact') {
    // 产物文件：把编辑器内容作为执行入口，同时让代码能读到同目录其它文件
    await sandbox.runFile(code.value, activeArtifact.value)
  } else {
    await sandbox.runLocal(code.value, active.value?.title ?? '')
  }
}

/* ── 存回产物目录 ─────────────────────────────────────────── */

/**
 * 把改后的代码写回产物目录。
 *
 * 走的是既有接口（PUT /artifacts/content，只能覆盖已存在的文件），
 * 所以这里**不新建文件**：智能体没生成过这个路径就存不进去，
 * 这时给出明确提示而不是静默失败。
 */
async function saveBack(): Promise<void> {
  if (!dirty.value || savingArt.value) return
  savingArt.value = true
  saveMsg.value = ''
  // 用 store 的编辑+保存链路，保证「产物路径原样回传」这条硬约束不被绕过
  sandbox.editContent(code.value)
  const ok = await sandbox.saveFile()
  savingArt.value = false
  saveOk.value = ok
  saveMsg.value = ok ? '已存回产物目录' : '保存失败：只能覆盖已存在的文件'
  if (ok) {
    dirty.value = false
    artifactBaseline.value = code.value
  }
  window.setTimeout(() => (saveMsg.value = ''), 3500)
}

/* ── 生命周期 ─────────────────────────────────────────────── */

function goPickProblem(): void {
  void router.push('/sandbox')
}

/** 编辑内容变化时打「未保存」标 */
watch(code, (v) => {
  dirty.value = v !== (src.value === 'artifact' ? artifactBaseline.value : (active.value?.code ?? ''))
})

/**
 * 进代码台时：若已有当前赛题的会话，顺带把产物目录拉出来。
 *
 * 不强制要求先选题 —— 内置代码不依赖任何会话。
 * 但只要有当前题，就把产物文件一并列出，省得用户来回跳。
 */
onMounted(async () => {
  const pid = ps.currentProblemId
  if (!pid) return
  const tid = ps.enterProblem(pid)
  if (sandbox.sessionId !== tid) await sandbox.attach(pid, tid)
  else await sandbox.refreshTree()
})

onBeforeUnmount(() => sandbox.detach())
</script>

<style scoped lang="scss">
.codebench {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.cb-top {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 18px;
  background: var(--c-surface);
  border-bottom: 1px solid var(--c-line);
  flex-shrink: 0;

  .ttl { font-weight: 600; font-size: 14px; color: var(--c-ink); }
  .sub { font-size: 12px; color: var(--c-muted); }
}

.run-state {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
  font-size: 12px;
  color: var(--c-muted);

  .d { width: 7px; height: 7px; border-radius: 50%; background: var(--c-line-strong); }
  &.running .d { background: var(--c-warn); animation: pulse 1s infinite; }
  &.error .d { background: var(--c-error); }
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

.chan-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 18px;
  background: var(--c-primary-soft);
  border-bottom: 1px solid var(--c-line);
  font-size: 12px;
  flex-shrink: 0;

  .badge {
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--c-primary);
    color: #fff;
    font-size: 11px;
    font-weight: 600;
    flex-shrink: 0;
  }

  .note { color: var(--c-ink-2); line-height: 1.5; }
  .note em { font-style: normal; font-weight: 600; color: var(--c-primary-ink); }
}

.cb-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: 1px;
  background: var(--c-line);
}

/* 左栏 */
.list {
  background: var(--c-surface);
  overflow-y: auto;
  padding: 10px;

  .list-head {
    display: flex;
    justify-content: space-between;
    padding: 2px 6px 10px;
    font-size: 12px;
    color: var(--c-muted);
  }
}

.item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 10px 12px;
  margin-bottom: 6px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  background: transparent;
  transition: all 0.15s ease;

  &:hover:not(:disabled) { border-color: var(--c-primary); }

  &:disabled { opacity: 0.55; cursor: not-allowed; }

  &.on {
    border-color: var(--c-primary);
    background: var(--c-primary-soft);
  }

  .t {
    font-size: 13px;
    font-weight: 600;
    color: var(--c-ink);
    line-height: 1.4;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .s { font-size: 12px; color: var(--c-muted); margin-top: 3px; line-height: 1.5; }

  .tagline { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }

  .q {
    font-size: 11px;
    padding: 0 6px;
    border-radius: 3px;
    background: var(--c-primary);
    color: #fff;
  }

  .tag {
    font-size: 11px;
    padding: 0 6px;
    border-radius: 3px;
    background: var(--c-line);
    color: var(--c-ink-2);
  }

  &.art .t { font-family: var(--font-mono); font-size: 12.5px; }

  /* 「跑」/「数」标记 —— 一眼看出哪个能运行 */
  .mark {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    border-radius: 3px;
    display: grid;
    place-items: center;
    font-size: 10px;
    font-family: var(--font-sans);

    &.code { background: var(--c-primary); color: #fff; }
    &.data { background: var(--c-line); color: var(--c-ink-2); }
  }
}

.list-head.second {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px dashed var(--c-line);
}

.art-hint {
  padding: 8px 10px 12px;
  color: var(--c-muted);
  font-size: 12px;
  line-height: 1.7;

  .btn.tiny {
    padding: 1px 9px;
    font-size: 11px;
    margin-left: 4px;
  }
}

/* 主区 */
.main {
  background: var(--c-surface);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.code-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  padding: 10px 14px 6px;

  .name { font-size: 13px; font-weight: 600; color: var(--c-ink); }
  .dim { font-size: 11px; color: var(--c-muted); }

  .src-badge {
    padding: 0 6px;
    border-radius: 3px;
    background: var(--c-blue);
    color: #fff;
    font-size: 10px;
    font-weight: 600;
  }
}

.editor {
  display: flex;
  margin: 0 14px;
  border: 1px solid var(--c-line);
  border-radius: 6px;
  overflow: hidden;
  height: 320px;
  flex-shrink: 0;

  .lineno {
    margin: 0;
    padding: 10px 8px;
    background: var(--c-bg);
    border-right: 1px solid var(--c-line);
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    font-size: 12px;
    line-height: 1.55;
    color: var(--c-muted);
    text-align: right;
    user-select: none;
    overflow: hidden;

    span { display: block; }
  }

  .code {
    flex: 1;
    border: 0;
    outline: none;
    resize: none;
    padding: 10px 12px;
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    font-size: 12px;
    line-height: 1.55;
    color: var(--c-ink);
    background: var(--c-surface);
    white-space: pre;
    overflow: auto;
    tab-size: 2;
  }
}

.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;

  .copied { font-size: 12px; color: var(--c-primary-ink); }
  .save-msg {
    font-size: 12px;
    color: var(--c-error);

    &.ok { color: var(--c-primary-ink); }
  }
  .tip { font-size: 11px; color: var(--c-muted); margin-left: auto; }
}

.out-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 14px;
  border-top: 1px solid var(--c-line);
  background: var(--c-bg);

  .k { font-size: 12px; font-weight: 600; color: var(--c-ink-2); }

  .meta {
    font-size: 12px;
    color: var(--c-ink-2);
    display: flex;
    align-items: center;
    gap: 5px;

    b.ok { color: var(--c-primary-ink); }
    b.bad { color: var(--c-error); }
  }

  .btn.tiny { margin-left: auto; padding: 2px 10px; font-size: 12px; }
}

.out {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 10px 14px 16px;

  pre {
    margin: 0 0 8px;
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
    font-size: 12px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .std { color: var(--c-ink); }
  .err { color: var(--c-error); }

  .none { font-size: 12px; color: var(--c-muted); padding: 12px 0; }

  .raw {
    margin-top: 10px;
    border-top: 1px dashed var(--c-line);
    padding-top: 8px;

    summary {
      font-size: 12px;
      color: var(--c-muted);
      cursor: pointer;
    }

    pre {
      margin-top: 6px;
      padding: 8px;
      background: var(--c-bg);
      border-radius: 4px;
      color: var(--c-ink-2);
    }
  }
}

.empty-pick {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--c-muted);
  font-size: 13px;
}

@media (max-width: 900px) {
  .cb-body { grid-template-columns: 1fr; }
}
</style>
