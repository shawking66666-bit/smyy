/**
 * 把 flow/render 两个模块包成 core 认识的那套钩子
 *
 * 为什么单独一个文件：legacy/prototype/hooks.ts 只声明接口，不实现；
 * 实现放在这里，由 PrototypeShell 在挂载时注册。这样 core.ts（生成物）
 * 依旧只认识注册表，不认识业务模块。
 */

import type { PrototypeAnalysisHooks } from '@/legacy/prototype/hooks'
import {
  attachFailureText,
  available,
  beginProblem,
  codeNote,
  dropRejected,
  failureText,
  globalHasQuestion,
  hasProblemFile,
  hasQuestionRun,
  heldList,
  holdFiles,
  lateAttachments,
  liveDoc,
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
  }
}
