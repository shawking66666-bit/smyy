<template>
  <div v-if="total > 0" class="full-pager" role="navigation" aria-label="分页导航">
    <span class="fp-total">共 {{ total }} 条</span>

    <label class="fp-size-wrap">
      <select
        class="fp-size"
        :value="pageSize"
        aria-label="每页显示条数"
        @change="onSizeChange"
      >
        <option v-for="opt in sizeOptions" :key="opt" :value="opt">{{ opt }}条/页</option>
      </select>
    </label>

    <button
      class="fp-btn fp-nav"
      type="button"
      :disabled="page <= 0"
      aria-label="上一页"
      @click="gotoPage(page - 1)"
    >
      &lt;
    </button>

    <template v-for="token in tokens" :key="String(token)">
      <button
        v-if="token === 'ellipsis-prev'"
        class="fp-btn fp-ellipsis"
        type="button"
        title="向前跳 5 页"
        aria-label="向前跳 5 页"
        @click="gotoPage(page - 5)"
      >
        ...
      </button>
      <button
        v-else-if="token === 'ellipsis-next'"
        class="fp-btn fp-ellipsis"
        type="button"
        title="向后跳 5 页"
        aria-label="向后跳 5 页"
        @click="gotoPage(page + 5)"
      >
        ...
      </button>
      <button
        v-else
        class="fp-btn fp-num"
        :class="{ active: token === page + 1 }"
        type="button"
        :aria-current="token === page + 1 ? 'page' : undefined"
        @click="gotoPage(token - 1)"
      >
        {{ token }}
      </button>
    </template>

    <button
      class="fp-btn fp-nav"
      type="button"
      :disabled="page + 1 >= pageCount"
      aria-label="下一页"
      @click="gotoPage(page + 1)"
    >
      &gt;
    </button>

    <label class="fp-jump">
      <span>前往</span>
      <input
        v-model="jumpInput"
        class="fp-jump-input"
        type="number"
        min="1"
        :max="pageCount"
        aria-label="跳转页码"
        @change="submitJump"
        @keyup.enter="submitJump"
        @blur="submitJump"
      />
      <span>页</span>
    </label>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { buildPageTokens, parseJumpPage } from '@/utils/pagination'

const props = withDefaults(defineProps<{
  /** 当前页（从 0 开始） */
  page: number
  /** 每页条数 */
  pageSize: number
  /** 总条数 */
  total: number
  /** 可选每页条数 */
  pageSizes?: number[]
}>(), {
  pageSizes: () => [10, 20, 50, 100],
})

const emit = defineEmits<{
  (e: 'change', page: number): void
  (e: 'size-change', size: number): void
}>()

const sizeOptions = computed(() => props.pageSizes.length ? props.pageSizes : [10, 20, 50, 100])
const pageCount = computed(() => Math.max(1, Math.ceil(props.total / Math.max(1, props.pageSize))))
const tokens = computed(() => buildPageTokens(props.page + 1, pageCount.value))
const jumpInput = ref<string | number>(String(props.page + 1))

watch([() => props.page, pageCount], ([next]) => {
  jumpInput.value = String(next + 1)
})

function gotoPage(next: number): void {
  const clamped = Math.min(pageCount.value - 1, Math.max(0, next))
  if (clamped !== props.page) {
    emit('change', clamped)
  }
}

function onSizeChange(event: Event): void {
  const target = event.target as HTMLSelectElement | null
  const nextSize = Number(target?.value)
  if (Number.isFinite(nextSize) && nextSize > 0 && nextSize !== props.pageSize) {
    emit('size-change', nextSize)
  }
}

function submitJump(): void {
  const target = parseJumpPage(jumpInput.value, pageCount.value)
  if (target === null) {
    jumpInput.value = String(props.page + 1)
    return
  }
  jumpInput.value = String(target + 1)
  if (target !== props.page) {
    emit('change', target)
  }
}
</script>

<style scoped>
.full-pager {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid #eef4f3;
  font-size: 13px;
  color: var(--c-muted, #60767c);
}
.fp-total {
  margin-right: 4px;
  font-variant-numeric: tabular-nums;
}
.fp-size {
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--c-line, #dcede0);
  border-radius: 7px;
  background: #fff;
  color: #17323b;
  font-size: 12.5px;
  font-family: inherit;
  cursor: pointer;
}
.fp-size:focus-visible { outline: 2px solid #12a594; outline-offset: 2px; }
.fp-btn {
  min-width: 32px;
  height: 32px;
  padding: 0 9px;
  border: 1px solid var(--c-line, #dcede0);
  border-radius: 7px;
  background: #fff;
  color: #35525c;
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background-color 140ms, border-color 140ms, color 140ms;
}
.fp-btn:hover:not(:disabled) {
  border-color: #9fd9cf;
  color: #0b6e68;
  background: #effaf8;
}
.fp-btn.active {
  border-color: #12a594;
  background: #12a594;
  color: #fff;
  font-weight: 700;
}
.fp-btn.active:hover {
  background: #0e8c7f;
  border-color: #0e8c7f;
  color: #fff;
}
.fp-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.fp-btn:focus-visible { outline: 2px solid #12a594; outline-offset: 2px; }
.fp-jump {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: 4px;
}
.fp-jump-input {
  width: 56px;
  height: 32px;
  padding: 0 6px;
  border: 1px solid var(--c-line, #dcede0);
  border-radius: 7px;
  background: #fff;
  color: #17323b;
  font-size: 13px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  outline: none;
}
.fp-jump-input:focus {
  border-color: #12a594;
  box-shadow: 0 0 0 2px rgba(18, 165, 148, .15);
}
@media (max-width: 640px) {
  .full-pager { justify-content: center; gap: 6px; }
}
</style>
