/**
 * 赛题数据源 —— 沙箱侧只用到「有哪些题」，不涉及题库详情。
 *
 * 两种来源（用户已定「内置兜底 + 远端增量」，此处先落内置兜底）：
 *   - 内置：本文件，保证无后端也能选到题
 *   - 远端：后续由 `api/problem.ts` 拉增量并合并（未实现，见 docs §11.2 第 8 项）
 */

export interface ProblemBrief {
  id: string
  title: string
  year: string
  /** 问题清单（切 Tab 用；切 Tab **不换会话**） */
  questions: string[]
  /** 环境状态标签（仅展示用；真实状态需后端支持） */
  note?: string
}

export const PROBLEMS: ProblemBrief[] = [
  {
    id: '2026-C',
    title: '2026 全国大学生数学建模竞赛 C 题 · 微网电力调控',
    year: '2026',
    questions: ['问题一', '问题二', '问题三', '问题四'],
    note: '四个问题共用一个环境',
  },
  {
    id: '2026-A',
    title: '2026 全国大学生数学建模竞赛 A 题',
    year: '2026',
    questions: ['问题一', '问题二', '问题三'],
  },
  {
    id: '2021-ICM-D',
    title: '2021 MCM/ICM D 题 · 音乐影响力',
    year: '2021',
    questions: ['问题一', '问题二', '问题三'],
  },
]

export function findProblem(id: string): ProblemBrief | undefined {
  return PROBLEMS.find((p) => p.id === id)
}
