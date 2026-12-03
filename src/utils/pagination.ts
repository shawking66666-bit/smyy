export type PageToken = number | 'ellipsis-prev' | 'ellipsis-next'

/**
 * Generates compact page number tokens with ellipsis for large page counts.
 *
 * @param currentPage 1-based current page
 * @param totalPages  total number of pages (>= 1)
 */
export function buildPageTokens(currentPage: number, totalPages: number): PageToken[] {
  const total = Math.max(1, Math.floor(totalPages))
  const current = Math.min(total, Math.max(1, Math.floor(currentPage)))
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1)
  }
  if (current <= 4) {
    return [1, 2, 3, 4, 5, 6, 'ellipsis-next', total]
  }
  if (current >= total - 3) {
    return [1, 'ellipsis-prev', total - 5, total - 4, total - 3, total - 2, total - 1, total]
  }
  return [1, 'ellipsis-prev', current - 2, current - 1, current, current + 1, current + 2, 'ellipsis-next', total]
}

/**
 * Parses a 1-based user jump input and converts it to a clamped 0-based page index.
 */
export function parseJumpPage(raw: string | number | null | undefined, totalPages: number): number | null {
  if (raw === null || raw === undefined) return null
  if (typeof raw === 'number' && !Number.isFinite(raw)) return null
  const trimmed = String(raw).trim()
  if (!trimmed || !/^-?\d+$/.test(trimmed)) return null
  const parsed = Number.parseInt(trimmed, 10)
  if (!Number.isFinite(parsed)) return null
  const maxPage = Math.max(1, Math.floor(totalPages))
  const clamped = Math.min(maxPage, Math.max(1, parsed))
  return clamped - 1
}
