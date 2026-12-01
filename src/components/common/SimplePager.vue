<template>
  <!-- 有数据就显示：单页时按钮自动禁用，但「共 N 条」对用户是有用信息，
       也能让人一眼确认分页功能在工作（否则不满一页时像没实现分页） -->
  <div v-if="total > 0" class="pager">
    <button class="pg-btn" :disabled="page === 0" @click="emit('change', page - 1)">上一页</button>
    <span class="pg-info" aria-live="polite" aria-atomic="true">
      第 {{ page + 1 }} / {{ pageCount }} 页 · 共 {{ total }} 条
    </span>
    <button class="pg-btn" :disabled="page + 1 >= pageCount" @click="emit('change', page + 1)">
      下一页
    </button>
  </div>
</template>

<script setup lang="ts">
/**
 * 轻量分页条：上一页 / 页码 / 下一页。
 *
 * <p>只负责展示与翻页事件，数据由父组件拉取——服务端分页（传 page/size）与
 * 本地分页（先切片再传 totalCount）都能套，不绑定任何数据来源。</p>
 */
defineProps<{
  /** 当前页，从 0 开始 */
  page: number
  /** 总页数，最少按 1 页算 */
  pageCount: number
  /** 总条数，仅用于展示 */
  total: number
}>()

const emit = defineEmits<{ (e: 'change', page: number): void }>()
</script>

<style scoped>
.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  margin-top: 14px;
}
.pg-btn {
  padding: 6px 14px;
  border: 1px solid var(--c-line, #dcede0);
  border-radius: var(--radius-sm, 8px);
  background: #fff;
  color: #0b6e68;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  font-family: inherit;
  transition: background-color 160ms, border-color 160ms, color 160ms;
}
.pg-btn:hover:not(:disabled) { border-color: var(--c-line-strong, #b8d4cf); background: var(--c-primary-soft, #e6f6f3); }
.pg-btn:focus-visible { outline: 2px solid var(--c-primary-ink, #0b6e68); outline-offset: 3px; }
.pg-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.pg-info {
  font-size: 12.5px;
  color: var(--c-muted, #60767c);
  font-variant-numeric: tabular-nums;
}
@media (prefers-reduced-motion: no-preference) {
  .pg-btn { transition: background-color 160ms, border-color 160ms, color 160ms, scale 160ms; }
  .pg-btn:active:not(:disabled) { scale: .97; }
}
@media (max-width: 600px) { .pg-btn { min-height: 40px; } .pager { gap: 8px; } }
</style>
