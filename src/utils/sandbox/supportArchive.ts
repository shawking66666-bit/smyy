import { CASE_SUPPORT_GROUPS, supportGroupOf } from '../caseSupportGroups'
import JSZip from 'jszip'

export interface SupportArchiveFile {
  name: string
  category: string
  supportGroup?: string
  url?: string
  text?: string
}

/** Export the real bytes; stop on a failed download instead of producing a partial archive. */
export async function supportArchive(files: SupportArchiveFile[]): Promise<Blob> {
  const zip = new JSZip()
  const used = new Set<string>()
  for (const file of files) {
    const folder = CASE_SUPPORT_GROUPS.find(group => group.key === supportGroupOf(file))?.folder ?? '06_历史材料待分类'
    const name = file.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') || 'material'
    let path = `${folder}/${name}`
    let suffix = 2
    while (used.has(path)) path = `${folder}/${suffix++}_${name}`
    used.add(path)
    if (file.url) {
      const response = await fetch(file.url, { credentials: 'same-origin' })
      if (!response.ok) throw new Error(`下载 ${file.name} 失败（HTTP ${response.status}）`)
      zip.file(path, await response.arrayBuffer())
    } else if (typeof file.text === 'string') {
      zip.file(path, file.text)
    } else {
      throw new Error(`文件没有可下载的内容：${file.name}`)
    }
  }
  return zip.generateAsync({ type: 'blob' })
}
