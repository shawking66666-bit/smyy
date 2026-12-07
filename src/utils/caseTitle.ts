import { builtinProblem } from '@/data/problemStatement'
import { outsourcedCase, publicCaseTitle } from '@/stores/outsourcedCases'

export const CASE_TITLE_MAX_LENGTH = 20
export const CASE_TITLE_MAX_UNITS = CASE_TITLE_MAX_LENGTH * 2

/**
 * 按显示宽度计算案例名称单位数（去除首尾空白）：
 * ASCII 字符（<= 0x7F）计 1 单位，非 ASCII 字符（汉字等）计 2 单位。
 */
export function caseTitleUnits(title: string | null | undefined): number {
  let units = 0
  for (const ch of String(title ?? '').trim()) {
    const code = ch.codePointAt(0) ?? 0
    units += code <= 0x7f ? 1 : 2
  }
  return units
}

/**
 * 按 1 个汉字 = 1 字、英文/数字/半角字符 = 0.5 字折算的案例名称字数。
 */
export function caseTitleLength(title: string | null | undefined): number {
  return caseTitleUnits(title) / 2
}

export function isCaseTitleOverLimit(title: string | null | undefined): boolean {
  return caseTitleUnits(title) > CASE_TITLE_MAX_UNITS
}

export function caseTitleLimitMessage(title: string | null | undefined): string {
  const units = caseTitleUnits(title)
  const displayCount = Number.isInteger(units / 2) ? String(units / 2) : (units / 2).toFixed(1)
  return `案例名称不能超过 ${CASE_TITLE_MAX_LENGTH} 个汉字（英文/数字/半角字符按 2 个折算 1 个汉字，当前约 ${displayCount} 字），请精简后再保存。`
}

/**
 * 案例编号 → 真题名称。
 *
 * 台账备注里后端写的是编号（`解锁真题：p2`），直接摆给用户看没有意义，也看不出
 * 这 50 分花在哪道题上。这里统一换成案例标题：先查案例库（库是事实来源），
 * 再退到内置题面登记表；都查不到返回空串，由调用方决定是否保留原编号。
 */
export function caseTitleOf(protoId: string | null | undefined): string {
  const id = String(protoId ?? '').trim()
  if (!id) return ''
  return outsourcedCase(id)?.title || publicCaseTitle(id) || builtinProblem(id)?.title || ''
}

export function caseIdsInRemarks(remarks: Array<string | null | undefined>): string[] {
  return [...new Set(remarks.flatMap((remark) => {
    const text = String(remark ?? '').trim()
    const prefix = REMARK_PREFIXES.find(value => text.startsWith(value))
    return prefix ? [text.slice(prefix.length).trim()] : []
  }).filter(Boolean))]
}

/** 备注里会带案例编号的前缀（与后端 SmyyMemberService 写入口径一致） */
const REMARK_PREFIXES = ['解锁真题：', '进入拆解：']

/**
 * 积分流水备注的展示文案：`解锁真题：p2` → `解锁真题：中药材热风烘干过程的热湿耦合建模`。
 *
 * 放在前端做而不是改后端重写历史流水：库里已经写进去的记录不会因为代码更新而变化，
 * 这里一次映射，新老记录都能显示名称。认不出编号就原样返回，不会把备注弄丢。
 */
export function ledgerRemarkText(remark: string | null | undefined): string {
  const text = String(remark ?? '').trim()
  if (!text) return ''
  for (const prefix of REMARK_PREFIXES) {
    if (!text.startsWith(prefix)) continue
    const key = text.slice(prefix.length).trim()
    const title = caseTitleOf(key)
    return title ? `${prefix}${title}` : text
  }
  return text
}
