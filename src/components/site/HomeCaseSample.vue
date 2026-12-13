<template>
  <div class="home-case-samples">
    <button class="chip home-case-sample" type="button" :disabled="loading" @click="fillSample">
      {{ loading ? '正在填入题目与附件…' : '2026 国赛 C 题 · 微网电力调控（填入题目与附件）' }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { getAnalysisHooks } from '@/legacy/prototype/hooks'
import { attachStripRender } from '@/legacy/prototype/workbench/attachments'
import { autoGrow, toast } from '@/legacy/prototype/shared/dom'
import { fetchAttachmentMaxBytes } from '@/api/attachment'

interface SampleManifest {
  title: string
  files: { name: string; path: string; kind: 'problem' | 'data' }[]
}
const loading = ref(false)
const sampleBase = `${import.meta.env.BASE_URL}samples/2026-national-c/`

async function fillSample(): Promise<void> {
  if (loading.value) return
  loading.value = true
  try {
    const hooks = getAnalysisHooks()
    if (!hooks) throw new Error('附件通道尚未准备好 请稍后重试')
    const manifestResponse = await fetch(`${sampleBase}manifest.json`)
    if (!manifestResponse.ok) throw new Error('示例题目暂时无法加载 请稍后重试')
    const manifest: SampleManifest = await manifestResponse.json()
    const held = hooks.heldList('home')
    const pending = manifest.files.filter(file => !held.some(item => item.name === file.name && item.kind === file.kind))
    const [files, maxBytes] = await Promise.all([
      Promise.all(pending.map(async file => {
        const response = await fetch(sampleBase + encodeURIComponent(file.path))
        if (!response.ok) throw new Error(`${file.name} 加载失败`)
        return { file: new File([await response.blob()], file.name, { lastModified: 0 }), kind: file.kind }
      })),
      fetchAttachmentMaxBytes(),
    ])
    const input = document.getElementById('home-input') as HTMLTextAreaElement | null
    if (!input) return
    const problem = files.filter(item => item.kind === 'problem').map(item => item.file)
    const data = files.filter(item => item.kind === 'data').map(item => item.file)
    const acceptedProblem = hooks.holdFiles('home', problem, 'problem', maxBytes)
    const acceptedData = hooks.holdFiles('home', data, 'data', maxBytes)
    input.value = `请开始解答 ${manifest.title}，题目与数据见附件。`
    input.dispatchEvent(new Event('input', { bubbles: true }))
    autoGrow(input)
    attachStripRender('home')
    input.focus({ preventScroll: true })
    input.setSelectionRange(0, 0)
    input.scrollTop = 0
    input.scrollLeft = 0
    const rejected = [...acceptedProblem.rejected, ...acceptedData.rejected]
    toast(rejected.length ? `部分文件未通过校验：${rejected.join('；')}` : 'C 题与附件已填入 点击“开始演易”即可继续', '')
  } catch (error) {
    toast(error instanceof Error ? error.message : '示例加载失败 请稍后重试', '')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.home-case-samples{display:flex;justify-content:flex-start;width:100%;max-width:820px}
.home-case-sample{
  max-width:100%;white-space:normal;text-align:left;
  padding:7px 16px;
  border-color:var(--c-line);
  background:rgba(255,255,255,.92);
  color:var(--c-primary-ink);
  font-weight:600;
  box-shadow:var(--shadow-card);
  transition:background .18s,border-color .18s,color .18s,transform .18s,box-shadow .18s
}
.home-case-sample:hover:not(:disabled){
  background:var(--c-primary-soft);
  border-color:var(--c-primary);
  transform:translateY(-1px);
  box-shadow:var(--shadow-sm)
}
.home-case-sample:active:not(:disabled){transform:scale(.98)}
.home-case-sample:disabled{opacity:.65;cursor:wait}
@media(prefers-reduced-motion:reduce){.home-case-sample{transition:none}.home-case-sample:hover:not(:disabled){transform:none}}
</style>
