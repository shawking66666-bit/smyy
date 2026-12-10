<template>
  <section class="panel chat">
    <div class="p-head">
      <span>对话</span>
      <span class="count">{{ visibleMessages.length }}</span>
    </div>

    <div ref="scroller" class="p-body" @scroll.passive="onScroll">
      <div v-if="!visibleMessages.length && sandbox.state !== 'running'" class="empty-hint">
        在下面描述你要做的事，或直接贴一段代码让智能体运行。
      </div>

      <div v-for="m in visibleMessages" :key="m.id" class="msg" :class="m.displayRole || m.role">
        <div class="who">{{ m.displayRole === 'system' ? '系统' : m.role === 'user' ? '我' : '智能体' }}</div>
        <div v-if="m.role === 'assistant' && m.displayRole !== 'system'" class="bubble lv-answer" v-html="renderAssistant(m.text)" />
        <div v-else class="bubble">{{ m.text || '…' }}</div>
      </div>

      <div v-if="sandbox.state === 'running'" class="msg assistant">
        <div class="who">智能体</div>
        <div class="bubble typing"><i /><i /><i /></div>
      </div>

      <div v-for="intr in sandbox.interrupts" :key="interruptId(intr)" class="hitl-card">
        <div class="hitl-title">{{ toolName(intr) }}</div>
        <div v-if="intr.message" class="hitl-message">{{ intr.message }}</div>
        <div v-for="item in fields(intr)" :key="item.key" class="hitl-field">
          <label :id="fieldId(intr, item.key, 'label')" :for="item.kind === 'radio-group' || item.kind === 'checkbox-group' ? undefined : fieldId(intr, item.key)">
            {{ item.label || item.key }}<span v-if="item.required" class="required">*</span>
          </label>

          <div v-if="item.kind === 'radio-group'" class="choices" role="group" :aria-labelledby="fieldId(intr, item.key, 'label')">
            <label v-for="option in item.options || []" :key="String(option)" class="choice">
              <input
                type="radio"
                :name="`${interruptId(intr)}-${item.key}`"
                :checked="valueOf(intr, item.key) === option"
                @change="setValue(intr, item.key, option)"
              />
              <span>{{ option }}</span>
            </label>
          </div>
          <!-- other-text：候选 + 末尾「其他」，选中才展开输入框（与原型通道同一套协议） -->
          <div v-else-if="item.kind === 'other-text'" class="choices" role="group" :aria-labelledby="fieldId(intr, item.key, 'label')">
            <label v-for="option in item.options || []" :key="String(option)" class="choice">
              <input
                type="radio"
                :name="`${interruptId(intr)}-${item.key}`"
                :checked="valueOf(intr, item.key) === option"
                @change="setValue(intr, item.key, option)"
              />
              <span>{{ option }}</span>
            </label>
            <label class="choice">
              <input
                type="radio"
                :name="`${interruptId(intr)}-${item.key}`"
                :checked="valueOf(intr, item.key) === OTHER_PICK"
                @change="setValue(intr, item.key, OTHER_PICK)"
              />
              <span>其他</span>
            </label>
            <input
              v-if="valueOf(intr, item.key) === OTHER_PICK"
              class="other-input"
              type="text"
              :value="otherTextOf(intr, item.key)"
              placeholder="请填写具体内容"
              @input="setOtherText(intr, item.key, $event)"
            />
          </div>
          <div v-else-if="item.kind === 'checkbox-group'" class="choices" role="group" :aria-labelledby="fieldId(intr, item.key, 'label')">
            <label v-for="option in item.options || []" :key="String(option)" class="choice">
              <input
                type="checkbox"
                :checked="checked(intr, item.key, option)"
                @change="toggleValue(intr, item.key, option)"
              />
              <span>{{ option }}</span>
            </label>
          </div>
          <select v-else-if="item.kind === 'select'" :id="fieldId(intr, item.key)" :value="String(valueOf(intr, item.key) ?? '')" @change="setFromEvent(intr, item.key, $event)">
            <option value="">请选择</option>
            <option v-for="option in item.options || []" :key="String(option)" :value="String(option)">{{ option }}</option>
          </select>
          <textarea
            v-else-if="item.kind === 'textarea'"
            :id="fieldId(intr, item.key)"
            :value="String(valueOf(intr, item.key) ?? '')"
            :placeholder="item.placeholder"
            rows="3"
            @input="setFromEvent(intr, item.key, $event)"
          />
          <input
            v-else
            :id="fieldId(intr, item.key)"
            :type="item.kind === 'number' ? 'number' : 'text'"
            :value="String(valueOf(intr, item.key) ?? '')"
            :placeholder="item.placeholder"
            :min="item.min"
            :max="item.max"
            :step="item.step"
            @input="setFromEvent(intr, item.key, $event, item.kind === 'number')"
          />
        </div>
        <div class="hitl-actions">
          <button class="btn" :disabled="sandbox.state === 'running'" @click="cancelInterrupt(intr)">取消</button>
          <button class="btn primary" :disabled="sandbox.state === 'running' || !valid(intr)" @click="submitInterrupt(intr)">
            {{ submitLabel(intr) }}
          </button>
        </div>
      </div>

      <div v-if="sandbox.approvalNotice" class="hitl-message" role="status">{{ sandbox.approvalNotice }}</div>
      <div v-if="sandbox.progressText" class="hitl-message" role="status">{{ sandbox.progressText }}</div>
      <div v-if="sandbox.syncError" class="err" role="alert">{{ sandbox.syncError }}</div>
      <div v-if="sandbox.runError" class="err" role="alert">{{ sandbox.runError }}</div>
    </div>

    <Transition name="new-message">
      <button v-if="showNewMessages" type="button" class="new-messages" @click="jumpToLatest">
        查看新消息 <ArrowDown aria-hidden="true" />
      </button>
    </Transition>

    <div class="p-foot">
      <Transition name="composer-control" appear>
      <div class="sandbox-composer">
      <textarea
        v-model="draft"
        class="input"
        rows="3"
        aria-label="沙箱对话消息"
        placeholder="例如：把附件 1 读进来，按 144 段做数据清洗"
        :disabled="sandbox.interrupts.length > 0"
        @keydown="onEnter"
      />
      <div class="actions">
        <span class="tip">Enter 发送 · Shift+Enter 换行<span v-if="sandbox.interrupts.length"> · 请先处理上方确认</span></span>
        <Transition name="composer-control"><button v-if="sandbox.state === 'running'" type="button" class="btn" @click="sandbox.stop()"><VideoPause aria-hidden="true" />停止</button></Transition>
        <button type="button" class="btn primary" :disabled="!canSend" @click="submit">发送<Position aria-hidden="true" /></button>
      </div>
      </div>
      </Transition>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowDown, Position, VideoPause } from '@element-plus/icons-vue'
import { handleChatEnter } from '@/utils/chatEnter'
import { useProblemSessionStore } from '@/stores/problemSession'
import { useSandboxStore } from '@/stores/sandbox'
import { OTHER_PICK } from '@/utils/analysis/gate'
import type { AguiInterrupt } from '@/types/agui'
import { createChatDisplay } from '@/utils/analysis/live/display'
import { mdToHtml } from '@/utils/analysis/live/render'

function renderAssistant(text?: string): string {
  const raw = text?.trim()
  return raw ? mdToHtml(raw) : '<p>…</p>'
}

/** 「其他」文本在草稿里的键后缀（内部键，提交前由 valuesOf 剥掉） */
const OTHER_SUFFIX = '__other_text'

interface HitlItem {
  key: string
  label?: string
  kind?: string
  options?: unknown[]
  required?: boolean
  placeholder?: string
  initialValue?: unknown
  min?: number
  max?: number
  step?: number
}

const props = withDefaults(defineProps<{ prefill?: string }>(), { prefill: '' })
const sandbox = useSandboxStore()
const displayMessages = createChatDisplay()
const visibleMessages = computed(() => displayMessages(sandbox.messages, sandbox.state === 'running'))
const ps = useProblemSessionStore()
const draft = ref(props.prefill)
const scroller = ref<HTMLElement | null>(null)
const showNewMessages = ref(false)
const hitlDrafts = ref<Record<string, Record<string, unknown>>>({})

watch(() => props.prefill, (v) => { if (v) draft.value = v })
const canSend = computed(() => draft.value.trim().length > 0 && sandbox.state !== 'running' && sandbox.interrupts.length === 0)

function interruptId(intr: AguiInterrupt): string { return intr.id || intr.interruptId || '' }
function fieldId(intr: AguiInterrupt, key: string, suffix = 'input'): string {
  return `hitl-${encodeURIComponent(interruptId(intr))}-${encodeURIComponent(key)}-${suffix}`
}
function toolName(intr: AguiInterrupt): string {
  const name = intr.metadata?.toolName
  return typeof name === 'string' && name ? name : '智能体需要确认'
}

function toolInput(intr: AguiInterrupt): Record<string, unknown> {
  const raw = intr.metadata?.toolInput ?? intr.metadata?.toolContent
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch { /* 后端只给了提示文本时，仍显示确认卡 */ }
  }
  return {}
}

function fields(intr: AguiInterrupt): HitlItem[] {
  const input = toolInput(intr)
  const pages = input.pages
  if (Array.isArray(pages)) {
    return pages.flatMap((page) => {
      if (!page || typeof page !== 'object') return []
      const items = (page as Record<string, unknown>).items
      return Array.isArray(items) ? items.filter((item): item is HitlItem => Boolean(item && typeof item === 'object' && typeof (item as Record<string, unknown>).key === 'string')) : []
    })
  }

  // 基础 ui_form 传的是 JSON Schema，而不是 ui_form_advanced 的 pages。
  // 这里把常用 schema 类型转换成同一套轻量控件，保证基础表单也能 resume。
  const rawSchema = input.schema ?? input.inputSchema
  const schema = parseObject(rawSchema)
  const properties = schema?.properties
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return []
  const required = new Set(Array.isArray(schema.required) ? schema.required.filter((v): v is string => typeof v === 'string') : [])
  return Object.entries(properties as Record<string, unknown>).flatMap(([key, raw]) => {
    const prop = parseObject(raw)
    if (!prop) return []
    const enumValues = Array.isArray(prop.enum) ? prop.enum : undefined
    const type = typeof prop.type === 'string' ? prop.type : ''
    const items = parseObject(prop.items)
    const itemEnum = items && Array.isArray(items.enum) ? items.enum : undefined
    const kind = enumValues ? 'select' : type === 'array' && itemEnum ? 'checkbox-group' : type === 'number' || type === 'integer' ? 'number' : type === 'string' && prop.format === 'textarea' ? 'textarea' : type === 'boolean' ? 'radio-group' : 'text'
    const options = enumValues ?? itemEnum ?? (type === 'boolean' ? [true, false] : undefined)
    return [{
      key,
      label: typeof prop.title === 'string' ? prop.title : key,
      kind,
      options,
      required: required.has(key),
      placeholder: typeof prop.description === 'string' ? prop.description : undefined,
      initialValue: prop.default,
      min: typeof prop.minimum === 'number' ? prop.minimum : undefined,
      max: typeof prop.maximum === 'number' ? prop.maximum : undefined,
      step: typeof prop.multipleOf === 'number' ? prop.multipleOf : undefined,
    }]
  })
}

function parseObject(raw: unknown): Record<string, any> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, any> : null
    } catch { /* 非 JSON 的提示文本 */ }
  }
  return null
}
function draftFor(intr: AguiInterrupt): Record<string, unknown> {
  const id = interruptId(intr)
  if (!hitlDrafts.value[id]) {
    const initial: Record<string, unknown> = {}
    for (const item of fields(intr)) if (item.initialValue !== undefined) initial[item.key] = item.initialValue
    hitlDrafts.value[id] = initial
  }
  return hitlDrafts.value[id]
}
function valueOf(intr: AguiInterrupt, key: string): unknown { return draftFor(intr)[key] }
function setValue(intr: AguiInterrupt, key: string, value: unknown): void { draftFor(intr)[key] = value }

/** other-text 的「其他」文本单独存一份，不混进要提交的字段里 */
function otherTextOf(intr: AguiInterrupt, key: string): string {
  return String(draftFor(intr)[key + OTHER_SUFFIX] ?? '')
}
function setOtherText(intr: AguiInterrupt, key: string, event: Event): void {
  setValue(intr, key + OTHER_SUFFIX, (event.target as HTMLInputElement).value)
}

/**
 * 要提交的字段值：按 schema 白名单重建（丢掉 __other 这类内部键），
 * 未填的补 null —— undefined 会被 JSON.stringify 整段丢掉，智能体那边就成「没问过」。
 */
function valuesOf(intr: AguiInterrupt): Record<string, unknown> {
  const draft = draftFor(intr)
  const out: Record<string, unknown> = {}
  for (const item of fields(intr)) {
    let v = draft[item.key]
    if (item.kind === 'other-text' && v === OTHER_PICK) v = String(draft[item.key + OTHER_SUFFIX] ?? '').trim()
    out[item.key] = v === undefined ? null : v
  }
  return out
}
function setFromEvent(intr: AguiInterrupt, key: string, event: Event, numberValue = false): void {
  const target = event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  setValue(intr, key, numberValue && target.value !== '' ? Number(target.value) : target.value)
}
function checked(intr: AguiInterrupt, key: string, option: unknown): boolean {
  const value = valueOf(intr, key)
  return Array.isArray(value) && value.includes(option)
}
function toggleValue(intr: AguiInterrupt, key: string, option: unknown): void {
  const current = Array.isArray(valueOf(intr, key)) ? [...(valueOf(intr, key) as unknown[])] : []
  const index = current.indexOf(option)
  if (index >= 0) current.splice(index, 1)
  else current.push(option)
  setValue(intr, key, current)
}
function valid(intr: AguiInterrupt): boolean {
  return fields(intr).every((item) => {
    const value = valueOf(intr, item.key)
    const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0)
    if (empty) return !item.required
    /* 选了「其他」但没写内容 = 还没答，按钮保持禁用 */
    if (item.kind === 'other-text' && value === OTHER_PICK) return otherTextOf(intr, item.key).trim() !== ''
    return true
  })
}
function submitLabel(intr: AguiInterrupt): string {
  const label = toolInput(intr).submitLabel
  return typeof label === 'string' && label ? label : toolName(intr) === 'ui_gate' ? '提交审批' : '提交'
}
function submitInterrupt(intr: AguiInterrupt): void {
  const name = toolName(intr)
  const values = valuesOf(intr)
  const payload = name === 'ui_gate' || name === 'ui_form' || name === 'ui_form_advanced'
    ? { output: JSON.stringify(values) }
    : { approved: values['decision'] === '通过' }
  void sandbox.resumeInterrupt(interruptId(intr), payload)
}
function cancelInterrupt(intr: AguiInterrupt): void {
  void sandbox.resumeInterrupt(interruptId(intr), { approved: false }, 'cancelled')
}

function submit(): void {
  if (!canSend.value) return
  const text = draft.value
  draft.value = ''
  const runId = ps.beginRun(sandbox.problemId)
  void sandbox.send(text, { threadId: sandbox.sessionId, runId })
}

/** Enter 发送：中文输入法选词时的 Enter 属于输入法，不是发送指令 */
function onEnter(event: KeyboardEvent): void {
  handleChatEnter(event, submit)
}

function nearBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight < 64
}

function onScroll(): void {
  if (scroller.value && nearBottom(scroller.value)) showNewMessages.value = false
}

function jumpToLatest(): void {
  if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  showNewMessages.value = false
}

watch(() => [visibleMessages.value.length, visibleMessages.value.at(-1)?.text, sandbox.state, sandbox.interrupts.length, sandbox.runError], async () => {
  const el = scroller.value
  if (!el) return
  const follow = nearBottom(el)
  const oldHeight = el.scrollHeight
  await nextTick()
  if (el !== scroller.value) return
  if (follow) jumpToLatest()
  else if (el.scrollHeight > oldHeight) showNewMessages.value = true
})
</script>
<style scoped lang="scss">
@use '@/styles/chatComposer.scss' as chat;
.panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--c-surface);
  border: 1px solid var(--c-line);
  border-radius: 16px;
  box-shadow: var(--shadow-card);
  overflow: hidden;
}

.p-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background: #fafdfd;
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

.new-messages {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: center;
  flex-shrink: 0;
  margin: 4px 0;
  padding: 6px 14px;
  border: 1px solid var(--c-line-strong);
  border-radius: 999px;
  background: var(--c-surface);
  color: var(--c-primary-ink);
  font-size: 12px;
  box-shadow: var(--shadow-card);
  transition: transform 0.16s ease, background 0.16s ease;

  &:hover { background: var(--c-primary-soft); transform: translateY(-1px); }
  &:active { transform: scale(0.98); }
  &:focus-visible { outline: 2px solid var(--c-primary); outline-offset: 2px; }
  svg { width: 14px; height: 14px; }
}

.new-message-enter-active, .new-message-leave-active { transition: opacity 0.16s ease, transform 0.16s ease; }
.new-message-enter-from, .new-message-leave-to { opacity: 0; transform: translateY(6px); }

.msg {
  margin-bottom: 14px;

  .who {
    margin-bottom: 4px;
    color: var(--c-muted);
    font-size: 11px;
  }

  .bubble {
    padding: 9px 13px;
    border-radius: 16px;
    font-size: 13px;
    line-height: 1.7;
    white-space: pre-wrap;
    word-break: break-word;
  }

  &.user .bubble {
    background: linear-gradient(135deg, #139585 0%, #0d7a72 100%);
    border-radius: 16px 4px 16px 16px;
    color: #fff;
    box-shadow: 0 3px 12px -3px rgb(13 122 114 / 28%);
  }

  &.assistant .bubble {
    padding: 12px 15px;
    background: #fff;
    color: #24434d;
    border: 1px solid var(--c-line);
    border-radius: 4px 16px 16px 16px;
    box-shadow: var(--shadow-card);
    font-size: 13.5px;
    line-height: 1.78;

    &.lv-answer {
      white-space: normal;
      :deep(p) { margin: 0 0 8px; }
      :deep(> :first-child) { margin-top: 0; }
      :deep(> :last-child) { margin-bottom: 0; }
      :deep(strong) { color: var(--c-ink); font-weight: 700; }
      :deep(a) { color: var(--c-primary-ink); text-decoration: underline; text-underline-offset: 2px; }
      :deep(.lv-h) { margin: 14px 0 7px; color: var(--c-ink); font-weight: 750; line-height: 1.42; }
      :deep(h3.lv-h) {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 15px;
        color: var(--c-primary-ink);
        padding-bottom: 5px;
        border-bottom: 1px solid #e6f2f1;
      }
      :deep(h3.lv-h::before) {
        content: '';
        width: 3.5px;
        height: 1em;
        border-radius: 999px;
        background: linear-gradient(180deg, #12a594 0%, #1e9fc4 100%);
        flex: 0 0 3.5px;
      }
      :deep(h4.lv-h) { display: flex; align-items: center; gap: 7px; font-size: 14px; color: var(--c-ink); margin: 12px 0 6px; }
      :deep(h4.lv-h::before) { content: ''; width: 3px; height: 0.9em; border-radius: 999px; background: #2ec4b0; flex: 0 0 3px; }
      :deep(h5.lv-h), :deep(h6.lv-h) { font-size: 13px; color: #2c4f5a; margin: 10px 0 5px; }
      :deep(.lv-ul) { list-style: none; margin: 6px 0 10px; padding-left: 0; }
      :deep(.lv-ul > li) { position: relative; padding-left: 17px; margin: 4px 0; }
      :deep(.lv-ul > li::before) {
        content: '';
        position: absolute;
        left: 5px;
        top: 0.72em;
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: var(--c-primary);
      }
      :deep(.lv-ol) { list-style: decimal; margin: 6px 0 10px; padding-left: 20px; }
      :deep(.lv-ol > li) { padding-left: 2px; margin: 4px 0; }
      :deep(math) {
        font-family: var(--font-math, "Cambria Math", "STIX Two Math", "Latin Modern Math", "Segoe UI Symbol", "Apple Symbols", math, serif);
        font-size: 1.04em;
        line-height: 1.35;
      }
      :deep(.lv-math) {
        display: block;
        max-width: 100%;
        overflow-x: auto;
        margin: 0.5em 0;
        padding: 0.25em 0;
        text-align: center;
      }
      :deep(.lv-code) {
        position: relative;
        margin: 8px 0;
        padding: 10px 12px;
        border: 1px solid #1e3d45;
        border-radius: 10px;
        background: #10262c;
        color: #dbeeed;
        font-family: var(--font-mono);
        font-size: 12px;
        line-height: 1.65;
        overflow-x: auto;
        white-space: pre;
        word-break: normal;
        tab-size: 4;
      }
      :deep(.lv-code[data-lang]) { padding-top: 28px; }
      :deep(.lv-code[data-lang]::before) {
        content: attr(data-lang);
        position: absolute;
        top: 6px;
        right: 10px;
        padding: 1px 6px;
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.08);
        color: #8ec5c0;
        font-size: 10px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
      }
      :deep(.lv-code code) { padding: 0; border-radius: 0; background: transparent; color: inherit; font-size: inherit; }
      :deep(:not(pre) > code) {
        padding: 1.5px 5px;
        border-radius: 5px;
        background: #eef6f5;
        color: #0b6e68;
        font-family: var(--font-mono);
        font-size: 0.9em;
      }
      :deep(.lv-quote) {
        margin: 8px 0 10px;
        padding: 8px 12px;
        border-left: 3.5px solid #12a594;
        border-radius: 0 10px 10px 0;
        background: #f2faf8;
        color: #2d5560;
        font-size: 13px;
        line-height: 1.72;
      }
      :deep(.lv-quote p) { margin: 0 0 4px; }
      :deep(.lv-quote p:last-child) { margin-bottom: 0; }
      :deep(.lv-hr) { border: 0; border-top: 1px solid #dfeceb; margin: 12px 0; }
      :deep(.lv-table-wrap) {
        margin: 8px 0 10px;
        border: 1px solid #d8ebe9;
        border-radius: 10px;
        overflow-x: auto;
        background: #fff;
        box-shadow: 0 1px 4px rgba(11, 110, 104, 0.04);
      }
      :deep(.lv-table) {
        width: 100%;
        margin: 0;
        border-collapse: collapse;
        font-size: 12.2px;
        font-variant-numeric: tabular-nums;
      }
      :deep(.lv-table th), :deep(.lv-table td) {
        border: 0;
        border-bottom: 1px solid #eaf4f3;
        padding: 7px 10px;
        text-align: left;
        vertical-align: top;
      }
      :deep(.lv-table th) { background: #effaf8; color: #0b6e68; font-weight: 700; white-space: nowrap; border-bottom: 1px solid #d8ebe9; }
      :deep(.lv-table tbody tr:nth-child(even) td) { background: #fafdfd; }
      :deep(.lv-table tbody tr:hover td) { background: #f2faf8; }
      :deep(.lv-table tbody tr:last-child td) { border-bottom: 0; }
    }
  }

  &.system .bubble {
    color: var(--c-muted);
    border-left: 2px solid var(--c-line);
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
  @include chat.field;
}
.sandbox-composer { @include chat.surface; }
.sandbox-composer .btn { @include chat.action; }
.composer-control-enter-active, .composer-control-leave-active { transition: opacity .18s, transform .18s; }
.composer-control-enter-from, .composer-control-leave-to { opacity: 0; transform: translateY(6px); }
@media (prefers-reduced-motion: reduce) {
  .composer-control-enter-active, .composer-control-leave-active { transition: none; }
  .composer-control-enter-from, .composer-control-leave-to { transform: none; }
}

.actions {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px 12px;
  flex-wrap: wrap;

  .tip {
    color: var(--c-muted);
    font-size: 11px;
    margin-right: auto;
  }
}

.hitl-card {
  margin: 12px 0;
  padding: 13px 14px;
  border: 1px solid var(--c-line);
  border-left: 3.5px solid var(--c-primary);
  border-radius: 16px;
  background: #f6fcfb;
  box-shadow: var(--shadow-card);
}

.hitl-title {
  color: var(--c-primary-ink);
  font-size: 13px;
  font-weight: 600;
}

.hitl-message {
  margin-top: 5px;
  color: var(--c-ink-2);
  font-size: 12px;
  white-space: pre-wrap;
}

.hitl-field {
  margin-top: 10px;

  > label {
    display: block;
    margin-bottom: 4px;
    color: var(--c-ink-2);
    font-size: 12px;
    font-weight: 600;
  }

  input:not([type='radio']):not([type='checkbox']),
  textarea,
  select {
    width: 100%;
    padding: 6px 8px;
    border: 1px solid var(--c-line-strong);
    border-radius: var(--radius-sm);
    background: var(--c-surface);
    color: var(--c-ink);
    font: inherit;
    font-size: 12px;
  }

  textarea { resize: vertical; }
}

.required { margin-left: 2px; color: var(--c-error); }
.choices { display: flex; flex-wrap: wrap; gap: 8px; }
.choice { display: inline-flex; align-items: center; gap: 4px; color: var(--c-ink-2); font-size: 12px; }
/* other-text 的补充输入框：独占一行跟在候选后面 */
.other-input { flex: 1 1 100%; }
.hitl-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }

@media (prefers-reduced-motion: reduce) {
  .typing i { animation: none; }
  .new-messages { transition: none; }
  .new-messages:hover, .new-messages:active { transform: none; }
  .new-message-enter-active, .new-message-leave-active { transition: none; }
}
</style>
