/**
 * 「这条会话正忙」的文案判据（纯函数，不依赖 http 模块）。
 *
 * 后端 run 互斥守卫（`PlatformAguiRuntimeContextResolver`）在会话已有活跃 run 时
 * 抛 409「该会话有正在执行的任务，请等待其完成后再试」。这条拒绝有时走 HTTP 409，
 * 有时被平台写进事件流（`{type:'RAW', event:{error:…}}`，HTTP 依旧 200）—— 两种形态
 * 都要能认出来，`api/sessionBusy`（HTTP 异常）与 `api/interruptRelease`（流内错误）
 * 各取所需，判据只写这一份。
 */

/** 后端那句原文（注释里保留，便于对日志） */
export const SESSION_BUSY_TEXT = '该会话有正在执行的任务'

/** 文本里是否带着「会话正忙」的原文 */
export function isSessionBusyText(text: string): boolean {
  return (text || '').includes(SESSION_BUSY_TEXT)
}