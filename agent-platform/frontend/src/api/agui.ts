/**
 * AG-UI 协议 API 层
 *
 * 对接后端 agentscope-agui-spring-boot-starter 提供的 AG-UI 标准端点：
 * - POST /agui/run/{agentId} — 流式对话入口（含 HITL resume）
 *
 * HITL 流程（AG-UI v2 官方语义）：
 *   1. 前端 POST { threadId, runId, messages:[userMsg] } 发起对话。
 *   2. 后端以 SSE 推送 RUN_STARTED / TEXT_MESSAGE_* / TOOL_CALL_* 等；
 *      若需要用户确认，最后一个事件是
 *        RUN_FINISHED { outcome: { type: 'interrupt', interrupts: [...] } }
 *   3. 用户在前端操作后，再次 POST 同一 (threadId, runId)，body 带：
 *        { threadId, runId, messages: [], resume: [{ interruptId, status, payload }] }
 *   4. 后端继续流式推送 RUN_STARTED / ... / RUN_FINISHED { outcome: { type: 'success' } }。
 */

import type { ContentBlock } from '@agentscope-ai/agentscope/message';

import type { AguiResumeItem } from './agui-types';
import { client } from './client';

/**
 * AG-UI v2 `RunAgentInput`：与后端 starter 期望字段一致。
 *
 * @param threadId - 会话 ID（对应平台 sessionId）
 * @param runId - Agent ID（后端要求）—— 命中同一 run 才能用 `resume[]` 续跑
 * @param messages - 消息历史，每条 message 的 content 只保留 type+text
 * @param resume - HITL 恢复数组（仅在 outcome=interrupt 后携带）
 */
export interface AguiRunRequest {
	threadId: string;
	runId: string;
	messages: Array<{
		id: string;
		role: 'user' | 'assistant' | 'tool';
		content: Array<{ type: string; text: string }>;
		tool_call_id?: string;
		/** 平台/系统注入消息（静默补发）标记：synthetic=true 在 transcript 中不渲染。 */
		metadata?: { synthetic?: boolean };
	}>;
	resume?: AguiResumeItem[];
	/**
	 * 对话选模型（2026-09-19 需求）：携带「模型凭证」里选中的凭证与模型，
	 * 后端 PlatformAguiRuntimeContextResolver 据此用该凭证发起 run；
	 * 不携带 = 使用智能体配置的默认模型。自定义模型名直接传 model 字符串。
	 */
	forwardedProps?: {
		credential_id?: string;
		model?: string;
	};
}

/**
 * 解析 SSE 流中的 AgentEvent
 *
 * AG-UI starter 默认每行一个 `data: {...}`；也存在纯 JSON 行（前端兼容）。
 * 解析时统一裁掉 `data:` 前缀，并跳过非 JSON 行（`event:` / `:heartbeat`）。
 *
 * @param response - fetch Response 对象
 * @param onEvent - 每个事件触发回调
 * @param signal - AbortSignal 用于取消
 */
export async function parseAguiStream(
	response: Response,
	onEvent: (event: unknown) => void,
	signal?: AbortSignal,
): Promise<void> {
	if (!response.ok || !response.body) {
		throw new Error(`请求失败（${response.status}）`);
	}

	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;

			buffer += decoder.decode(value, { stream: true });

			// 后端默认每行 `data: {...}`，但也存在纯 JSON 行；
			// 任意 \n 都视为分隔，按行消费。
			let sep: number;
			while ((sep = buffer.indexOf('\n')) >= 0) {
				const line = buffer.slice(0, sep).trim();
				buffer = buffer.slice(sep + 1);
				if (line) {
					processJsonLine(line, onEvent);
				}
			}

			if (signal?.aborted) {
				break;
			}
		}

		// 处理尾部可能残留的数据
		if (buffer.trim()) {
			processJsonLine(buffer.trim(), onEvent);
		}
	} finally {
		reader.releaseLock();
	}
}

/**
 * 处理单个 SSE / JSON 行：裁剪 `data:` 前缀、跳过空 / 非 JSON 控制行。
 */
function processJsonLine(line: string, onEvent: (event: unknown) => void): void {
	let jsonStr = line;
	if (jsonStr.startsWith('data:')) {
		jsonStr = jsonStr.slice(5).trim();
	}

	// 只解析以 { 或 [ 开头的 JSON。SSE 的 `event:` / `:` 注释行直接忽略。
	const firstChar = jsonStr.charCodeAt(0);
	if (firstChar !== 123 /* { */ && firstChar !== 91 /* [ */) return;

	try {
		const event = JSON.parse(jsonStr);
		onEvent(event);
	} catch {
		// 忽略格式错误
	}
}

export const aguiApi = {
	/**
	 * 发起 AG-UI 流式对话 / HITL resume
	 *
	 * @param agentId - Agent ID
	 * @param body - 请求体（threadId + runId + messages + 可选 resume）
	 * @returns fetch Response 对象（需调用 parseAguiStream 解析）
	 */
	run: (agentId: string, body: AguiRunRequest): Promise<Response> => {
		return client.stream(`/agui/run/${agentId}`, {
			method: 'POST',
			body,
		}) as Promise<Response>;
	},
};

// ─── type re-exports so legacy import path keeps working ─────────────────────
export type { AguiResumeItem } from './agui-types';

// Re-export to keep type imports tidy (ContentBlock is used by callers downstream).
export type { ContentBlock };