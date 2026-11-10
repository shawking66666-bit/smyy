export function resultQuestion(path: string): number | undefined {
  const match = /^(?:output\/)?(?:results|figures)\/q(\d+)\//i.exec(path)
  return match ? Number(match[1]) : undefined
}

export function compareResultFiles(a: { path: string }, b: { path: string }): number {
  return Number(resultQuestion(b.path) != null) - Number(resultQuestion(a.path) != null) ||
    a.path.localeCompare(b.path, 'zh-CN', { numeric: true })
}
