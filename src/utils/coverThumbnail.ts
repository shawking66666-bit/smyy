/** Only backend cover assets have a thumbnail route; external and builtin URLs retain their source. */
export function coverThumbnail(src: string): { src: string; srcset?: string } {
  if (!/^\/case-files\/[A-Za-z0-9_-]+\/cover\/[A-Za-z0-9_.-]+\.(?:png|jpe?g|gif|bmp)$/i.test(src)) {
    return { src }
  }
  const url = `${src}/thumbnail.jpg?width=`
  return { src: `${url}480`, srcset: `${url}480 1x, ${url}960 2x` }
}

export function restoreOriginalCover(image: HTMLImageElement, original: string): boolean {
  if (!image.hasAttribute('srcset')) return false
  image.removeAttribute('srcset')
  image.src = original
  return true
}
