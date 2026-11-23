export const CASE_SUPPORT_GROUPS = [
  { key: 'source', label: '源程序', folder: '01_源程序', hint: '实际运行的代码、公共模块和配置' },
  { key: 'data', label: '数据与参考资料', folder: '02_数据与参考资料', hint: '原始数据、题源、文献和参考资料' },
  { key: 'proof', label: '补充结果与证明', folder: '03_补充结果与证明', hint: '结果表、图表、推导和验算记录' },
  { key: 'ai', label: 'AI 使用记录', folder: '04_AI使用记录', hint: '真实工具、模型、用途和交互记录' },
  { key: 'environment', label: '运行环境与复现说明', folder: '05_运行环境与复现说明', hint: '依赖、版本、安装步骤和复跑说明' },
] as const

export type SupportGroup = typeof CASE_SUPPORT_GROUPS[number]['key']

export function supportGroupOf(file: { category?: string; supportGroup?: string }): SupportGroup | 'legacy' {
  if (CASE_SUPPORT_GROUPS.some(group => group.key === file.supportGroup)) return file.supportGroup as SupportGroup
  if (file.category === 'code') return 'source'
  if (file.category === 'data') return 'data'
  if (file.category === 'table' || file.category === 'image') return 'proof'
  return 'legacy'
}
