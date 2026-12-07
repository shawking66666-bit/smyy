export function carouselSlides(items, visibleCount, cloneCount = visibleCount) {
  if (items.length <= visibleCount) return [...items]
  return [...items.slice(-cloneCount), ...items, ...items.slice(0, cloneCount)]
}

/** 只筛置顶；分页轮播按可见窗口取数，不限制管理员设置的置顶数量。 */
export function carouselItems(items) {
  return items.filter(item => item.pinned)
}
