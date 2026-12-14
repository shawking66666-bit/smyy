const FULL_TITLE_MAX_LEN = 300
export const TASK_TITLE_MAX_LENGTH = 255

/** 平台曾把站点预热消息和阶段台账截成会话名，这些不是用户题名。 */
export function isAutomaticMessageTitle(title: string): boolean {
  return /^(?:[（(]站点自动消息[）)]|这是站点[「【“"]?数模演易|这是一道数学建模赛题|这是同一道数学建模赛题|请只回复[「“"]?就绪|\[进度\]|【进度】|\[PROGRESS\]|【PROGRESS】|当前阶段\s*[:：]|阶段\s*[=:：])/i.test(title.trim())
}

/** 平台截断首条消息时可能把站点引导语拼在赛题名后，只保留前面的纯净题名。 */
export function stripAutomaticTitleSuffix(title: string): string {
  return title.trim()
    .replace(/(?:\s*[—\-:：,，。]?\s*)(?:[（(]站点自动消息[）)]|这是站点[「【“"]?数模演易|这是一道数学建模|这是同一道数学建模|请只回复[「“"]?就绪|\[进度\]|【进度】|\[PROGRESS\]|【PROGRESS】|当前阶段\s*[:：]|阶段\s*[=:：])[\s\S]*$/i, '')
    .replace(/[\s·•:：,，、\-—]+$/, '')
    .trim()
}

export function isTruncatedTitle(title: string): boolean {
  return /(?:\.\.\.|…)$/.test((title || '').replace(/（我的解答）$/, '').trim())
}

function compactWithOffsets(text: string): { compact: string; offsets: number[] } {
  let compact = ''
  const offsets: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (!/\s/.test(text[i])) {
      compact += text[i]
      offsets.push(i)
    }
  }
  return { compact, offsets }
}

function extractTitleMatch(candidate: string, prefix: string, compactPrefix: string): string | null {
  const normalized = candidate.replace(/\s+/g, ' ').trim()
  if (!normalized || isTruncatedTitle(normalized)) return null
  if (normalized.startsWith(prefix) && normalized.length > prefix.length) {
    const sliced = normalized.slice(0, FULL_TITLE_MAX_LEN).trim()
    return isTruncatedTitle(sliced) ? null : sliced
  }
  const { compact, offsets } = compactWithOffsets(normalized)
  if (!compact || compact.length <= compactPrefix.length) return null
  const needles = compactPrefix.length >= 12 ? [compactPrefix, compactPrefix.slice(0, -1)] : [compactPrefix]
  for (const allowContains of [false, true]) {
    for (const needle of needles) {
      const idx = allowContains ? compact.indexOf(needle) : (compact.startsWith(needle) ? 0 : -1)
      if (idx < 0) continue
      const restCompactLen = compact.length - idx
      if (restCompactLen <= needle.length) continue
      const startOffset = offsets[idx] ?? 0
      const sliced = normalized.slice(startOffset, startOffset + FULL_TITLE_MAX_LEN).trim()
      if (sliced.length > prefix.length && !isTruncatedTitle(sliced)) return sliced
    }
  }
  return null
}

export function resolveFullAchievementTitle(
  displayTitle: string,
  ...candidates: Array<string | null | undefined>
): string {
  const cleanDisplay = (displayTitle || '').replace(/\s+/g, ' ').trim()
  if (!cleanDisplay) return '未命名赛题'
  if (!isTruncatedTitle(cleanDisplay)) return cleanDisplay
  const prefix = cleanDisplay.replace(/（我的解答）$/, '').replace(/(?:\.\.\.|…)+$/, '').trim()
  const compactPrefix = prefix.replace(/\s+/g, '')
  if (!prefix || !compactPrefix) return cleanDisplay
  for (const raw of candidates) {
    if (!raw) continue
    const lines = raw.split(/\r?\n/).map(line => line.replace(/^\s*#{1,6}\s*/, '').trim()).filter(Boolean)
    const variants = [...lines, raw]
    for (const variant of variants) {
      const matched = extractTitleMatch(variant, prefix, compactPrefix)
      if (matched) return matched
    }
  }
  return cleanDisplay
}

export function extractAchievementTitle(problem: string, fallback: string | null): string {
  const lines = problem.split(/\r?\n/).map(line => line.replace(/^\s*#{1,6}\s*/, '').trim()).filter(Boolean)
  const explicit = lines.find(line => /^(?:题目|赛题|题目名称|赛题名称)\s*[:：]|^[A-FＡ-Ｆ]\s*题\s*\S/i.test(line))
  const candidate = explicit || lines.find(line => line.length <= 120 &&
    !/^(?:请|帮我|分析以下|分析下面|以下是|附件|已上传)|(?:数学建模竞赛|数学建模比赛)$/.test(line))
  return (candidate || fallback || '未命名赛题').replace(/^(?:题目|赛题|题目名称|赛题名称)\s*[:：]\s*/, '').trim() || '未命名赛题'
}

