<script setup lang="ts">
import { computed, ref } from 'vue'
import { caseDocumentFrameHtml, caseResultFrameSandbox, copyPromptCard, renderCaseDocument } from '@/legacy/prototype/detail/caseDocument'
import { caseAnimationFrameHtml, caseAnimationSandbox } from '@/legacy/prototype/detail/animationViewer'
import '@/styles/caseDocument.css'

const props = defineProps<{ name: string; text: string; section: 'guide' | 'result' | 'animation' | 'original' }>()
const width = ref<'desktop' | 'mobile'>('desktop')
const failedImages = ref<string[]>([])
const frameSandbox = computed(() => {
  if (props.section === 'animation') return caseAnimationSandbox
  if (props.section === 'original') return 'allow-scripts allow-forms allow-downloads'
  return props.section === 'result' ? caseResultFrameSandbox(props.text, props.name) : null
})
const preview = computed(() => {
  if (props.section === 'original' || frameSandbox.value !== null) return null
  const body = renderCaseDocument(props.text, props.name, props.section === 'guide')
  return {
    html: body.innerHTML,
    formulas: Array.from(body.querySelectorAll('.case-math-error'), node => node.textContent?.trim() ?? ''),
    missingImageSources: body.querySelectorAll('img:not([src]), img[src=""]').length,
  }
})
const frameHtml = computed(() => props.section === 'animation'
  ? caseAnimationFrameHtml(props.text) : caseDocumentFrameHtml(props.text))

function recordImageError(event: Event) {
  if (!(event.target instanceof HTMLImageElement)) return
  const source = event.target.getAttribute('src')?.trim()
  if (source && !failedImages.value.includes(source)) failedImages.value.push(source)
}

function handleDocumentClick(event: MouseEvent) {
  const target = event.target instanceof Element ? event.target.closest('.dx-prompt-copy') : null
  if (!target) return
  event.preventDefault()
  event.stopPropagation()
  const card = target.closest('.dx-prompt')
  if (card) copyPromptCard(card, target)
}
</script>

<template>
  <section class="document-preview" :aria-label="`${name} 上传预览`">
    <div class="document-preview-bar">
      <strong>{{ name }}</strong>
      <div v-if="section !== 'animation'" class="document-preview-switch" role="group" aria-label="预览宽度">
        <button type="button" :aria-pressed="width === 'desktop'" @click="width = 'desktop'">桌面</button>
        <button type="button" :aria-pressed="width === 'mobile'" @click="width = 'mobile'">手机</button>
      </div>
    </div>
    <div v-if="preview && (preview.formulas.length || preview.missingImageSources || failedImages.length)"
      class="document-preview-issues" role="status">
      <ul>
        <li v-for="(formula, index) in preview.formulas" :key="index">公式无法解析 <code>{{ formula }}</code></li>
        <li v-if="preview.missingImageSources">{{ preview.missingImageSources }} 张图片缺少有效地址</li>
        <li v-for="source in failedImages" :key="source">图片无法加载 <code>{{ source }}</code></li>
      </ul>
    </div>
    <div class="document-preview-surface" :class="{ 'is-mobile': width === 'mobile' }">
      <div v-if="preview" class="case-document" :class="{ 'guide-doc': section === 'guide' }"
        @click="handleDocumentClick" @error.capture="recordImageError" v-html="preview.html"></div>
      <iframe v-else :title="`${name} HTML 预览`" :sandbox="frameSandbox ?? ''"
        :srcdoc="frameHtml" referrerpolicy="no-referrer"></iframe>
    </div>
  </section>
</template>

<style scoped>
.document-preview {
  min-width: 0;
  margin-block: 6px 12px;
  padding: 12px;
  border: 1px solid #d9e8e7;
  border-radius: 10px;
  background: #f6fafc;
}
.document-preview-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
  overflow-wrap: anywhere;
}
.document-preview-switch { display: flex; gap: 4px; }
.document-preview-switch button {
  padding: 5px 10px;
  border: 1px solid #d9e8e7;
  border-radius: 6px;
  color: #22484f;
  background: #fff;
  cursor: pointer;
  transition: background .18s, transform .18s;
}
.document-preview-switch button[aria-pressed="true"] { color: #fff; background: #146c87; }
.document-preview-switch button:active { transform: scale(.96); }
.document-preview-issues {
  margin-bottom: 10px;
  padding: 8px 12px;
  border-radius: 6px;
  color: #874022;
  background: #fff4e8;
  overflow-wrap: anywhere;
}
.document-preview-issues ul { margin: 0; padding-inline-start: 20px; }
.document-preview-surface {
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  max-height: 520px;
  overflow: auto;
  margin-inline: auto;
  border: 1px solid #d9e8e7;
  border-radius: 8px;
  background: #fff;
  transition: width .2s ease;
}
.document-preview-surface.is-mobile { width: 390px; }
.document-preview-surface > .case-document { padding: clamp(12px, 2vw, 24px); }
.document-preview-surface > iframe { display: block; width: 100%; height: 480px; border: 0; }
@media (prefers-reduced-motion: reduce) {
  .document-preview-surface, .document-preview-switch button { transition: none; }
}
</style>
