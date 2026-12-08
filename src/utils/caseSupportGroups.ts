export const CASE_SUPPORT_GROUPS = [
  { key: 'data', label: '数据与参考资料', folder: '01_数据与参考资料', hint: '原始数据、题源、文献和参考资料' },
  { key: 'process', label: '过程文件和结果', folder: '02_过程文件和结果', hint: '源程序、过程记录、结果图表和复现说明' },
] as const

export type SupportGroup = typeof CASE_SUPPORT_GROUPS[number]['key']

export function supportGroupOf(file: { category?: string; supportGroup?: string }): SupportGroup {
  if (CASE_SUPPORT_GROUPS.some(group => group.key === file.supportGroup)) return file.supportGroup as SupportGroup
  if (!file.supportGroup && file.category === 'data') return 'data'
  return 'process'
}
