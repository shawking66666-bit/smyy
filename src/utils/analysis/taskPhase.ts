export const TASK_PHASES = ['题目分析', '动画生成', '代码生成', '论文初稿', '最终论文'] as const
export type TaskPhase = typeof TASK_PHASES[number]

/** 只识别直接的阶段指令，提问、否定和讨论阶段名称不会切换。 */
export function commandedPhase(text: string): TaskPhase | null {
  const command = text.trim().replace(/[。！!]+$/, '')
  if (/[?？]|不要|别|不需要|是否|怎么|如何|什么时候/.test(command)) return null
  if (!/^(?:(?:请你?|帮我|现在|接下来|继续|先|再)[，,\s]*)*(?:开始|进行|生成|制作|输出|编写|写|重新|重做|回到|进入)/.test(command)) return null
  if (/论文初稿|初稿框架|论文框架/.test(command)) return '论文初稿'
  if (/最终论文|论文终稿|完整论文|标准化论文|正式论文|生成论文|写论文/.test(command)) return '最终论文'
  if (/动画/.test(command)) return '动画生成'
  if (/代码|程序/.test(command)) return '代码生成'
  if (/题目分析|分析题目|整题分析|重新分析/.test(command)) return '题目分析'
  return null
}
