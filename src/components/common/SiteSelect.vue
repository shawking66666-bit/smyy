<!--
  站内风格下拉选择器（案例管理用）。

  为什么不用原生 <select>：原生弹层是浏览器绘制的，暗色系统主题下会跟站点的
  浅色青绿风格完全脱节（用户 2026-10-22 报「弹出的选项 UI 太丑」）。
  这里用按钮 + 自绘面板，样式走站点 tokens（#12a594 / #cfe0df / #f1f8f7），
  面板 Teleport 到 body 并用 fixed 定位 —— 因为案例表单的滚动容器有 overflow，
  面板放在里面会被裁掉一半。

  交互：点击开合、点外部关闭、Esc 关闭、滚动/缩放时跟随触发器重新定位。
-->
<template>
  <div ref="root" class="site-select" :class="{ open, disabled }">
    <button
      type="button"
      class="ss-trigger"
      :disabled="disabled"
      :aria-expanded="open"
      :aria-controls="open ? panelId : undefined"
      aria-haspopup="listbox"
      @click="toggle"
      @keydown="onTriggerKey"
    >
      <span class="ss-value" :class="{ placeholder: !modelValue }">{{ display }}</span>
      <svg aria-hidden="true" class="ss-caret" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </button>

    <Teleport to="body">
      <Transition name="select-picker">
      <div v-if="open" :id="panelId" ref="panel" class="ss-panel" :style="panelStyle" role="listbox" :aria-label="placeholder" tabindex="-1" @keydown="onPanelKey">
        <button v-if="allowEmpty" type="button" role="option" :aria-selected="!modelValue" tabindex="-1" class="ss-opt" :class="{ active: !modelValue }" @click="pick('')">
          <span>{{ emptyLabel }}</span>
          <svg v-if="!modelValue" class="ss-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M20 6L9 17l-5-5" /></svg>
        </button>
        <div
          v-for="opt in options"
          :key="opt"
          class="ss-row"
          :class="{ active: opt === modelValue }"
        >
          <button
            type="button"
            role="option"
            :aria-selected="opt === modelValue"
            tabindex="-1"
            class="ss-opt"
            @click="pick(opt)"
          >
            <span>{{ opt }}</span>
            <svg v-if="opt === modelValue" class="ss-check" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M20 6L9 17l-5-5" /></svg>
          </button>
          <button
            v-if="removable"
            type="button"
            class="ss-remove"
            :aria-label="`删除选项 ${opt}`"
            :title="`删除「${opt}」`"
            @click.stop="remove(opt)"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        <div v-if="!options.length && !allowEmpty" class="ss-empty">暂无可选项</div>
        <div v-if="allowCustom" class="ss-sep"></div>
        <button v-if="allowCustom" type="button" role="option" :aria-selected="false" tabindex="-1" class="ss-opt ss-custom" @click="chooseCustom">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
          <span>{{ customLabel }}</span>
        </button>
      </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { computed, getCurrentInstance, nextTick, onBeforeUnmount, ref } from 'vue'

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: string[]
    placeholder?: string
    disabled?: boolean
    allowEmpty?: boolean
    emptyLabel?: string
    allowCustom?: boolean
    customLabel?: string
    /** 每个选项右侧显示删除按钮（案例管理的标签维护用）。 */
    removable?: boolean
  }>(),
  {
    placeholder: '请选择',
    disabled: false,
    allowEmpty: false,
    emptyLabel: '不选择',
    allowCustom: false,
    customLabel: '手动输入',
    removable: false,
  },
)

const emit = defineEmits<{
  (e: 'update:modelValue', value: string): void
  (e: 'custom'): void
  (e: 'remove', value: string): void
}>()

const root = ref<HTMLElement | null>(null)
const panelId = `site-select-${getCurrentInstance()!.uid}`
const panel = ref<HTMLElement | null>(null)
const open = ref(false)
const rect = ref<{ left: number; top: number; width: number; maxHeight: number }>({ left: 0, top: 0, width: 0, maxHeight: 260 })

const display = computed(() => props.modelValue || props.placeholder)
const panelStyle = computed(() => ({
  left: `${rect.value.left}px`,
  top: `${rect.value.top}px`,
  width: `${rect.value.width}px`,
  maxHeight: `${rect.value.maxHeight}px`,
}))

function place(): void {
  const el = root.value
  if (!el) return
  const box = el.getBoundingClientRect()
  const below = window.innerHeight - box.bottom - 16
  const above = box.top - 16
  const useAbove = below < 180 && above > below
  const maxHeight = Math.max(140, Math.min(280, useAbove ? above : below))
  const height = Math.min(maxHeight, (props.options.length + (props.allowCustom ? 2 : 0) + (props.allowEmpty ? 1 : 0)) * 38 + 14)
  rect.value = {
    left: box.left,
    top: useAbove ? Math.max(8, box.top - height - 6) : box.bottom + 6,
    width: box.width,
    maxHeight,
  }
}

function onDocPointer(event: PointerEvent): void {
  const target = event.target as Node | null
  if (!target) return
  if (root.value?.contains(target) || panel.value?.contains(target)) return
  close()
}

function onViewportChange(): void {
  if (open.value) place()
}

function bind(): void {
  document.addEventListener('pointerdown', onDocPointer, true)
  window.addEventListener('scroll', onViewportChange, true)
  window.addEventListener('resize', onViewportChange)
}

function unbind(): void {
  document.removeEventListener('pointerdown', onDocPointer, true)
  window.removeEventListener('scroll', onViewportChange, true)
  window.removeEventListener('resize', onViewportChange)
}

function toggle(): void {
  if (props.disabled) return
  if (open.value) {
    close()
    return
  }
  place()
  open.value = true
  bind()
}

function close(restoreFocus = false): void {
  if (!open.value) return
  open.value = false
  unbind()
  if (restoreFocus) root.value?.querySelector<HTMLButtonElement>('.ss-trigger')?.focus({ preventScroll: true })
}

async function onTriggerKey(event: KeyboardEvent): Promise<void> {
  if (event.key === 'Escape') { event.stopPropagation(); close(true); return }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  event.preventDefault()
  if (props.disabled) return
  if (!open.value) toggle()
  await nextTick()
  const options = panel.value!.querySelectorAll<HTMLButtonElement>('.ss-opt')
  const selected = panel.value!.querySelector<HTMLButtonElement>('.ss-row.active .ss-opt, .ss-opt.active')
  const initial = selected || options[event.key === 'ArrowUp' ? options.length - 1 : 0] || panel.value
  initial?.focus()
}

function onPanelKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return }
  if (event.key === 'Tab') { close(true); return }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const options = Array.from(panel.value!.querySelectorAll<HTMLButtonElement>('.ss-opt'))
  const current = options.indexOf(document.activeElement as HTMLButtonElement)
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
    : Math.max(0, Math.min(options.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)))
  options[index]?.focus({ preventScroll: true })
  options[index]?.scrollIntoView({ block: 'nearest' })
}

function pick(value: string): void {
  emit('update:modelValue', value)
  close(true)
}

function remove(value: string): void {
  emit('remove', value)
}

function chooseCustom(): void {
  close(true)
  emit('custom')
}

onBeforeUnmount(unbind)
</script>

<style scoped>
.site-select {
  width: 100%;
  min-width: 0;
}
.ss-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: #fbfefe;
  border: 1px solid #cfe0df;
  border-radius: 10px;
  color: #15333a;
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;
}
.ss-trigger:hover {
  border-color: #9ed5ce;
}
.ss-trigger:focus-visible {
  outline: none;
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgba(18, 165, 148, 0.14);
}
.site-select.open .ss-trigger {
  border-color: #12a594;
  box-shadow: 0 0 0 3px rgba(18, 165, 148, 0.14);
}
.ss-trigger:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.ss-value {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ss-value.placeholder {
  color: #93a7ad;
  font-weight: 500;
}
.ss-caret {
  flex: none;
  color: #7d9298;
  transition: transform 0.16s ease;
}
.site-select.open .ss-caret {
  transform: rotate(180deg);
  color: #0b887b;
}
</style>

<style>
/* 面板被 Teleport 到 body：scoped 选择器带不到它，用非 scoped 但以 .ss-panel 前缀收窄 */
.ss-panel {
  position: fixed;
  z-index: 3000;
  overflow: auto;
  padding: 6px;
  background: #ffffff;
  border: 1px solid var(--c-line, #d9e8e7);
  border-radius: 12px;
  box-shadow: 0 14px 36px -10px rgb(24 50 56 / 20%);
  font-family: var(--font-sans, 'Microsoft YaHei', sans-serif);
}
.ss-panel .ss-row {
  display: flex;
  align-items: center;
  border-radius: 8px;
}
.ss-panel .ss-row:hover, .ss-panel .ss-row:focus-within {
  background: #f1f8f7;
}
.ss-panel .ss-row.active {
  background: #eaf5f2;
}
.ss-panel .ss-opt {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #25464d;
  font-size: 13px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.ss-panel .ss-row.active .ss-opt {
  color: #08796f;
}
.ss-panel .ss-remove {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  margin-right: 6px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: #8ba3a8;
  cursor: pointer;
  transition: background-color 140ms, color 140ms;
}
.ss-panel .ss-remove:hover, .ss-panel .ss-remove:focus-visible {
  background: #fdeceb;
  color: #c0392b;
  outline: none;
}
.ss-panel .ss-opt > span {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ss-panel .ss-opt:hover, .ss-panel .ss-opt:focus-visible {
  background: #f1f8f7;
}
.ss-panel .ss-row .ss-opt:hover, .ss-panel .ss-row .ss-opt:focus-visible {
  background: transparent;
}
.ss-panel .ss-opt.active {
  background: #eaf5f2;
  color: #08796f;
  font-weight: 600;
}
.ss-panel .ss-check {
  flex: none;
  color: #0b887b;
}
.ss-panel .ss-empty {
  padding: 12px 10px;
  color: #93a7ad;
  font-size: 12px;
}
.ss-panel .ss-sep {
  height: 1px;
  margin: 6px 4px;
  background: #e6efee;
}
.ss-panel .ss-custom {
  color: #0b887b;
}
.ss-panel .ss-opt { transition: background-color 140ms, color 140ms; }
.ss-panel .ss-opt:focus-visible { outline: 2px solid var(--c-primary-ink, #0b6e68); outline-offset: -2px; }
.select-picker-enter-active { transition: opacity 160ms, transform 180ms var(--ease-ui, ease-out); }
.select-picker-leave-active { transition: opacity 100ms, transform 120ms ease-in; pointer-events: none; }
.select-picker-enter-from,.select-picker-leave-to { opacity: 0; transform: translateY(-4px) scale(.98); }
@media (prefers-reduced-motion: reduce) {
  .select-picker-enter-active,.select-picker-leave-active { transition: opacity 100ms; }
  .select-picker-enter-from,.select-picker-leave-to { transform: none; }
}
</style>
