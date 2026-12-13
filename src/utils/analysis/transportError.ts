import { isSessionBusyText } from './sessionBusy'

/**
 * 模型流 / 网关类错误的统一判据与「继续任务」提示。
 *
 * 这类错误的原文是英文（SSE/NDJSON、RST_STREAM、IOException、网关 5xx…），
 * 对用户没有可操作性；但它通常不是用户操作问题，后台也可能还在重试。
 * 统一在这里判断，避免各个界面各写一份正则、文案漂移。
 */

/** 「模型流中断」类错误（只决定要不要继续跟随 / 要不要给继续提示，不改原文） */
export const TRANSPORT_ERROR_RE =
  /transport error|SSE\/NDJSON|RST_STREAM|stream failed|java\.io\.IOException|ECONNRESET|ECONNABORTED|socket hang up|ERR_NETWORK|Failed to fetch|NetworkError|network error|无法连接后端服务|请求超时|流意外断开|后端网关暂时不可用|网关超时|网关错误|HTTP 50[234]|HTTP 52[0-4]/i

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

export interface ClassifiedLiveError {
  title: string
  body: string
  hintHtml: string
}

/** 对流内错误做结构化归类，用于渲染准确的中文错误卡标题与可操作提示。 */
export function classifyLiveError(raw: string): ClassifiedLiveError {
  if (isReasoningPassbackError(raw)) {
    return { title: '模型历史回传异常', body: raw, hintHtml: transportRetryHintHTML(raw) }
  }
  if (isSessionBusyText(raw)) {
    return {
      title: '当前会话正在执行其他任务',
      body: '同一会话同时只能执行一条任务，请等当前任务收尾后再试，或先停止当前任务。',
      hintHtml: '',
    }
  }
  if (/invalid tool result ids/i.test(raw)) {
    return {
      title: '确认卡片已过期',
      body: '当前确认卡片的编号已失效，请刷新页面后重新处理右栏确认卡。',
      hintHtml: '',
    }
  }
  if (/unresolved interrupts|resume does not match|must cover all open interrupts/i.test(raw)) {
    return {
      title: '还有未处理的确认卡片',
      body: '请先提交或取消右栏「闸门」中的待确认卡片，再继续发送消息。',
      hintHtml: '',
    }
  }
  if (/401|登录已过期|智能体侧登录已失效|unauthorized|InvalidApiKey/i.test(raw)) {
    return { title: '登录或鉴权异常', body: raw, hintHtml: '' }
  }
  if (/429|rate limit|too many requests|限流|配额/i.test(raw)) {
    return { title: '模型服务繁忙或触发限流', body: raw, hintHtml: '' }
  }
  if (isTransportErrorText(raw)) {
    return { title: '连接中断', body: raw, hintHtml: transportRetryHintHTML(raw) }
  }
  return { title: '智能体执行出错', body: raw, hintHtml: '' }
}
