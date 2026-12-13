<template>
  <div v-if="files.length" class="case-data-bar">
    <span class="cd-tag">赛题数据</span>
    <div class="cd-list">
      <a
        v-for="f in files"
        :key="f.url"
        class="cd-chip"
        :href="f.url"
        :download="f.name"
        target="_blank"
        rel="noopener"
        :title="`下载 ${f.name}`"
      >
        <span class="nm">{{ f.name }}</span>
        <span class="sz">{{ fmtSize(f.size) }}</span>
      </a>
    </div>
    <span class="cd-hint" title="代码按 data/文件名 读取；写成 D:\ 本机路径会被自动映射到同名数据">代码按 data/文件名 读取；写成 D:\ 本机路径会被自动映射到同名数据</span>
    <button class="cd-zip" type="button" :disabled="busy" @click="downloadAll">
      {{ busy ? '打包中…' : '全部下载' }}
    </button>
    <p v-if="error" class="cd-err" role="alert">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
/**
 * 案例带来的赛题数据条（2026-10-23）。
 *
 * 为什么单独一条：沙箱原来的附件区只装「用户自己传的」，案例录入的数据文件
 * 既不在会话产物里、也不在附件里，读者进沙箱只能对着 FileNotFound 发愣。
 * 这里把案例数据清单显式列出来，给下载与打包下载两个出口。
 */
import { ref } from 'vue'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'

import type { HandoffDataFile } from '@/data/runHandoff'

const props = defineProps<{ files: HandoffDataFile[] }>()

const busy = ref(false)
const error = ref('')

function fmtSize(bytes: number): string {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`
  return `${(bytes / 1024 / 1024).toFixed(1)}M`
}

async function downloadAll(): Promise<void> {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const zip = new JSZip()
    const failed: string[] = []
    for (const f of props.files) {
      try {
        const res = await fetch(f.url)
        if (!res.ok) throw new Error(String(res.status))
        zip.file(f.name, await res.blob())
      } catch {
        failed.push(f.name)
      }
    }
    if (failed.length === props.files.length) throw new Error('所有数据文件都读取失败')
    saveAs(await zip.generateAsync({ type: 'blob' }), '赛题数据.zip')
    if (failed.length) error.value = `${failed.length} 个文件读取失败已跳过：${failed.join('、')}`
  } catch (e) {
    error.value = `打包失败：${e instanceof Error ? e.message : '未知错误'}`
  } finally {
    busy.value = false
  }
}
</script>

<style scoped lang="scss">
.case-data-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 16px;
  background: #f8fcfb;
  border-bottom: 1px solid var(--c-line);
  flex-shrink: 0;
}

.cd-tag {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--c-primary);
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  flex-shrink: 0;
}

.cd-list {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.cd-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 240px;
  padding: 3px 9px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: var(--c-surface);
  color: var(--c-ink-2);
  font-size: 12px;
  text-decoration: none;

  &:hover {
    border-color: var(--c-primary);
    color: var(--c-primary-ink);
  }

  .nm {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .sz {
    color: var(--c-muted);
    font-size: 11px;
    flex-shrink: 0;
  }
}

.cd-hint {
  flex: 1;
  min-width: 140px;
  margin-left: 2px;
  color: var(--c-muted);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cd-zip {
  margin-left: auto;
  padding: 4px 12px;
  border: 1px solid var(--c-primary);
  border-radius: 999px;
  background: var(--c-surface);
  color: var(--c-primary-ink);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 0.16s ease, border-color 0.16s ease;

  &:hover:not(:disabled) {
    background: var(--c-primary-soft);
  }

  &:disabled {
    opacity: 0.6;
    cursor: progress;
  }
}

.cd-err {
  width: 100%;
  margin: 0;
  color: var(--c-error, #d84f5b);
  font-size: 12px;
}
</style>
