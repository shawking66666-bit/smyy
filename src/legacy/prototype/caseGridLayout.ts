export const CASE_LAYOUT_STORAGE_KEY = 'smyy.home.caseLayout'

export const CASE_LAYOUT_OPTIONS = ['auto', '3x4', '4x4', '5x4'] as const
export type CaseLayoutPreference = (typeof CASE_LAYOUT_OPTIONS)[number]
export const CASE_CARD_MIN_WIDTH = 272
export const CASE_GRID_GAP = 16

type LayoutStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function availableStorage(): LayoutStorage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage }
  catch { return null }
}

export function isCaseLayoutPreference(value: string): value is CaseLayoutPreference {
  return CASE_LAYOUT_OPTIONS.includes(value as CaseLayoutPreference)
}

export function readCaseLayoutPreference(storage: LayoutStorage | null = availableStorage()): CaseLayoutPreference {
  try {
    const saved = storage?.getItem(CASE_LAYOUT_STORAGE_KEY)
    return saved && isCaseLayoutPreference(saved) ? saved : 'auto'
  } catch { return 'auto' }
}

export function saveCaseLayoutPreference(preference: CaseLayoutPreference, storage: LayoutStorage | null = availableStorage()): void {
  try {
    if (preference === 'auto') storage?.removeItem(CASE_LAYOUT_STORAGE_KEY)
    else storage?.setItem(CASE_LAYOUT_STORAGE_KEY, preference)
  } catch { /* 存储不可用时，本次页面仍保留选择。 */ }
}

export function computeCaseGridLayout(containerWidth: number, preference: CaseLayoutPreference) {
  const width = Number.isFinite(containerWidth) ? Math.max(0, containerWidth) : 0
  const fittingColumns = Math.min(5, Math.max(1, Math.floor((width + CASE_GRID_GAP) / (CASE_CARD_MIN_WIDTH + CASE_GRID_GAP))))
  const requestedColumns = preference === 'auto' ? fittingColumns : Number(preference[0])
  const rows = 4
  const columns = requestedColumns
  const visibleColumns = Math.min(columns, fittingColumns)
  const cardWidth = Math.max(0, (width - (visibleColumns - 1) * CASE_GRID_GAP) / visibleColumns)
  const gridWidth = visibleColumns === columns ? width : columns * cardWidth + (columns - 1) * CASE_GRID_GAP
  return { columns, rows, pageSize: columns * rows, requestedColumns, visibleColumns, gridWidth }
}

export function clampCasePage(currentPage: number, totalCases: number, pageSize: number): number {
  return Math.max(1, Math.min(currentPage, Math.ceil(totalCases / pageSize)))
}
