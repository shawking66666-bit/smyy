<template>
  <Transition name="wp">
    <div v-if="open" class="wp-mask" @click.self="close">
      <div class="wp" role="dialog" aria-modal="true" aria-labelledby="wp-title" @keydown="onKeydown">
        <header class="wp-head">
          <div class="wp-title">
            <el-icon><FolderOpened /></el-icon>
            <div>
              <h2 id="wp-title">本站产物</h2>
              <p>
                <template v-if="caseName">{{ caseName }} · </template>
                存在平台，下一次在这个案例里运行会自动读回
              </p>
            </div>
          </div>
          <button class="wp-icon" type="button" aria-label="关闭" title="关闭" @click="close">
            <el-icon><Close /></el-icon>
          </button>
        </header>

        <div v-if="!protoId" class="wp-empty">
          <strong>这个页面没有关联案例</strong>
          <span>产物只留在本次浏览器会话里，刷新就没了。从案例对话进入沙箱才能存到本站。</span>
        </div>

        <template v-else>
          <div v-if="loading" class="wp-empty"><span>正在读取…</span></div>

          <div v-else-if="error" class="wp-empty error" role="alert">
            <strong>读取失败</strong>
            <span>{{ error }}</span>
            <button class="wp-btn" type="button" @click="reload">重试</button>
          </div>

          <div v-else-if="!files.length" class="wp-empty">
            <strong>还没有存过产物</strong>
            <span>在这个案例里跑一次代码，生成的文件会自动存到这里，下一步运行就能接着读。</span>
          </div>

          <template v-else>
            <p v-if="actionError" class="wp-action-err" role="alert">{{ actionError }}</p>
            <div class="wp-stat">
              <span><strong>{{ count }}</strong> 个文件</span>
              <span class="wp-dot" />
              <span>{{ formatSize(totalBytes) }}</span>
              <div class="wp-bar" :title="`已用 ${formatSize(totalBytes)} / 上限 ${formatSize(QUOTA_BYTES)}`">
                <i :style="{ width: Math.min(100, (totalBytes / QUOTA_BYTES) * 100) + '%' }" />
              </div>
              <span class="wp-quota">上限 {{ formatSize(QUOTA_BYTES) }}</span>
            </div>

            <ul class="wp-list">
              <li v-for="file in files" :key="file.path">
                <el-icon class="wp-file-icon"><Document /></el-icon>
                <div class="wp-file-main">
                  <span class="wp-file-path" :title="file.path">{{ displayPath(file.path) }}</span>
                  <span class="wp-file-meta">{{ formatSize(file.size) }} · {{ formatTime(file.updatedAt) }}</span>
                </div>
                <button
                  class="wp-icon"
                  type="button"
                  :disabled="busy"
                  :title="`下载 ${file.path}`"
                  :aria-label="`下载 ${file.path}`"
                  @click="downloadOne(file)"
                >
                  <el-icon><Download /></el-icon>
                </button>
              </li>
            </ul>
          </template>
        </template>

        <footer class="wp-foot">
          <span class="wp-hint">{{ hint }}</span>
          <div class="wp-actions">
            <button
              v-if="localEnabled"
              class="wp-btn ghost"
              type="button"
              :disabled="busy || !protoId"
              :title="localRootName ? `正在同步一份到「${localRootName}」` : '选一个文件夹，把产物额外同步一份到你电脑'"
              @click="emit('local')"
            >{{ localRootName ? `本机副本：${localRootName}` : '本机副本设置' }}</button>
            <button
              v-if="files.length"
              class="wp-btn danger"
              type="button"
              :disabled="busy"
              @click="askClear"
            >{{ confirmClear ? '确认清空？' : '清空' }}</button>
            <button
              v-if="files.length"
              class="wp-btn primary"
              type="button"
              :disabled="busy"
              @click="downloadAll"
            >{{ downloading ? '打包中…' : '全部下载' }}</button>
          </div>
        </footer>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
/**
 * 本站产物面板（2026-10-27）
 *
 * 为什么需要它：产物从「用户本机文件夹」改存平台之后，界面上反而看不见存了什么 ——
 * 跑完只在终端留一行「已保存到本站」，想确认或带走还得靠猜。
 * 这个面板把平台侧工作区暴露出来：列表、单个下载、打包下载、清空。
 *
 * 定位上它替代了原来顶栏那个「产物位置」按钮：产物落点已经是平台了，
 * 那按钮原本服务的「选本机文件夹」降级成面板里的一个可选增强入口。
 */
import { computed, ref, watch } from 'vue'
import { ElIcon } from 'element-plus'
import { Close, Document, Download, FolderOpened } from '@element-plus/icons-vue'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import { sandboxWorkspaceApi, type SandboxWorkspaceFile } from '@/api/sandboxWorkspace'
import { ApiError } from '@/api/http'

const props = defineProps<{
  open: boolean
  /** 案例编号；为空说明这个页面没挂案例，产物不落平台 */
  protoId?: string
  /** 面板副标题里显示的案例名 */
  caseName?: string
  /** 是否提供「本机副本设置」入口（只有 Chromium + https 才有意义） */
  localEnabled?: boolean
  /** 已开启本机副本时的根目录名，用来在按钮上直接显示状态 */
  localRootName?: string
}>()

const emit = defineEmits<{
  close: []
  /** 用户想改「顺带存本机」的设置，交回父组件处理（选目录必须由用户手势触发） */
  local: []
  /** 产物被清空，父组件可以顺手清掉沙箱里的同名残留 */
  cleared: [count: number]
}>()

/** 与后端单案例容量上限对齐（64 MB） */
const QUOTA_BYTES = 64 * 1024 * 1024

const files = ref<SandboxWorkspaceFile[]>([])
const count = ref(0)
const totalBytes = ref(0)
const loading = ref(false)
/** 列表读取失败 —— 会替换整块内容，只能重试 */
const error = ref('')
/** 下载 / 清空这类操作的失败 —— 列表还在，只在顶部提示一行，不能把列表顶掉 */
const actionError = ref('')
const downloading = ref(false)
const clearing = ref(false)
const confirmClear = ref(false)
const busy = computed(() => downloading.value || clearing.value || loading.value)
const hint = computed(() => {
  if (!props.protoId) return '未关联案例 · 产物不保存'
  return confirmClear.value ? '再点一次确认，清空后这些文件就没了' : '产物按账号隔离，别人看不到你的文件'
})

let requestSeq = 0

/**
 * 把接口异常翻成能照着做的一句话。
 *
 * 404 不是「出错」而是「服务端还没这组接口」—— 产物接口是随新版 jar 一起上的，
 * 在老服务端上打开这个面板必然 404。这时候说「读取失败」会让人以为是自己网络问题。
 */
function explain(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return '登录状态已失效，重新登录后再打开这个面板'
    if (e.status === 403) return '没有权限访问这个案例的产物'
    if (e.status === 404) return '当前服务端还没有产物接口，需要部署新版后端后才有这个功能'
  }
  return e instanceof Error ? e.message : '读取产物失败'
}

async function reload(): Promise<void> {
  const protoId = props.protoId
  if (!protoId) return
  const seq = ++requestSeq
  loading.value = true
  error.value = ''
  actionError.value = ''
  try {
    const data = await sandboxWorkspaceApi.list(protoId)
    if (seq !== requestSeq) return
    files.value = [...data.files].sort((a, b) => a.path.localeCompare(b.path, 'zh-CN', { numeric: true }))
    count.value = data.count ?? data.files.length
    totalBytes.value = data.totalBytes ?? data.files.reduce((sum, file) => sum + file.size, 0)
  } catch (e) {
    if (seq !== requestSeq) return
    files.value = []
    error.value = explain(e)
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(
  () => props.open,
  (open) => {
    confirmClear.value = false
    actionError.value = ''
    if (open) void reload()
  },
)

function close(): void {
  if (downloading.value) return
  confirmClear.value = false
  emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close()
}

function displayPath(path: string): string {
  return path.replace(/^output\//, '')
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || 'artifact.bin'
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function toBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes as unknown as BlobPart])
}

async function downloadOne(file: SandboxWorkspaceFile): Promise<void> {
  const protoId = props.protoId
  if (!protoId || busy.value) return
  downloading.value = true
  try {
    actionError.value = ''
    saveAs(toBlob(await sandboxWorkspaceApi.download(protoId, file.path)), fileName(file.path))
  } catch (e) {
    actionError.value = explain(e)
  } finally {
    downloading.value = false
  }
}

async function downloadAll(): Promise<void> {
  const protoId = props.protoId
  if (!protoId || busy.value || !files.value.length) return
  downloading.value = true
  try {
    const zip = new JSZip()
    for (const file of files.value) {
      const bytes = await sandboxWorkspaceApi.download(protoId, file.path)
      zip.file(displayPath(file.path), bytes)
    }
    actionError.value = ''
    saveAs(await zip.generateAsync({ type: 'blob' }), `产物-${props.caseName || protoId}.zip`)
  } catch (e) {
    actionError.value = explain(e)
  } finally {
    downloading.value = false
  }
}

/** 清空是不可逆操作，第一次点击只切到「确认」，第二次才真删。 */
async function askClear(): Promise<void> {
  const protoId = props.protoId
  if (!protoId || busy.value) return
  if (!confirmClear.value) {
    confirmClear.value = true
    return
  }
  clearing.value = true
  actionError.value = ''
  try {
    const removed = await sandboxWorkspaceApi.clear(protoId)
    files.value = []
    count.value = 0
    totalBytes.value = 0
    confirmClear.value = false
    emit('cleared', removed)
  } catch (e) {
    actionError.value = explain(e)
  } finally {
    clearing.value = false
  }
}
</script>

<style scoped lang="scss">
.wp-mask {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  background: #0f172a55;
  backdrop-filter: blur(3px);
}

.wp {
  display: flex;
  flex-direction: column;
  width: min(640px, calc(100vw - 32px));
  max-height: min(76vh, 720px);
  border-radius: 14px;
  background: var(--c-surface);
  box-shadow: 0 20px 80px #0f172a33;
  overflow: hidden;
}

.wp-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 20px 22px 14px;
  border-bottom: 1px solid var(--c-line);
}

.wp-title {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  flex: 1;
  min-width: 0;

  .el-icon {
    margin-top: 2px;
    font-size: 20px;
    color: var(--c-primary);
  }

  h2 {
    margin: 0;
    font-size: 16px;
    color: var(--c-ink);
  }

  p {
    margin: 5px 0 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--c-muted);
  }
}

.wp-action-err {
  margin: 0;
  padding: 8px 22px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--c-error);
  background: var(--c-error-soft);
  border-bottom: 1px solid var(--c-line);
}

.wp-stat {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 22px;
  font-size: 12px;
  color: var(--c-ink-2);
  border-bottom: 1px solid var(--c-line);

  strong {
    font-size: 14px;
    color: var(--c-ink);
  }
}

.wp-dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--c-line-strong);
}

.wp-bar {
  flex: 1;
  min-width: 60px;
  height: 5px;
  border-radius: 3px;
  background: var(--c-bg);
  overflow: hidden;

  i {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--c-primary);
  }
}

.wp-quota {
  color: var(--c-muted);
}

.wp-list {
  flex: 1;
  margin: 0;
  padding: 6px 10px;
  list-style: none;
  overflow-y: auto;

  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-radius: 8px;

    &:hover {
      background: var(--c-bg);
    }
  }
}

.wp-file-icon {
  flex: none;
  font-size: 15px;
  color: var(--c-muted);
}

.wp-file-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.wp-file-path {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  color: var(--c-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wp-file-meta {
  font-size: 11px;
  color: var(--c-muted);
}

.wp-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 40px 28px;
  text-align: center;
  font-size: 12.5px;
  color: var(--c-muted);

  strong {
    font-size: 13.5px;
    color: var(--c-ink);
  }

  span {
    max-width: 340px;
    line-height: 1.6;
  }

  .wp-btn {
    margin-top: 8px;
  }

  &.error strong {
    color: var(--c-error);
  }
}

.wp-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 22px;
  border-top: 1px solid var(--c-line);
  background: var(--c-bg);
}

.wp-hint {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: var(--c-muted);
}

.wp-actions {
  display: flex;
  gap: 8px;
  flex: none;
}

.wp-btn {
  padding: 6px 14px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  background: var(--c-surface);
  color: var(--c-ink-2);
  font-size: 12.5px;
  cursor: pointer;

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  &.ghost {
    border-color: transparent;
    color: var(--c-muted);
  }

  &.primary {
    border-color: var(--c-primary);
    background: var(--c-primary);
    color: #fff;
  }

  &.danger {
    border-color: var(--c-error);
    color: var(--c-error);

    &:hover:not(:disabled) {
      background: var(--c-error-soft);
    }
  }
}

.wp-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--c-muted);
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--c-primary-soft);
    color: var(--c-primary-ink);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

.wp-enter-active,
.wp-leave-active {
  transition: opacity 0.18s;

  .wp {
    transition: transform 0.18s;
  }
}

.wp-enter-from,
.wp-leave-to {
  opacity: 0;

  .wp {
    transform: scale(0.97) translateY(6px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .wp-enter-active,
  .wp-leave-active,
  .wp-enter-from,
  .wp-leave-to {
    transition: none;

    .wp {
      transition: none;
    }
  }
}
</style>
