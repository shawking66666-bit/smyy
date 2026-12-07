/**
 * 模型流 / 网关类错误的统一判据与「继续任务」提示。
 *
 * 这类错误的原文是英文（SSE/NDJSON、RST_STREAM、IOException、网关 5xx…），
 * 对用户没有可操作性；但它通常不是用户操作问题，后台也可能还在重试。
 * 统一在这里判断，避免各个界面各写一份正则、文案漂移。
 */

/** 「模型流中断」类错误（只决定要不要继续跟随 / 要不要给继续提示，不改原文） */
export const TRANSPORT_ERROR_RE =
  /transport error|SSE\/NDJSON|RST_STREAM|stream failed|IOException|ECONNRESET|ECONNABORTED|Failed to fetch|NetworkError|network error|无法连接后端服务|请求超时|流意外断开|网关|HTTP 50[234]/i

export function isTransportErrorText(text: string): boolean {
  return !!text && !isReasoningPassbackError(text) && TRANSPORT_ERROR_RE.test(text)
}

export function isReasoningPassbackError(text: string): boolean {
  return /reasoning_content[\s\S]*must be passed back/i.test(text)
}

export const REASONING_PASSBACK_HINT =
  '模型接口拒绝了请求：会话历史缺少必须回传的思考内容（reasoning_content）。请由智能体平台维护者检查模型适配器的历史回传；反复发送「继续任务」通常无法解决。'

/** 「继续任务」提示（纯文本；用于 humanizeFailure 等字符串拼接场景）。
 *  挂着的确认卡必须先处理 —— 直接发「继续任务」会被平台当作 HITL 中断恢复，
 *  只会重新渲染闸门，不会推进任务。 */
export const TRANSPORT_RETRY_HINT =
  '如果右栏还有确认卡，先提交或取消它；没有的话，在下方输入框发送「继续任务」，智能体就会从断点接着完成这一步。'

/** 错误块里那行小字（HTML；只对模型流 / 网关类错误出现） */
export function transportRetryHintHTML(text: string): string {
  if (isReasoningPassbackError(text)) return `<small class="transport-retry-hint">${REASONING_PASSBACK_HINT}</small>`
  return isTransportErrorText(text)
    ? `<small class="transport-retry-hint">${TRANSPORT_RETRY_HINT}</small>`
    : ''
}
