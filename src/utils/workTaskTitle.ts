import { outsourcedCase, publicCaseTitle } from '@/stores/outsourcedCases'
import { cleanProblemTitle, problemTitleFromInput } from '@/utils/problemFileTitle'
import { isAutomaticMessageTitle } from '@/utils/achievementTitle'

/** 显示题名与原始题面分开，重命名不改变任务身份。 */
export function workTaskTitle(task: { title: string; displayTitle?: string; displayTitleSource?: 'auto' | 'manual'; protoId: string; fromDetail?: boolean; paperNames?: string[] }): string {
  if (task.displayTitleSource === 'manual' && task.displayTitle) return task.displayTitle
  const raw = isAutomaticMessageTitle(task.title) ? '' : task.title
  const automatic = task.displayTitle && !isAutomaticMessageTitle(task.displayTitle) ? cleanProblemTitle(task.displayTitle) : ''
  const caseTitle = task.fromDetail === false ? '' : outsourcedCase(task.protoId)?.title || publicCaseTitle(task.protoId)
  const title = automatic || problemTitleFromInput(raw) || caseTitle
    || task.paperNames?.[0]?.replace(/\.[^.]+$/, '')
    || (!/^请(?:开始)?(?:帮我)?(?:解答|分析|求解)/.test(raw) ? raw : '')
  return cleanProblemTitle(title) || title || '未命名赛题'
}
