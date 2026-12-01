export function carouselSlides(items, visibleCount, cloneCount = visibleCount) {
  if (items.length <= visibleCount) return [...items]
  return [...items.slice(-cloneCount), ...items, ...items.slice(0, cloneCount)]
}

/**
 * 首页轮播的取数规则：置顶案例优先，最多 12 个；没有置顶时取前 5 个。
 *
 * 不设上限时，管理员把几十个案例都置顶就会生成几十张卡片和两圈克隆节点，
 * 轮播每走一步还要多加载一张封面。多出来的置顶案例仍在「全部赛题」里。
 */
export const CAROUSEL_PINNED_MAX = 12

export function carouselItems(items, pinnedMax = CAROUSEL_PINNED_MAX, fallbackCount = 5) {
  const pinned = items.filter(item => item.pinned)
  return pinned.length ? pinned.slice(0, pinnedMax) : items.slice(0, fallbackCount)
}
