<template>
  <Transition name="dialog">
    <div v-if="open" class="mask" @click.self="close">
      <div class="target-dialog" role="dialog" aria-modal="true" aria-labelledby="target-title" @keydown="onKeydown">
        <div class="td-head">
          <el-icon><FolderOpened /></el-icon>
          <h2 id="target-title">给产物加一份本机副本</h2>
        </div>
        <p class="td-lead">
          产物本来就<strong>存在本站</strong>，下一次运行会自动读回 —— 多步案例靠它把上一步的结果接到下一步，
          这一步跟运行没有关系。如果你还想在自己电脑上直接打开看，选一个文件夹，我们会同步写一份过去。
        </p>

        <div class="td-tree" aria-label="在你的电脑上会创建的目录结构">
          <div class="td-node root"><el-icon><Folder /></el-icon>{{ rootName || '你选的文件夹' }}<em v-if="rootName">已开启</em></div>
          <div class="td-node child"><el-icon><Folder /></el-icon>{{ caseName }}<em>本题目录</em></div>
          <div class="td-node leaf"><el-icon><Folder /></el-icon>data<em v-if="dataCount">{{ dataCount }} 个赛题数据文件</em><em v-else>本题没有附带数据</em></div>
          <div class="td-node leaf"><el-icon><Folder /></el-icon>output<em>代码写出的产物</em></div>
        </div>

        <p v-if="!supported" class="td-warn">
          这个环境用不了本机文件夹：浏览器只在 <strong>Chrome / Edge + https</strong> 页面才开放这项能力，
          手机、Firefox、企业微信里打开都不支持。<strong>不影响使用</strong> ——
          产物照常存在本站，下一次运行自动读回；要拿到本机就点终端下方「本次生成」下载。
        </p>
        <p v-else class="td-note">
          浏览器出于安全只会把这个文件夹的读写权交给本站，<strong>读不到其它目录</strong>，也无法得知完整路径（比如盘符）。
        </p>
        <p v-if="error" class="td-err" role="alert">{{ error }}</p>

        <div class="td-actions">
          <button v-if="rootName" class="td-btn ghost" type="button" @click="emit('off')">关闭本机副本</button>
          <button v-else class="td-btn ghost" type="button" :disabled="busy" @click="close">不用了</button>
          <button v-if="lastRootName && lastRootName !== rootName" class="td-btn" type="button" :disabled="busy" @click="emit('last')">
            接着用「{{ lastRootName }}」
          </button>
          <button class="td-btn primary" type="button" :disabled="busy || !supported" @click="choose">
            {{ busy ? '等待授权…' : rootName || lastRootName ? '换个文件夹' : '选择本机文件夹' }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
/**
 * 本机副本设置弹窗（2026-10-23 建立，2026-10-27 降级为可选）
 *
 * 前身是「这次运行，产物放哪儿」的首跑拦截：产物只能待在浏览器内存里时，
 * 用户想拿到文件就得每次手动下载，所以先问一句落哪儿是合理的。
 *
 * 但产物改存服务端之后，这个前提没了 —— 跨步骤传递由平台负责，运行根本不需要
 * 用户先做选择。现在它被降级成「本机副本开关」，只从「本站产物」面板里主动打开，
 * 既不拦运行，也不出现在首次使用的路径上。
 *
 * 注意：真正的 showDirectoryPicker 必须写在点击回调里（浏览器要求用户手势），
 * 所以选目录的动作放在本组件内，而不是交给父组件延后执行。
 */
import { ref } from 'vue'

import {
  caseFolderName,
  pickRootFolder,
  ensurePermission,
  rememberRoot,
  supportsLocalFolder,
  type LocalTarget,
} from '@/engine/localFolder'

const props = defineProps<{
  open: boolean
  /** 本题目录名（已清洗） */
  caseName: string
  /** 当前已开启的本机副本根目录名；为空表示没开（目录树里落成占位文案） */
  rootName?: string
  /** 上次用过的根目录名（浏览器只给得到这一级） */
  lastRootName?: string
  /** 会上架的赛题数据文件数 */
  dataCount: number
}>()

const emit = defineEmits<{
  close: []
  picked: [target: LocalTarget]
  /** 复用上次那个文件夹（父组件持有句柄，这里只要发个信号） */
  last: []
  /** 关掉本机副本，以后只存本站 */
  off: []
}>()

const supported = supportsLocalFolder()
const busy = ref(false)
const error = ref('')

function close(): void {
  if (busy.value) return
  error.value = ''
  emit('close')
}

async function choose(): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const root = await pickRootFolder()
    if (!(await ensurePermission(root))) throw new Error('没有拿到读写权限，请重新选择并点「允许」')
    await rememberRoot(root)
    emit('picked', { root, caseName: caseFolderName(props.caseName, '数模演易') })
  } catch (e) {
    // 用户点取消是正常操作，不当作错误嚷嚷
    if (e instanceof DOMException && e.name === 'AbortError') error.value = ''
    else error.value = e instanceof Error ? e.message : '选择文件夹失败'
  } finally {
    busy.value = false
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close()
}
</script>

<style scoped lang="scss">
.mask {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  background: #0f172a55;
  backdrop-filter: blur(3px);
}

.target-dialog {
  width: min(520px, calc(100vw - 32px));
  padding: 26px 28px;
  border-radius: 14px;
  background: var(--c-surface);
  box-shadow: 0 20px 80px #0f172a33;
}

.td-head {
  display: flex;
  align-items: center;
  gap: 10px;

  .el-icon {
    font-size: 22px;
    color: var(--c-primary);
  }

  h2 {
    margin: 0;
    font-size: 17px;
  }
}

.td-lead {
  margin: 14px 0 0;
  color: var(--c-ink-2);
  font-size: 13px;
  line-height: 1.7;
}

.td-tree {
  margin: 16px 0;
  padding: 12px 14px;
  border: 1px solid var(--c-line);
  border-radius: 10px;
  background: var(--c-bg);
  font-size: 12.5px;
}

.td-node {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 3px 0;
  color: var(--c-ink-2);
  font-family: var(--font-mono, ui-monospace, monospace);

  .el-icon {
    font-size: 13px;
    color: var(--c-muted);
  }

  em {
    margin-left: auto;
    font-style: normal;
    font-family: var(--font-sans, inherit);
    font-size: 11px;
    color: var(--c-muted);
  }

  &.child {
    padding-left: 14px;
  }

  &.leaf {
    padding-left: 30px;
  }
}

.td-note,
.td-warn,
.td-err {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
}

.td-note {
  color: var(--c-muted);
}

.td-warn {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--c-primary-soft);
  color: var(--c-primary-ink);
}

.td-err {
  margin-top: 8px;
  color: var(--c-error, #d84f5b);
}

.td-actions {
  display: flex;
  gap: 10px;
  margin-top: 20px;
  justify-content: flex-end;
  flex-wrap: wrap;
}

.td-btn {
  padding: 8px 16px;
  border: 1px solid var(--c-line);
  border-radius: 8px;
  background: var(--c-surface);
  color: var(--c-ink-2);
  font-size: 13px;
  cursor: pointer;

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  &.ghost {
    margin-right: auto;
    border-color: transparent;
    color: var(--c-muted);
  }

  &.primary {
    border-color: var(--c-primary);
    background: var(--c-primary);
    color: #fff;
  }
}

.dialog-enter-active,
.dialog-leave-active {
  transition: opacity 0.18s;

  .target-dialog {
    transition: transform 0.18s;
  }
}

.dialog-enter-from,
.dialog-leave-to {
  opacity: 0;

  .target-dialog {
    transform: scale(0.97) translateY(6px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .dialog-enter-active,
  .dialog-leave-active,
  .dialog-enter-from,
  .dialog-leave-to {
    transition: none;

    .target-dialog {
      transition: none;
    }
  }
}
</style>
