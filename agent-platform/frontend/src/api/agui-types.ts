/**
 * AG-UI 事件类型导出
 *
 * 从 AgentScope SDK 重新导出常用的事件类型，供 usePlatformMessages 使用。
 * 确保与 AG-UI 流式对话事件的类型安全。
 *
 * HITL 中断从此处导出：AG-UI v2 starter 在 `RUN_FINISHED.outcome.interrupts[]`
 * 中下发需要用户回应的中断点，前端用 `resume[]` 在下一次 POST 同一
 * `(threadId, runId)` 的请求里恢复。
 */

export { EventType } from '@agentscope-ai/agentscope/event';

// AgentEvent 基类
export type {
	AgentEvent,
} from '@agentscope-ai/agentscope/event';

// 特定事件类型
export type {
	ReplyStartEvent,
	ReplyEndEvent,
	DataBlockStartEvent,
	DataBlockDeltaEvent,
	DataBlockEndEvent,
	CustomEvent,
} from '@agentscope-ai/agentscope/event';

// 消息类型
export type {
	Msg,
	ContentBlock,
	TextBlock,
	ThinkingBlock,
	ToolCallBlock,
	ToolResultBlock,
} from '@agentscope-ai/agentscope/message';

// 消息构造函数
export {
	AssistantMsg,
	UserMsg,
	SystemMsg,
	appendEvent,
} from '@agentscope-ai/agentscope/message';

// ─── AG-UI v2 HITL 中断（与后端 agentscope-agui-spring-boot-starter 对齐） ───

/**
 * `RUN_FINISHED.outcome.interrupts[]` 中单条中断的描述（参见 AG-UI v2 docs）。
 * AgentScope Java 把工具确认 / 外部执行两类中断都映射为 `reason: "tool_call"`。
 */
export interface AguiInterrupt {
	/** AG-UI v2 官方 ID，形如 `reply-1:call-1`（replyId 与 toolCallId 拼接）。 */
	id: string;
	/** 中断原因。AgentScope Java 工具类中断固定为 `tool_call`。 */
	reason: 'tool_call' | string;
	/** 关联的工具调用 ID（在 `reason: 'tool_call'` 时必填）。 */
	toolCallId?: string;
	/** 人类可读的提示信息。 */
	message?: string;
	/**
	 * AgentScope 在 metadata 里携带上下文：
	 *   - `agentscope.interruptKind`: `'permission_confirm'` | `'external_execution'`
	 *   - `toolName`: 工具名
	 *   - `toolInput`: 工具入参对象
	 *   - `toolContent`: 工具入参的 JSON 字符串（与 `toolInput` 等价）
	 *   - `replyId`: 触发该中断的 replyId（用于回填 messageId）
	 */
	metadata?: Record<string, unknown> & {
		'agentscope.interruptKind'?: string;
		toolName?: string;
		toolInput?: Record<string, unknown>;
		toolContent?: string;
		replyId?: string;
	};
	/** AG-UI v2 推荐的回传 schema（用于 UI 校验）。 */
	responseSchema?: Record<string, unknown>;
}

/**
 * `RUN_FINISHED` 顶层 `outcome` 字段形状。
 * - `type: 'success'`：正常收尾，`interrupts` 不存在。
 * - `type: 'interrupt'`：HITL / 外部执行等待用户，`interrupts` 是必填数组。
 * - `type: 'error'`：错误收尾。
 */
export interface AguiRunFinishedOutcome {
	type: 'success' | 'interrupt' | 'error' | string;
	interrupts?: AguiInterrupt[];
	result?: unknown;
}

/**
 * AG-UI `resume[]` 数组中单条响应：与 docs 中
 * `{ interruptId, status: 'resolved'|'cancelled', payload }` 完全对应。
 */
export interface AguiResumeItem {
	interruptId: string;
	status: 'resolved' | 'cancelled';
	payload?: {
		approved?: boolean;
		editedArgs?: Record<string, unknown>;
		output?: string;
		[key: string]: unknown;
	};
	metadata?: Record<string, unknown>;
}

/**
 * 把 `(replyId, toolCallId)` 拼成 AG-UI 中断 ID（与后端 starter 拼法一致）。
 */
export function aguiInterruptKey(replyId: string, toolCallId: string): string {
	return `${replyId}:${toolCallId}`;
}

/**
 * 解析中断携带的 `toolInput`：优先读 `metadata.toolInput`，否则回退到 `toolContent`。
 */
export function readInterruptToolInput(interrupt: AguiInterrupt): Record<string, unknown> {
	const meta = interrupt.metadata ?? {};
	if (meta.toolInput && typeof meta.toolInput === 'object') return meta.toolInput;
	if (typeof meta.toolContent === 'string' && meta.toolContent.length > 0) {
		try {
			const parsed = JSON.parse(meta.toolContent) as Record<string, unknown>;
			return parsed && typeof parsed === 'object' ? parsed : {};
		} catch {
			return {};
		}
	}
	return {};
}