import type { ArtifactFile } from './render'

/** name 可以附带子会话展示标记；文件格式与版本必须取真实路径末段。 */
export function artifactFileName(f: Pick<ArtifactFile, 'path' | 'name'>): string {
  return f.path.replace(/\\/g, '/').split('/').pop() || f.name
}

export function isMarkdownArtifact(path: string): boolean {
  return /\.(md|markdown)$/i.test(path)
}

/** 合并树的子会话前缀不是文件身份；保留可配置的产物根目录与案例目录。 */
export function logicalArtifactPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^(?:sub-|main-)[^/]+\//, '')
    .replace(/(^|[/_.-])(?:v\d+(?:[._]\d+)*|revision[_-]?\d+)(?=[/_.-]|$)/gi,
      (_match, separator: string) => separator === '/' ? '/' : '')
    .replace(/\/{2,}/g, '/')
    .replace(/[_-](?:SELFTEST|PARTIAL|FINAL)(?=\.[^.]+$)/gi, '')
}

/** 完整数字段比较，避免 1.10 与 1.9、三段版本或带状态后缀的稿件误排序。 */
export function compareArtifactVersions(a: string, b: string): number {
  const parts = (path: string) => artifactVersion(path).split('.').filter(Boolean).map(Number)
  const av = parts(a), bv = parts(b)
  for (let i = 0; i < Math.max(av.length, bv.length); i++) {
    const delta = (av[i] ?? 0) - (bv[i] ?? 0)
    if (delta) return delta
  }
  return 0
}

export function artifactVersion(path: string): string {
  return [...path.replace(/\\/g, '/').matchAll(/(?:^|[/_.-])(?:v|revision[_-]?)(\d+(?:[._]\d+)*)(?=[/_.-]|$)/gi)]
    .at(-1)?.[1].replace(/_/g, '.') ?? ''
}
