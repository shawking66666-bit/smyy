<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { ArrowDown, SwitchButton, User } from '@element-plus/icons-vue'
import { useUserStore } from '@/stores/user'

defineEmits<{ logout: [] }>()
const userStore = useUserStore()
const username = computed(() => userStore.user?.username || userStore.displayName)
const open = ref(false)
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const menuId = 'user-account-menu'

function dismiss(event: PointerEvent): void {
  if (!root.value?.contains(event.target as Node)) open.value = false
}

function closeWithKeyboard(): void {
  open.value = false
  trigger.value?.focus()
}

onMounted(() => document.addEventListener('pointerdown', dismiss))
onBeforeUnmount(() => document.removeEventListener('pointerdown', dismiss))
</script>

<template>
  <div ref="root" class="user-menu" @keydown.esc.stop.prevent="closeWithKeyboard">
    <button ref="trigger" class="user-trigger nav-user" type="button" :title="username"
      :aria-expanded="open" :aria-controls="menuId" @click="open = !open">
      <User aria-hidden="true" /><span>{{ username }}</span><ArrowDown class="chevron" :class="{ expanded: open }" aria-hidden="true" />
    </button>
    <Transition name="user-menu">
      <nav v-if="open" :id="menuId" class="user-dropdown" aria-label="账号选项">
        <RouterLink class="user-option" to="/account" @click="open = false"><User aria-hidden="true" />个人中心</RouterLink>
        <button class="user-option logout-option" type="button" @click="open = false; $emit('logout')"><SwitchButton aria-hidden="true" />退出</button>
      </nav>
    </Transition>
  </div>
</template>

<style scoped>
.user-menu { position: relative; flex-shrink: 0; }
.user-menu .user-trigger { display: inline-flex; align-items: center; gap: 8px; max-width: 210px; padding: 8px 12px; border: 1px solid transparent; border-radius: 10px; background: transparent; color: var(--c-primary-ink); font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; transition: background .18s, border-color .18s, transform .18s; }
.user-menu .user-trigger:hover, .user-menu .user-trigger[aria-expanded="true"] { background: var(--c-primary-soft); border-color: var(--c-line); }
.user-menu .user-trigger:active { transform: scale(.97); }
.user-menu svg { width: 16px; height: 16px; flex-shrink: 0; }
.user-trigger > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.user-menu .chevron { width: 12px; height: 12px; transition: transform .2s; }
.chevron.expanded { transform: rotate(180deg); }
.user-menu .user-dropdown { position: absolute; top: calc(100% + 8px); right: 0; z-index: 80; display: grid; gap: 4px; width: 158px; margin: 0; padding: 6px; border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-surface); box-shadow: var(--shadow-md); transform-origin: top right; }
.user-menu .user-option { display: flex; align-items: center; justify-content: flex-start; gap: 10px; width: 100%; margin: 0; padding: 10px 12px; border: 0; border-radius: 7px; background: transparent; color: var(--c-ink-2); font: inherit; font-size: 14px; font-weight: 500; text-decoration: none; cursor: pointer; transition: background .18s, color .18s, transform .18s; }
.user-menu .user-option:hover { color: var(--c-primary-ink); background: var(--c-primary-soft); }
.user-menu .logout-option { border-top: 1px solid var(--c-line); border-radius: 0 0 7px 7px; }
.user-menu :is(button, a):focus-visible { outline: 2px solid var(--c-primary); outline-offset: 2px; }
.user-menu-enter-active, .user-menu-leave-active { transition: opacity .16s, transform .16s; }
.user-menu-enter-from, .user-menu-leave-to { opacity: 0; transform: translateY(-5px) scale(.97); }
@media (max-width: 600px) { .user-menu .user-trigger { max-width: 128px; padding: 7px 8px; gap: 5px; font-size: 12px; }.user-menu .user-trigger > svg:first-child { display: none; } }
@media (prefers-reduced-motion: reduce) { .user-menu, .user-menu * { transition: none !important; } }
</style>
