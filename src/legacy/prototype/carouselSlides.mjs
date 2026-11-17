export function carouselSlides(items, visibleCount) {
  if (items.length <= visibleCount) return [...items]
  return [...items.slice(-visibleCount), ...items, ...items.slice(0, visibleCount)]
}
