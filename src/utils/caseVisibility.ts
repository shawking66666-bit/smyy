import type { OutsourcedCaseCard } from '@/api/outsourcedCases'
import { mainContestName } from '@/utils/mainContestName'

export type CaseVisibilityFilter = 'all' | 'visible' | 'hidden'
export type CaseGroupField = 'category' | 'problemType'

export interface CaseAdminFilter {
  category?: string
  problemType?: string
  year?: string
  /** 案例名称模糊匹配，大小写不敏感。 */
  title?: string
  visibility?: CaseVisibilityFilter
}

export interface CaseVisibilityCounts {
  total: number
  visible: number
  hidden: number
}

export interface CaseVisibilityGroupSummary {
  label: string
  total: number
  visibleCount: number
  allVisible: boolean
}

/** 未显式标记 false 的案例均视为首页展示（兼容旧数据与旧缓存）。 */
export function isCaseVisible(item: { visible?: boolean | null } | null | undefined): boolean {
  return item?.visible !== false
}

export function countCaseVisibility(cases: readonly { visible?: boolean | null }[]): CaseVisibilityCounts {
  let visible = 0
  for (const item of cases) {
    if (isCaseVisible(item)) visible += 1
  }
  return { total: cases.length, visible, hidden: cases.length - visible }
}

/** 按展示状态、赛别（归一化）与主题型过滤案例管理列表。 */
export function filterAdminCases<
  T extends Pick<OutsourcedCaseCard, 'category' | 'problemType' | 'visible'> & Partial<Pick<OutsourcedCaseCard, 'title' | 'year'>>,
>(
  cases: readonly T[],
  filter: CaseAdminFilter,
): T[] {
  const categoryFilter = filter.category ? mainContestName(filter.category) : ''
  const typeFilter = (filter.problemType || '').trim()
  const yearFilter = (filter.year || '').trim()
  const titleFilter = (filter.title || '').trim().toLocaleLowerCase()
  const visibility = filter.visibility || 'all'
  return cases.filter((item) => {
    if (visibility === 'visible' && !isCaseVisible(item)) return false
    if (visibility === 'hidden' && isCaseVisible(item)) return false
    if (categoryFilter && mainContestName(item.category) !== categoryFilter) return false
    if (typeFilter && (item.problemType || '').trim() !== typeFilter) return false
    if (yearFilter && String(item.year ?? '').trim() !== yearFilter) return false
    if (titleFilter && !String(item.title ?? '').toLocaleLowerCase().includes(titleFilter)) return false
    return true
  })
}

/** 按赛别或主题型聚合当前案例数量与首页展示数，用于一键批量开关。 */
export function summarizeVisibilityByGroup(
  cases: readonly Pick<OutsourcedCaseCard, 'category' | 'problemType' | 'visible'>[],
  field: CaseGroupField,
): CaseVisibilityGroupSummary[] {
  const groups = new Map<string, { total: number; visibleCount: number }>()
  for (const item of cases) {
    const label = field === 'category'
      ? mainContestName(item.category)
      : (item.problemType || '').trim()
    if (!label) continue
    const bucket = groups.get(label) ?? { total: 0, visibleCount: 0 }
    bucket.total += 1
    if (isCaseVisible(item)) bucket.visibleCount += 1
    groups.set(label, bucket)
  }
  return Array.from(groups.entries()).map(([label, bucket]) => ({
    label,
    total: bucket.total,
    visibleCount: bucket.visibleCount,
    allVisible: bucket.total > 0 && bucket.visibleCount === bucket.total,
  }))
}
