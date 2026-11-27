export function mainContestName(category: string | null | undefined): string {
  const name = (category || '').normalize('NFKC').replace(/\s+/g, '')
  if (name.startsWith('国赛')) return '国赛'
  return name.replace(/(?:本科|专科|高职)(?:组)?$/, '')
}
