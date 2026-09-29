/**
 * 把 flow/render 两个模块包成 core 认识的那套钩子
 *
 * 为什么单独一个文件：legacy/prototype/hooks.ts 只声明接口，不实现；
 * 实现放在这里，由 PrototypeShell 在挂载时注册。这样 core.ts（生成物）
 * 依旧只认识注册表，不认识业务模块。
 */

import type { PrototypeAnalysisHooks } from '@/legacy/prototype/hooks'
import {
  available,
  codeNote,
  failureText,
  liveDoc,
  picksNote,
  progressText,
  reset,
  resolveCase,
  reuse,
  skip,
  start,
  status,
  takeContent,
  takePicks,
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
  }
}
