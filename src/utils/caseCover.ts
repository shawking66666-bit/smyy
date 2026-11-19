import type { OutsourcedCase } from '@/api/outsourcedCases'
import { BASE_PROBLEMS } from '@/legacy/prototype/data/problems'

type CaseIdentity = Pick<OutsourcedCase, 'protoId' | 'title' | 'year' | 'category' | 'problemCode'>

/** 编号可复用，回填内置资料前还需核对题名及已填写的竞赛信息。 */
export function matchingBuiltinCase(item: CaseIdentity) {
  const protoId = item.protoId.trim().toLowerCase()
  const title = item.title.trim()
  return BASE_PROBLEMS.find(problem =>
    (problem.id === protoId || problem.legacyIds?.includes(protoId))
    && (problem.title === title || problem.alternateTitles?.includes(title))
    && (!item.year || item.year === problem.year)
    && (!item.category || item.category === problem.cat)
    && (!item.problemCode || problem.tag.endsWith(item.problemCode + '题')),
  )
}

/** 静态封面随前端发布，部署在子目录时也要保留 BASE_URL。 */
function publicUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  const joined = `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
  if (typeof document === 'undefined') return joined
  try {
    return new URL(joined, document.baseURI).href
  } catch {
    return joined
  }
}

export function staticCaseCover(problem: ReturnType<typeof matchingBuiltinCase>): string {
  return problem ? publicUrl(problem.coverFallback) : ''
}

export function caseCoverOf(item: CaseIdentity & Pick<OutsourcedCase, 'coverImage'>): string {
  return item.coverImage?.trim() || staticCaseCover(matchingBuiltinCase(item))
}
