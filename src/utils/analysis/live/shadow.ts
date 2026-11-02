/**
 * 智能体输出过滤 · 影子模式（Phase 0）
 *
 * 只算、不改显示：把「如果开启过滤会隐藏什么」统计下来，供规则调参与
 * 误过滤评估。显示层默认启用过滤，shadow 可用于回退评估。
 *
 * 开关优先级：
 *   localStorage['smyy.dialogueFilter']  >  VITE_DIALOGUE_FILTER  >  on
 * 取值：off / shadow / on
 *
 * 控制台：
 *   window.__smyyDialogueFilter.stats()
 *   window.__smyyDialogueFilter.analyze('一段智能体原文')
 *   window.__smyyDialogueFilter.reset()
 */

import { filterDialogueText, type FilterCategory, type FilterResult } from './filter'

export type DialogueFilterMode = 'off' | 'shadow' | 'on'

const STORAGE_KEY = 'smyy.dialogueFilter'
const SEEN_LIMIT = 800
const SAMPLE_LIMIT = 12
const MAX_SHADOW_CHARS = 200_000

const CATEGORIES: FilterCategory[] = [
  'thinking',
  'system',
  'progress',
  'gate',
  'artifact',
  'ack',
  'ops',
  'path',
  'empty',
  'answer',
]

function emptyCounts(): Record<FilterCategory, number> {
  return {
    thinking: 0,
    system: 0,
    progress: 0,
    gate: 0,
    artifact: 0,
    ack: 0,
    ops: 0,
    path: 0,
    empty: 0,
    answer: 0,
  }
}

export interface ShadowSample {
  source: 'live' | 'transcript'
  category: FilterCategory
  text: string
}

export interface ShadowStats {
  mode: DialogueFilterMode
  messages: number
  chars: number
  messagesWithNoise: number
  /** 按条目累计的命中字符数（同一行多类命中会重复计） */
  noiseChars: number
  /** 超过大小上限而跳过分析的消息数 */
  skipped: number
  byCategory: Record<FilterCategory, number>
  samples: ShadowSample[]
  lastAt: number
}

function readEnv(): string {
  try {
    return String(import.meta.env?.VITE_DIALOGUE_FILTER ?? '')
  } catch {
    return ''
  }
}

function isDev(): boolean {
  try {
    return Boolean(import.meta.env?.DEV)
  } catch {
    return false
  }
}

function normalizeMode(raw: string): DialogueFilterMode | null {
  const value = raw.trim().toLowerCase()
  return value === 'off' || value === 'shadow' || value === 'on' ? value : null
}

export function dialogueFilterMode(): DialogueFilterMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const local = normalizeMode(localStorage.getItem(STORAGE_KEY) ?? '')
      if (local) return local
    }
  } catch {
    /* 隐私模式 / 非浏览器环境：忽略本地覆盖 */
  }
  return normalizeMode(readEnv()) ?? 'on'
}

function hashText(text: string): string {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16)
}

const seen = new Set<string>()
const stats: ShadowStats = {
  mode: 'on',
  messages: 0,
  chars: 0,
  messagesWithNoise: 0,
  noiseChars: 0,
  skipped: 0,
  byCategory: emptyCounts(),
  samples: [],
  lastAt: 0,
}

let hinted = false

/**
 * 记录一条智能体正文的「影子分析」。
 *
 * @param source live = 工作台实时流；transcript = 会话记录 / 沙箱
 * @param id     消息 id；同一 id 重复合并时不会重复计数
 */
export function shadowText(source: 'live' | 'transcript', text: string, id = ''): void {
  try {
    if (dialogueFilterMode() !== 'shadow') return
    const raw = text || ''
    if (!raw.trim()) return
    if (raw.length > MAX_SHADOW_CHARS) {
      stats.skipped += 1
      return
    }

    const key = id ? `${source}:${id}` : `${source}:h${hashText(raw)}`
    if (seen.has(key)) return
    seen.add(key)
    if (seen.size > SEEN_LIMIT) {
      const oldest = seen.values().next().value
      if (oldest) seen.delete(oldest)
    }

    /* 全关闭 + 不 sanitize：display 保持原文，只收集 items 用于评估 */
    const result = filterDialogueText(raw, {
      dropProtocol: false,
      dropAck: false,
      dropOps: false,
      sanitizeInline: false,
    })
    const noise = result.items.filter((item) => item.category !== 'answer')

    stats.mode = 'shadow'
    stats.messages += 1
    stats.chars += raw.length
    stats.lastAt = Date.now()
    if (noise.length) stats.messagesWithNoise += 1

    for (const item of noise) {
      stats.byCategory[item.category] += 1
      stats.noiseChars += item.text.length
      if (stats.samples.length < SAMPLE_LIMIT && item.text.trim()) {
        stats.samples.push({
          source,
          category: item.category,
          text: item.text.trim().slice(0, 160),
        })
      }
    }

    if (isDev() && !hinted) {
      hinted = true
      console.info(
        '[dialogue-filter] shadow mode: 只统计、不隐藏。用 window.__smyyDialogueFilter.stats() 查看命中。',
      )
    }
  } catch {
    /* 影子模式是旁路：任何异常都不能影响对话主链路 */
  }
}

export function getShadowStats(): ShadowStats {
  return {
    ...stats,
    mode: dialogueFilterMode(),
    byCategory: { ...stats.byCategory },
    samples: stats.samples.map((s) => ({ ...s })),
  }
}

export function resetShadowStats(): void {
  seen.clear()
  stats.mode = dialogueFilterMode()
  stats.messages = 0
  stats.chars = 0
  stats.messagesWithNoise = 0
  stats.noiseChars = 0
  stats.skipped = 0
  stats.byCategory = emptyCounts()
  stats.samples = []
  stats.lastAt = 0
}

export interface DialogueFilterDebugApi {
  mode: () => DialogueFilterMode
  stats: () => ShadowStats
  reset: () => void
  analyze: (text: string) => FilterResult
}

function installDebugApi(): void {
  if (typeof window === 'undefined') return
  const api: DialogueFilterDebugApi = {
    mode: dialogueFilterMode,
    stats: getShadowStats,
    reset: resetShadowStats,
    analyze: (text: string) =>
      filterDialogueText(text, {
        dropProtocol: false,
        dropAck: false,
        dropOps: false,
        sanitizeInline: false,
      }),
  }
  ;(window as unknown as { __smyyDialogueFilter?: DialogueFilterDebugApi }).__smyyDialogueFilter = api
}

installDebugApi()
