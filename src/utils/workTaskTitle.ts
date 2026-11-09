import { outsourcedCase } from '@/stores/outsourcedCases'

/** 显示题名与原始题面分开，重命名不改变任务身份。 */
export function workTaskTitle(task: { title: string; displayTitle?: string; protoId: string }): string {
  return task.displayTitle || outsourcedCase(task.protoId)?.title || task.title
}
