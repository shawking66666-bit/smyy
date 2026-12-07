import { outsourcedCase, publicCaseTitle } from '@/stores/outsourcedCases'
import { cleanProblemTitle, problemTitleFromInput } from '@/utils/problemFileTitle'

/** 显示题名与原始题面分开，重命名不改变任务身份。 */
export function workTaskTitle(task: { title: string; displayTitle?: string; displayTitleSource?: 'auto' | 'manual'; protoId: string; paperNames?: string[] }): string {
  if (task.displayTitleSource === 'manual' && task.displayTitle) return task.displayTitle
  const title = (task.displayTitle && cleanProblemTitle(task.displayTitle)) || problemTitleFromInput(task.title) || outsourcedCase(task.protoId)?.title || publicCaseTitle(task.protoId) || task.paperNames?.[0]?.replace(/\.[^.]+$/, '') || task.displayTitle || task.title
  return cleanProblemTitle(title) || title
}
