import { computed, ref, watch, type Ref } from 'vue'
import type { CaseDicts, OutsourcedCaseCard } from '@/api/outsourcedCases'
import { mainContestName } from '@/utils/mainContestName'
import { countCaseVisibility, filterAdminCases, summarizeVisibilityByGroup, type CaseGroupField, type CaseVisibilityFilter } from '@/utils/caseVisibility'

export function useCaseCatalog(cases: Readonly<Ref<OutsourcedCaseCard[]>>, dicts: CaseDicts) {

  const filterVisibility = ref<CaseVisibilityFilter>('all')

  const filterCategory = ref('')

  const filterProblemType = ref('')

  const filterYear = ref('')

  const filterTitle = ref('')

  const batchGroupField = ref<CaseGroupField>('category')

  const visibilityCounts = computed(() => countCaseVisibility(cases.value))

  /** 筛选项只取数据字典：赛别 / 题型由后端 smyy_case_dict 下发，年份由字典区间生成。 */
  const filterCategories = computed(() =>
    Array.from(new Set(dicts.categories.map(mainContestName).filter(Boolean))),
  )

  const filterProblemTypes = computed(() =>
    Array.from(new Set(dicts.problemTypes.map((item) => String(item).trim()).filter(Boolean))),
  )

  /** 字典给的是年份区间；只展示库里实际存在、且落在区间内的年份，避免几十个空年份按钮。 */
  const filterYears = computed(() => {
    const present = new Set(cases.value.map((item) => String(item.year ?? '').trim()).filter(Boolean))
    if (!present.size) return []
    const years: string[] = []
    for (let year = dicts.yearMax; year >= dicts.yearMin; year -= 1) {
      const value = String(year)
      if (present.has(value)) years.push(value)
    }
    const outside = Array.from(present)
      .filter((value) => Number(value) < dicts.yearMin || Number(value) > dicts.yearMax)
      .sort((a, b) => b.localeCompare(a))
    return [...years, ...outside]
  })

  const hasActiveFilter = computed(
    () => filterVisibility.value !== 'all' || !!filterCategory.value || !!filterProblemType.value
      || !!filterYear.value || !!filterTitle.value,
  )

  const filteredCases = computed(() =>
    filterAdminCases(cases.value, {
      visibility: filterVisibility.value,
      category: filterCategory.value,
      problemType: filterProblemType.value,
      year: filterYear.value,
      title: filterTitle.value,
    }),
  )

  const groupSummaries = computed(() => summarizeVisibilityByGroup(cases.value, batchGroupField.value))

  /** 案例管理列表分页：每页 8 条（2026-11-19）。 */
  const PAGE_SIZE = 8

  const page = ref(1)

  /** 置顶优先 + 题号序的完整排序结果（分页切片的基准）。 */
  const sortedCases = computed(() => sortCases(filteredCases.value))

  const totalPages = computed(() => Math.max(1, Math.ceil(sortedCases.value.length / PAGE_SIZE)))

  /** 当前页切片。 */
  const pageItems = computed(() =>
    sortedCases.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE),
  )

  /** 编号预览与后端一致，优先填补空号；最终以保存结果为准。 */
  const nextProtoId = computed(() => {
    const used = new Set(cases.value.map((item) => item.protoId))
    let next = 1
    while (used.has(`p${next}`)) next++
    return `p${next}`
  })

  watch([filterVisibility, filterCategory, filterProblemType, filterYear, filterTitle], () => {
    page.value = 1
  })

  /* 列表增删（删除、新建、重载）后若当前页越界，自动回退到最后一页。 */
  watch(totalPages, (max) => {
    if (page.value > max) page.value = max
  })
  return { filterVisibility, filterCategory, filterProblemType, filterYear, filterTitle, batchGroupField, visibilityCounts, filterCategories, filterProblemTypes, filterYears, hasActiveFilter, filteredCases, groupSummaries, PAGE_SIZE, page, sortedCases, totalPages, pageItems, nextProtoId, resetAdminFilters, goPage }

  function resetAdminFilters() {
    filterVisibility.value = 'all'
    filterCategory.value = ''
    filterProblemType.value = ''
    filterYear.value = ''
    filterTitle.value = ''
  }

  function goPage(target: number) {
    page.value = Math.min(Math.max(1, target), totalPages.value)
  }
}

export function sortCases(list: OutsourcedCaseCard[]) {
  const seq = (protoId: string) => {
    const matched = /^p(\d+)$/.exec(protoId)
    return matched ? Number(matched[1]) : Number.MAX_SAFE_INTEGER
  }
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned) || seq(a.protoId) - seq(b.protoId))
}
