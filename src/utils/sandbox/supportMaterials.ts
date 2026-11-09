export type SupportCategory = 'code' | 'image' | 'file'

export interface SupportSelection {
  path: string
  category: SupportCategory
}

export const SUPPORT_CATEGORIES: ReadonlyArray<{ value: SupportCategory; label: string }> = [
  { value: 'code', label: '源代码' },
  { value: 'image', label: '图片' },
  { value: 'file', label: '文件' },
]

/** Unknown formats stay downloadable files instead of guessing a preview format. */
export function supportCategory(path: string): SupportCategory {
  if (/\.(py|ipynb|r|m|jl|js|ts|java|c|cpp|h|sh|sql)$/i.test(path)) return 'code'
  if (/\.(png|jpe?g|gif|webp|bmp|svg|tiff?)$/i.test(path)) return 'image'
  return 'file'
}
