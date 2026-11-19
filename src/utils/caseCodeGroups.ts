type CodeGroupFile = {
  step?: string
  groupLabel?: string
  order?: number
  path?: string
}

export function caseCodeGroupLabel(step: string) {
  return step === 'global' ? '全局 / 预处理' : '问题' + '零一二三四五六七八九'[Number(step.slice(7))]
}

export function groupCaseCodeFiles<T extends CodeGroupFile>(files: T[]) {
  const groups = new Map<string, { step: string; label: string; files: T[] }>()
  for (const file of [...files].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))) {
    const step = file.step && /^(global|problem[1-9])$/.test(file.step)
      ? file.step : file.path?.match(/(?:^|\/)code\/(problem[1-9])\//)?.[1] ?? 'global'
    let group = groups.get(step)
    if (!group) {
      group = { step, label: caseCodeGroupLabel(step), files: [] }
      groups.set(step, group)
    }
    if (group.files.length === 0 && file.groupLabel?.trim()) group.label = file.groupLabel.trim()
    group.files.push(file)
  }
  return [...groups.values()].sort((a, b) =>
    (a.files[0].order ?? Infinity) - (b.files[0].order ?? Infinity) || a.step.localeCompare(b.step),
  )
}
