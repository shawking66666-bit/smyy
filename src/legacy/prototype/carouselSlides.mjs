export function carouselSlides(items, visibleCount, cloneCount = visibleCount) {
  if (items.length <= visibleCount) return [...items]
  return [...items.slice(-cloneCount), ...items, ...items.slice(0, cloneCount)]
}

/**
 * 首页轮播的取数规则（FR-CASE-01）：仅展示管理员置顶案例，最多 12 个；
 * 全部取消置顶时返回空列表，由页面隐藏轮播区。
 *
 * 不设上限时，管理员把几十个案例都置顶就会生成几十张卡片和两圈克隆节点，
 * 轮播每走一步还要多加载一张封面。多出来的置顶案例仍在「全部赛题」里。
 */
export const CAROUSEL_PINNED_MAX = 12

export function carouselItems(items, pinnedMax = CAROUSEL_PINNED_MAX) {
  return items.filter(item => item.pinned).slice(0, pinnedMax)
}
