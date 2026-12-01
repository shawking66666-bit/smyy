<template>
  <section class="video-upload">
    <div class="video-upload-head"><div><strong>讲解视频 <small>选填</small></strong><p>MP4 / WebM 单个文件不超过 100MB 推荐 H.264/AAC 编码的 MP4</p></div><span>{{ busy ? '上传中…' : modelValue ? '已上传' : '未上传' }}</span></div>
    <label class="video-upload-zone" :class="{ busy: busy || disabled }" @dragover.prevent @drop.prevent="dropVideo">
      <input type="file" accept=".mp4,.webm,video/mp4,video/webm" :disabled="busy || disabled" @change="pickVideo" />
      <VideoCamera aria-hidden="true" />
      <strong>{{ modelValue ? '点击或拖入视频替换' : '点击选择或拖入讲解视频' }}</strong>
      <span>有视频时 案例详情默认展示讲解视频</span>
    </label>
    <Transition name="video-file">
      <div v-if="modelValue" class="video-file"><VideoCamera aria-hidden="true" /><b>{{ modelValue.name }}</b><span>{{ (modelValue.size / 1024 / 1024).toFixed(1) }} MB</span><button type="button" :disabled="busy || disabled" @click="removeVideo">移除视频</button></div>
    </Transition>
    <p v-if="error" class="video-error" role="status">{{ error }} <button type="button" @click="removeVideo">不添加视频</button></p>
  </section>
</template>

<script setup lang="ts">
import { VideoCamera } from '@element-plus/icons-vue'
import { outsourcedCaseApi, type CaseVideoInput } from '@/api/outsourcedCases'

const props = defineProps<{ disabled?: boolean }>()
const modelValue = defineModel<CaseVideoInput | null>({ required: true })
const busy = defineModel<boolean>('busy', { required: true })
const error = defineModel<string>('error', { required: true })

async function uploadVideo(file?: File): Promise<void> {
  if (!file || busy.value || props.disabled) return
  error.value = ''
  if (!/\.(mp4|webm)$/i.test(file.name) || !file.size || file.size > 100 * 1024 * 1024) {
    error.value = '请选择非空的 MP4 或 WebM 视频 单文件不能超过 100MB'
    return
  }
  busy.value = true
  try {
    const staged = await outsourcedCaseApi.uploadResultAsset(file, 'video')
    modelValue.value = { name: staged.name, size: staged.size, mime: staged.mime, token: staged.token }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '上传失败 请重新选择视频'
  } finally {
    busy.value = false
  }
}

function pickVideo(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  void uploadVideo(file)
}

function dropVideo(event: DragEvent): void {
  void uploadVideo(event.dataTransfer?.files[0])
}

function removeVideo(): void {
  modelValue.value = null
  error.value = ''
}
</script>

<style scoped>
.video-upload{padding:20px;border:1px solid var(--c-line);border-radius:12px;background:var(--c-surface);animation:videoEnter .2s ease-out}
.video-upload-head{display:flex;justify-content:space-between;gap:16px;margin-bottom:12px}
.video-upload-head strong{font-size:15px}.video-upload-head small{margin-left:6px;color:var(--c-muted);font-size:12px;font-weight:400}
.video-upload-head p,.video-upload-head>span{margin:6px 0 0;color:var(--c-muted);font-size:12px}
.video-upload-head>span{white-space:nowrap;flex-shrink:0}
.video-upload-zone{position:relative;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:9px;min-height:130px;border:1px dashed var(--c-line);border-radius:10px;background:var(--c-bg);cursor:pointer;transition:background .18s,border-color .18s,box-shadow .18s}
.video-upload-zone input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.video-upload-zone svg,.video-file svg{width:22px;height:22px;flex-shrink:0;color:var(--c-primary)}
.video-upload-zone strong{font-size:14px}.video-upload-zone span{font-size:12px;color:var(--c-muted)}
.video-upload-zone:hover,.video-upload-zone:focus-within{border-color:var(--c-primary);box-shadow:0 0 0 2px var(--c-primary-soft)}
.video-upload-zone.busy{opacity:.6;cursor:wait}
.video-file{display:flex;align-items:center;gap:10px;margin-top:12px;font-size:12px}.video-file b{flex:1;min-width:0;overflow-wrap:anywhere}.video-file span{white-space:nowrap;color:var(--c-muted)}
.video-file button{padding:8px;border:1px solid var(--c-line);border-radius:6px;background:var(--c-surface);cursor:pointer;white-space:nowrap;transition:transform .15s,background .15s}.video-file button:hover{background:var(--c-bg)}.video-file button:active{transform:scale(.97)}.video-file button:disabled{opacity:.5;cursor:wait}
.video-error{font-size:12px;color:var(--c-error)}
.video-file-enter-active,.video-file-leave-active{transition:opacity .18s,transform .18s}.video-file-enter-from,.video-file-leave-to{opacity:0;transform:translateY(5px)}
@keyframes videoEnter{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
@media(prefers-reduced-motion:reduce){.video-upload{animation:none}.video-upload-zone,.video-file button,.video-file-enter-active,.video-file-leave-active{transition:none}.video-file button:active{transform:none}}
</style>
