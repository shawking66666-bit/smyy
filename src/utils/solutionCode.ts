export function codeQuestionNumber(path: string): number | undefined {
  const match = path.match(/(?:^|[\/_-])(?:q|question|problem)[_-]?(\d+)(?=$|[\/_.-])/i)
    ?? path.match(/(?:问题|第)[_-]?(\d+)(?:问|题)?/)
  return match ? Number(match[1]) : undefined
}

export function solutionCodeRole(path: string) {
  const name = path.split('/').at(-1) ?? ''
  if (/^run[_-]q\d+(?:_[^/.]+)?\.py$/i.test(name)) return 'questionEntry'
  if (/^(?:main|run|run_all)\.py$/i.test(name)) return 'entry'
  if (/(?:^|[_-])(?:write|export)(?=[_.-]|$)/i.test(name)) return 'writer'
  if (/(?:^|\/)(?:common|lib)\//i.test(path) ||
      /(?:^|[_-])(?:plot|helper|utils?|units|common|config)(?=[_.-]|$)/i.test(name)) return 'helper'
  if (/^(?:q\d+[_-]model|model[_-]q\d+|q\d+_m\d+_a\d+)\.py$/i.test(name)) return 'model'
  return 'source'
}

const roleRank = { questionEntry: 5, entry: 4, model: 3, source: 2, writer: 1, helper: 0 }

export function solutionCodeRank(path: string): number {
  return roleRank[solutionCodeRole(path)]
}
