export const TASK_PHASES = ['题目分析', '动画生成', '代码生成', '论文初稿', '最终论文'] as const
export type TaskPhase = typeof TASK_PHASES[number]

const PHASE_ORDER = new Map<string, number>(TASK_PHASES.map((phase, index) => [phase, index]))

export function isTaskPhaseLabel(label?: string | null): label is TaskPhase {
  return typeof label === 'string' && PHASE_ORDER.has(label)
}

export function phaseOrder(phase?: string | null): number {
  return typeof phase === 'string' ? (PHASE_ORDER.get(phase) ?? -1) : -1
}

/** 只识别直接的阶段指令，提问、否定和讨论阶段名称不会切换。 */
export function commandedPhase(text: string): TaskPhase | null {
  const command = text.trim().replace(/[。！!]+$/, '')
  if (/[?？]|不要|别|不需要|是否|怎么|如何|什么时候/.test(command)) return null
  if (!/^(?:(?:请你?|帮我|现在|接下来|继续|先|再)[，,\s]*)*(?:开始|进行|生成|制作|输出|编写|写|重新|重做|回到|进入|跑|运行|执行|求解)/.test(command)) return null
  if (/论文初稿|初稿框架|论文框架/.test(command)) return '论文初稿'
  if (/最终论文|论文终稿|完整论文|标准化论文|正式论文|生成论文|写论文/.test(command)) return '最终论文'
  if (/动画/.test(command)) return '动画生成'
  if (/代码|程序/.test(command)) return '代码生成'
  if (/题目分析|分析题目|整题分析|重新分析/.test(command)) return '题目分析'
  return null
}

/** 将后端台账阶段编码（S0/S1/S2/S3/S4/S5a/S5b）映射为工作台任务阶段。 */
export function phaseFromLedger(rawPhase: string): TaskPhase | null {
  const phase = String(rawPhase || '').trim().toUpperCase()
  if (!phase) return null
  if (/^S(?:0|1)/.test(phase)) return '题目分析'
  if (/^S2/.test(phase)) return '动画生成'
  if (/^S3/.test(phase)) return '代码生成'
  if (/^S4|^S5A/.test(phase)) return '论文初稿'
  if (/^S5B|^S5$/.test(phase)) return '最终论文'
  return null
}

const PAPER_IGNORE_DIR = /(?:^|\/)(?:inputs|input|attachments|process|analysis|questions|truth)\//i
const PAPER_FILE_EXT = /\.(?:md|html?|pdf|docx?)$/i
const PAPER_BASENAME = /^(?:paper|thesis|manuscript|论文|论文稿|论文初稿|最终论文)(?:[_\- .]|v\d|$)/i

/** 仅把实质性的论文成稿文件（排除过程/题目/分析目录）判定为论文阶段产物。 */
export function isPaperArtifactPath(rawPath: string): boolean {
  const p = String(rawPath || '').replace(/\\/g, '/').replace(/^\.\//, '')
  if (!p || PAPER_IGNORE_DIR.test(p) || !PAPER_FILE_EXT.test(p)) return false
  if (/(?:^|\/)paper\//i.test(p)) return true
  const base = p.split('/').pop() ?? ''
  return PAPER_BASENAME.test(base)
}

/** 从产物路径推导当前会话至少已推进到的阶段，仅作只前进不倒退的补充信号。 */
export function phaseFromArtifacts(paths: readonly string[]): TaskPhase | null {
  let best: TaskPhase | null = null
  const bump = (candidate: TaskPhase): void => {
    if (!best || phaseOrder(candidate) > phaseOrder(best)) best = candidate
  }
  for (const raw of paths) {
    const p = String(raw || '').replace(/\\/g, '/')
    if (!p || /\/(?:inputs|input|attachments)\//i.test(p)) continue
    if (isPaperArtifactPath(p)) {
      bump(/\.(?:pdf|docx?)$/i.test(p) ? '最终论文' : '论文初稿')
      continue
    }
    if (/\/code\/.*\.py$/i.test(p) || /\/code\/src\//i.test(p)) {
      bump('代码生成')
      continue
    }
    if (/\/animations?\//i.test(p)) {
      bump('动画生成')
    }
  }
  return best
}
