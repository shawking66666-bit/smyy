export function pdfjsDocumentAssets() {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './'
  const baseHref = typeof document !== 'undefined' ? document.baseURI : import.meta.url
  return {
    cMapUrl: new URL(`${base}pdfjs/cmaps/`, baseHref).href,
    cMapPacked: true as const,
    standardFontDataUrl: new URL(`${base}pdfjs/standard_fonts/`, baseHref).href,
  }
}
