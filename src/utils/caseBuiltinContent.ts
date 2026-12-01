import type { CaseSection } from '@/api/outsourcedCases'
import { P1_ANIMS, P1_BOOK, P1_PY_CODE, P1_RUN_OUT, P1_SUPPORT } from '@/legacy/prototype/data/cases/p1'
import { P2_ANIMS, P2_BOOK, P2_PY_CODE, P2_RUN_OUT, P2_SUPPORT } from '@/legacy/prototype/data/cases/p2'
import { ALL_ANIMS, BOOK, PY_CODE, RUN_OUT, SUPPORT } from '@/legacy/prototype/data/cases/p3'
import { ALL_ANIMS_E, BOOK_E, PY_CODE_E, RUN_OUT_E, SUPPORT_E } from '@/legacy/prototype/data/cases/p5'

type TextSection = 'guide' | 'animation' | 'code' | 'result'
type BuiltinSections = Record<TextSection, boolean>

function nonEmptyArray(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0
}

function nonEmptyText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0
}

function hasSupport(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  return Object.values(value).some((entry) => nonEmptyArray(entry) || nonEmptyText(entry))
}

const BUILTIN: Record<string, BuiltinSections> = {
  p1: {
    guide: nonEmptyArray(P1_BOOK),
    animation: nonEmptyArray(P1_ANIMS),
    code: nonEmptyText(P1_PY_CODE),
    result: nonEmptyText(P1_RUN_OUT) || hasSupport(P1_SUPPORT),
  },
  p2: {
    guide: nonEmptyArray(P2_BOOK),
    animation: nonEmptyArray(P2_ANIMS),
    code: nonEmptyText(P2_PY_CODE),
    result: nonEmptyText(P2_RUN_OUT) || hasSupport(P2_SUPPORT),
  },
  p3: {
    guide: nonEmptyArray(BOOK),
    animation: nonEmptyArray(ALL_ANIMS),
    code: nonEmptyText(PY_CODE),
    result: nonEmptyText(RUN_OUT) || hasSupport(SUPPORT),
  },
  p5: {
    guide: nonEmptyArray(BOOK_E),
    animation: nonEmptyArray(ALL_ANIMS_E),
    code: nonEmptyText(PY_CODE_E),
    result: nonEmptyText(RUN_OUT_E) || hasSupport(SUPPORT_E),
  },
}

/* 详情页 setAnimSet 的 else 分支：未登记的编号也用 p3 的内置内容兜底。
   管理页按同一口径展示，避免出现「管理页空白、首页却有内容」。 */
const FALLBACK = BUILTIN.p3

export function hasBuiltinSection(protoId: string | null | undefined, section: CaseSection): boolean {
  const id = String(protoId ?? '').trim()
  if (section === 'original') return false
  if (section === 'replay') return id === 'p3'
  return (BUILTIN[id] ?? FALLBACK)[section]
}
