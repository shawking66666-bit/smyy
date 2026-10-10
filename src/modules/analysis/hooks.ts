/**
 * 把 flow/render 两个模块包成 core 认识的那套钩子
 *
 * 为什么单独一个文件：legacy/prototype/hooks.ts 只声明接口，不实现；
 * 实现放在这里，由 PrototypeShell 在挂载时注册。这样 core.ts（生成物）
 * 依旧只认识注册表，不认识业务模块。
 */

import type { PrototypeAnalysisHooks } from '@/legacy/prototype/hooks'
import {
  askAgent,
  attachFailureText,
  available,
  beginProblem,
  codeNote,
  dropRejected,
  failureText,
  gateCancel,
  gateOf,
  gateSubmit,
  globalHasQuestion,
  hasProblemFile,
  hasQuestionRun,
  heldList,
  holdFiles,
  lateAttachments,
  liveActive,
  liveCounters,
  liveDoc,
  liveMount,
  liveRender,
  liveReset,
  picksNote,
  problemTitle,
  progressText,
  questionFailureText,
  questionProgressText,
  questionStatus,
  rejectedList,
  removeHeld,
  rerun,
  reset,
  resetRuns,
  resolveCase,
  reuse,
  reuseQuestion,
  skip,
  skipQuestion,
  start,
  startQuestion,
  status,
  takeContent,
  takePicks,
  uploadHeldNow,
} from '@/modules/analysis/flow'
import {
  artifactMount,
  artifactPreview,
  artifactRefresh,
  artifactReset,
} from '@/modules/analysis/artifact'
import {
  reportDownload,
  reportMount,
  reportPreview,
  reportRefresh,
} from '@/modules/analysis/report'

export function createAnalysisHooks(): PrototypeAnalysisHooks {
  return {
    resolveCase,
    available,
    start: (ref) => {
      void start(ref)
    },
    reuse,
    status,
    progressText,
    failureText,
    takeContent,
    takePicks,
    picksNote,
    codeNote,
    liveDoc,
    skip,
    reset,
    resetRuns,
    globalHasQuestion,
    hasQuestionRun,
    startQuestion: (ref, qi) => {
      void startQuestion(ref, qi)
    },
    reuseQuestion,
    questionStatus,
    questionProgressText,
    questionFailureText,
    skipQuestion,
    /* 自由问答（限题目相关）—— 不推进状态机、不要产物 */
    ask: (ref, text) => askAgent(ref, text),
    attachFailureText,
  holdFiles,
  heldList,
  hasProblemFile,
  problemTitle,
  removeHeld,
  rejectedList,
  dropRejected,
  attachNow: (scope) => uploadHeldNow(scope),
  lateAttachments,
  rerun,
  beginProblem,
  /* 实时对话通道 —— 转发到 live 模块（渲染逻辑都在那边） */
  liveMount,
  liveRender,
  liveActive,
  liveCounters,
  liveReset,
  /* 闸门（HITL）—— 表单画在对话区，值回送到挂起的那条 run */
  gateGlobal: () => gateOf('global'),
  gateQuestion: (qi) => gateOf('question', qi),
  gateSubmit: (values) => gateSubmit('global', 0, values),
  gateSubmitQuestion: (qi, values) => gateSubmit('question', qi, values),
  gateCancel: () => gateCancel('global'),
  gateCancelQuestion: (qi) => gateCancel('question', qi),
  /* 产物卡 —— 转发到 artifact 模块（拉树、画墙、预览都在那边） */
  artifactMount,
  artifactRefresh,
  artifactReset,
  artifactPreview,
  /* 分析报告卡 —— 转发到 report 模块（挑主稿、调后端导出、下载都在那边） */
  reportMount,
  reportRefresh,
  reportDownload,
  reportPreview,
}
}
