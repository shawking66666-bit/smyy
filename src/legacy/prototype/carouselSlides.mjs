export function carouselSlides(items, visibleCount, cloneCount = visibleCount) {
  if (items.length <= visibleCount) return [...items]
  return [...items.slice(-cloneCount), ...items, ...items.slice(0, cloneCount)]
}
