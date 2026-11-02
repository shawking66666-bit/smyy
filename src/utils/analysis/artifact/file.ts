import type { ArtifactFile } from './render'

/** name 可以附带子会话展示标记；文件格式与版本必须取真实路径末段。 */
export function artifactFileName(f: Pick<ArtifactFile, 'path' | 'name'>): string {
  return f.path.replace(/\\/g, '/').split('/').pop() || f.name
}
