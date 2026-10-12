/**
 * AG-UI 协议适配层：usePlatformMessages
 *
 * 完整支持 AG-UI v2 事件：文本、思考、工具调用、人在回路（HITL）、
 * 流内表单（ui_form_advanced）与审批闸门（ui_gate）。
 *
 * HITL 恢复语义：后端在 `RUN_FINISHED.outcome.interrupts[]` 中告知哪些
 * 工具调用需要用户决定；前端在 ConfirmCard/FormCard 操作后，把回复
 * 写成 `resume[]` 数组，再次 POST 同一 `(threadId, runId)` 让 agent 续跑。
 */

import type {
	ContentBlock,
	Msg,
	TextBlock,
	ToolCallBlock,
	ToolResultBlock,
	ToolResultState,
} from '@agentscope-ai/agentscope/message';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ChatModelConfig } from '@/api';
import { aguiApi, parseAguiStream, type AguiResumeItem, type AguiRunRequest } from '@/api/agui';
import {
	type AguiInterrupt,
	type AguiRunFinishedOutcome,
	type PlatformThinkingBlock,
	aguiInterruptKey,
	readInterruptToolInput,
} from '@/api/agui-types';
import { platformApi } from '@/api/platform';
import type {
	PlatformFormBlock,
	PlatformSession,
	PlatformSessionTurn,
} from '@/api/platform';
import { sessionApi } from '@/api/session';
import { composeUserText, type FileRef } from '@/components/chat/attachments';
import { isGateRejection, visibleAssistantText } from '@/components/chat/message-visibility';
import {
	mergeTranscript,
	NOTIFY_HEALTHY_SYNC_INTERVAL_MS,
	TRANSCRIPT_SYNC_INTERVAL_MS,
} from '@/hooks/transcriptSync';
import { TranscriptQueue } from '@/hooks/transcriptQueue';
import type { ReplyPhase } from '@/hooks/useMessages';
import { isNotifyStreamConnected, subscribeSessionActivity } from '@/hooks/useNotifyStream';
import { notifySessionsChanged } from '@/lib/chat-nav';
import { createSessionId } from '@/lib/session-id';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/**
 * ui_form 表单值共享存储：UiFormRenderer 写入，onUserConfirm 提交时读取。
 * 仍保留旧式 entrypoint 供 tool-renderer 复用。
 */
export const uiFormStore = new Map<string, Record<string, unknown>>();

const now = () => new Date().toISOString();

/**
 * 事件重放的重复预判：聚出本批每个 messageId 的完整正文，与本地已有正文比对。
 *
 * 事件通道按 messageId 判重、转录通道按正文文本判重，两套 id 空间不相交——
 * 转录已渲染过的段落经事件重放会再建一条（同一段正文出现两次）。这里把判重
 * 口径统一到正文：命中的 messageId 整组跳过。
 *
 * 两点保守设计：① 只取 TEXT_MESSAGE_CONTENT 聚合，工具调用等其余事件不受影响；
 * ② 判定用全等——正文跨页截断时聚合不完整、不会命中，宁可漏判一次，也不误删
 * 事件通道真正要先于转录呈现的新内容。
 */
function collectDuplicateReplayIds(
	events: readonly { payload?: unknown }[],
	localMsgs: readonly Msg[],
): Set<string> {
	const pendingTexts = new Map<string, string>();
	for (const ev of events) {
		const p = ev?.payload as
			| { type?: unknown; messageId?: unknown; delta?: unknown }
			| undefined;
		if (!p || typeof p.messageId !== 'string' || typeof p.delta !== 'string') continue;
		if (p.type !== 'TEXT_MESSAGE_CONTENT') continue;
		pendingTexts.set(p.messageId, (pendingTexts.get(p.messageId) ?? '') + p.delta);
	}
	if (pendingTexts.size === 0) return new Set<string>();

	// 本地正文两种形态都登记（与 transcriptSync 的 present 判定同一口径）：
	// 转录侧建的消息已过 visibleAssistantText，事件侧存的是原始 delta。
	const localTexts = new Set<string>();
	for (const m of localMsgs) {
		if (m.role !== 'assistant') continue;
		const text = m.content
			.filter((b): b is TextBlock => b.type === 'text')
			.map((b) => b.text)
			.join('\n');
		if (!text) continue;
		localTexts.add(text);
		localTexts.add(visibleAssistantText(text));
	}

	const duplicated = new Set<string>();
	for (const [id, text] of pendingTexts) {
		if (localTexts.has(text) || localTexts.has(visibleAssistantText(text))) {
			duplicated.add(id);
		}
	}
	return duplicated;
}
const uid = () => crypto.randomUUID();

/** 打开会话时尾部恢复的服务端消息条数（total 超过它则顶部还有更早消息）。 */
const TRANSCRIPT_RESTORE_LIMIT = 300;
/** 向上翻页每次拉取的服务端消息条数。 */
const TRANSCRIPT_PAGE_LIMIT = 200;
/** 后台跟随态增量拉取 AG-UI 事件的单次条数（后端 MAX_LIMIT 上限 1000）。 */
const AGUI_EVENT_PAGE_LIMIT = 1000;

/**
 * 单页事件数超过此值即判定为「批量回放」并启用分段节流。
 *
 * SSE 直连是逐条网络事件到达，天然有间隔；事件重放则是一次拉回一页、
 * 在同一个任务里同步 for 循环喂给 handleAgentEvent，React 18 把上千次
 * setState 批成单次渲染 ⇒ 思考/正文 delta 整段跃现（实测思考 delta
 * 均 7 字符，但断流期间单页可达数千条，与直播态观感完全两样）。
 */
const REPLAY_BULK_THRESHOLD = 200;

/** 批量回放每段之间的间隔（ms）。 */
const REPLAY_CHUNK_INTERVAL_MS = 24;

/** 同一块内每段最多处理多少条 delta：单块可达上千条，需块内再分级。 */
const REPLAY_DELTA_PER_STEP = 40;

/** 事件重放用到的最小事件形状（只需 payload 与诊断用的 eventType）。 */
interface AguiEventLike {
	eventType?: string;
	payload?: unknown;
}

/**
 * 把一页事件按「内容块 + 块内节奏」切成连续的段。
 *
 * 为什么要两级切分：
 * - **块边界**：固定条数切分会跨块，一段里同时推进多个尚未完成的思考块 ⇒
 *   屏幕「多个块并行输出」，而真实时序是串行的（实测相邻块 messageId 零交叠）。
 * - **块内分级**：单块可以很大（实测一个思考块 1593 条 delta，占满一整页），
 *   只按块切等于整块一次推进，仍是跃现。故块内再按 {@link REPLAY_DELTA_PER_STEP}
 *   条一档，每档之间等一帧。
 *
 * 实测节奏：思考 delta 每 200 条约 8～25 秒（≈20ms/条），故每档 40 条 +
 * 24ms 间隔不会比真实更慢，观感接近直播态。
 *
 * 切分规则（AG-UI 语义）：
 * - `*_MESSAGE_START` / `*_BLOCK_START` 开新段并建立所属 messageId；
 * - delta（`*_CONTENT` / `*_DELTA`）归入当前 messageId 的段；messageId 变化
 *   或累计条数达上限即封段另起——不依赖「块严格不交错」的假设，双保险。
 * - 其余事件（`TOOL_CALL_*`、`RUN_*` 等）附在当前段尾，不单独占段。
 */
function segmentByBlock(
	events: readonly AguiEventLike[],
	duplicated: ReadonlySet<string>,
): AguiEventLike[][] {
	const segments: AguiEventLike[][] = [];
	/** 当前段正在推进的 messageId（由最近的 START 或 delta 建立）。 */
	let currentId: string | null = null;
	/** 当前段内累计的 delta 条数，达上限即封段（同一块太长时切成多段）。 */
	let deltas = 0;
	for (const ev of events) {
		const p = ev?.payload as { type?: unknown; messageId?: unknown } | undefined;
		const type = typeof p?.type === 'string' ? p.type : '';
		const mid = typeof p?.messageId === 'string' ? p.messageId : null;
		// 判重命中的整组跳过（与逐条重放同一口径）。
		if (mid && duplicated.has(mid)) continue;
		const startsBlock = type.endsWith('_MESSAGE_START') || type.endsWith('_BLOCK_START');
		const isDelta = type.endsWith('_MESSAGE_CONTENT') || type.endsWith('_BLOCK_DELTA');
		const newOwner = startsBlock || (isDelta && mid !== currentId);
		const tooLong = isDelta && deltas >= REPLAY_DELTA_PER_STEP;
		if (newOwner || tooLong || segments.length === 0) {
			segments.push([]);
			deltas = 0;
			if (mid) currentId = mid;
		}
		if (isDelta) deltas += 1;
		segments[segments.length - 1].push(ev);
	}
	return segments;
}

function textBlock(text: string, id?: string, created_at?: string): TextBlock {
	return { type: 'text', text, id: id ?? uid(), created_at: created_at ?? now() };
}

function thinkingBlock(text: string, streaming = false): PlatformThinkingBlock {
	return {
		type: 'thinking',
		thinking: text,
		id: uid(),
		created_at: now(),
		...(streaming ? { streaming: true } : {}),
	};
}

/**
 * 思考块的多流归组键：优先 AG-UI 标准的 `messageId`（REASONING_MESSAGE_*），
 * RAW 思考事件（THINKING_BLOCK_*）退回 `replyId:blockId`（与后端 srv 录制器
 * 的 messageId 命名规则一致）。拿不到任何身份字段时返回 null，调用方退回
 * 「最后一块」旧行为。
 *
 * <p>为什么必须按 id 归组而不能按「最后一块」：一场 run 里可以同时有多个
 * 思考流在事件序列上交错——主智能体分段思考（每段独立 messageId）+ 服务端
 * 续跑 run + 转录同步在重放段间隙插入完整块。按「最后一块」路由会让 A 流的
 * delta 被 B 流的 START 拦腰截断：B 的空块只接到 A 的一个 delta 碎片，正文
 * 被切成十几个「深度思考」碎块（2026-10-05 20:59 实测截图）。</p>
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function thinkingBlockKey(event: any): string | null {
	if (typeof event?.messageId === 'string' && event.messageId) return event.messageId;
	const replyId = typeof event?.replyId === 'string' ? event.replyId : '';
	const blockId = typeof event?.blockId === 'string' ? event.blockId : '';
	if (replyId && blockId) return `${replyId}:${blockId}`;
	return null;
}

function toolCallBlock(
	id: string,
	name: string,
	input: Record<string, unknown>,
	state: ToolCallBlock['state'],
): ToolCallBlock {
	return {
		type: 'tool_call',
		id,
		name,
		input: JSON.stringify(input),
		state,
		created_at: now(),
	};
}

function toolResultBlock(
	id: string,
	name: string,
	output: string,
	state: ToolResultState,
): ToolResultBlock {
	return { type: 'tool_result', id, name, output, state, created_at: now() };
}

function userMsg(text: string): Msg {
	// 用户消息非流式产出：文本块直接落 finished_at。缺了它 ASBlock 的
	// isAnimating={!block.finished_at} 会给用户气泡也挂打字光标（且永不消失，
	// 没有任何 END 事件会来收尾它）——实测光标在用户消息上持续闪烁。
	const created = now();
	return {
		id: uid(),
		name: 'user',
		role: 'user',
		content: [{ ...textBlock(text), finished_at: created }],
		metadata: {},
		created_at: created,
	};
}

/**
 * 信息流中的表单提交事件。
 * 表单答案仍以可读文本发送给后端驱动 agent，但不再伪装成普通用户气泡。
 */
function formSubmissionMsg(
	block: PlatformFormBlock,
	values: Record<string, unknown>,
	answerText: string,
): Msg {
	// AgentScope metadata only accepts its recursive JSONSerializableObject type;
	// take a JSON snapshot so the richer UI union types remain runtime-identical
	// while satisfying the SDK contract.
	const snapshot = (value: unknown): JsonValue =>
		JSON.parse(JSON.stringify(value)) as JsonValue;
	return {
		// 保留真实答案作为消息正文，便于 transcriptSync 与后端转录去重；
		// ASMessageBubble 会依据 metadata 将它渲染成提交事件，而非普通气泡。
		...userMsg(answerText),
		metadata: {
			formSubmission: true,
			formTitle: block.title,
			formPages: snapshot(block.pages),
			formValues: snapshot(values),
		},
	};
}

/** 把单个表单值渲染为可读文本（与后端 formatValue 对齐）。 */
function formatFormValue(v: unknown): string {
	if (Array.isArray(v)) return v.map(String).join('、');
	return v == null ? '' : String(v);
}

/**
 * 表单结构签名（只看 pages 结构）：
 * 判断两个结构化表单工具是否「同一闸门的多份拷贝」。同一条 reply 里 agent
 * 可能重复调用同内容表单（2026-09-05 闸门1 实测开 2 个，pages 逐字节相同但
 * title/description/submitLabel 文案略有出入）——按 pages 结构归组，一次用户
 * 决定同时答复同组全部 interrupt，否则后端拒绝（resume 未覆盖所有 open interrupts）。
 */
function formSignature(pages: unknown): string {
	return JSON.stringify(pages ?? []);
}

function isStructuredFormTool(name: string | undefined): boolean {
	return name === 'ui_form_advanced' || name === 'ui_gate';
}

/**
 * 把结构化表单答案渲染为 Agent 可消费的合成用户消息。
 *
 * 这里不再使用 welcome 命名：同一条链路同时服务欢迎表单、流内表单和审批闸门。
 * 前端信息流的展示事件由 formSubmissionMsg 单独负责，避免把传输格式和 UI 文案耦合。
 */
function formatFormSubmissionMessage(
	block: PlatformFormBlock,
	values: Record<string, unknown>,
): string {
	const lines: string[] = [];
	const formattedKeys = new Set<string>();
	for (const page of block.pages ?? []) {
		for (const item of page.items) {
			const v = values[item.key];
			if (v == null) continue;
			const label = item.label || item.key;
			lines.push(`- ${label}：${formatFormValue(v)}`);
			formattedKeys.add(item.key);
		}
	}
	// 保留 schema 外字段，兼容动态表单和前后端版本不一致的情况。
	for (const [key, value] of Object.entries(values)) {
		if (formattedKeys.has(key) || value == null) continue;
		lines.push(`- ${key}：${formatFormValue(value)}`);
	}
	return lines.length
		? `（用户通过表单提交以下信息）\n${lines.join('\n')}`
		: '（用户提交了表单，但未填写字段）';
}

/**
 * M11: 刷新页面后恢复未提交表单。
 *
 * 在「意向收集阶段」这种典型流程里：用户点「开始」→ agent 调
 * ui_form_advanced 弹出 FormCard → 用户没填就刷新页面。原 run 已
 * 死，但转录里仍有一条 assistant Msg 包含未配对 tool_result 的
 * ui_form_advanced tool_call（state = allowed/asking/submitted），
 * 其 input 完整保留了 pages / title / description / submitLabel。
 *
 * mergeTranscript 只还原 msgs，不重建 form React state —— 没它的话用户
 * 看到「已处理 Xs + 文本 + 输入框」的死局，agent 早已结束 reply，
 * 任何 input 都得不到响应。本函数扫末尾 assistant Msg，重建 PlatformFormBlock，
 * 让 FormCard 重新出现；submitForm 的 stream 分支再做 fallback（详见下方），
 * 让 agent 通过 user message 收到答案继续推进。
 */
/**
 * 判定某工具结果是否为「中断占位 ERROR」，而非真实提交结果。
 *
 * 框架在 HITL 工具（ui_gate / ui_form_advanced）被中断/打断时会把 tool_call 补成
 * error result（"Previous tool execution failed or was interrupted"），它不是主编
 * 决定；HitlRecoveryGuard 同口径（ERROR 占位 ≠ 已决）。restorePendingForm 把此类
 * 结果排除在「已消费」判定之外，否则被打断后重新渲染的挂起闸门永远不会出现在
 * 前端（2026-09-12 实测：probe 打断闸门1 → 旧闸门带 ERROR、新闸门不可见）。
 */
function isErrorPlaceholder(output: unknown): boolean {
	const text = typeof output === 'string' ? output : '';
	return (
		text.includes('Previous tool execution failed or was interrupted') ||
		text.trimStart().startsWith('[ERROR]')
	);
}

/**
 * 表单提交消息的文本前缀（与后端 HitlRecoveryGuardMiddleware.FORM_SUBMISSION_PREFIXES
 * 及本文件 formatFormSubmissionMessage 的文案保持同一契约）。
 */
const FORM_SUBMISSION_TEXT_PREFIXES = [
	'（用户通过表单提交以下信息）',
	'（用户提交了表单，但未填写字段）',
] as const;

/**
 * 判定某条 user 消息是否为「表单提交」消息（主编对闸门/表单的正式答复）。
 *
 * 本地即时消息带 metadata.formSubmission=true；转录合并恢复的消息由
 * transcriptSync.formSubmissionMetadata 从文本前缀解析出同一 metadata，
 * 两条路径口径一致，文本前缀兜底覆盖历史消息。
 */
function isFormSubmissionUserMsg(m: Msg): boolean {
	if (m.role !== 'user') return false;
	if (
		(m.metadata as { formSubmission?: unknown } | undefined)?.formSubmission === true
	) {
		return true;
	}
	const text = m.content
		.filter((b): b is TextBlock => b.type === 'text')
		.map((b) => b.text)
		.join('\n')
		.trimStart();
	return FORM_SUBMISSION_TEXT_PREFIXES.some((p) => text.startsWith(p));
}

function restorePendingForm(msgs: Msg[]): PlatformFormBlock | null {
	// 扫描最后一个 user turn 之后的全部连续 assistant 消息，而不是只看最后一条。
	// 后端可能先产出结构化表单，再追加“进度总结”等 assistant 消息；
	// 若只检查最后一条消息，前一条仍未配对的表单会被漏掉，HITL 卡片就不会渲染。
	let turnStart = msgs.length - 1;
	while (turnStart >= 0 && msgs[turnStart].role === 'assistant') turnStart--;
	for (let i = turnStart + 1; i < msgs.length; i++) {
		const assistant = msgs[i];
		if (assistant.role !== 'assistant') continue;
		for (const block of assistant.content) {
			if (block.type !== 'tool_call') continue;
			if (!isStructuredFormTool(block.name)) continue;
			// 已消费判定一：终态直接跳过。提交路径（submitForm / submitFormAsUserMessage）
			// 成功发起后会把 tool_call 置为 finished——若这里不查 state，5s transcript
			// 同步（changed → activatePendingTranscriptForm）会把已提交的表单/闸门
			// 重新弹出（实测：闸门提交后卡片反复复活，主编误以为要重复提交）。
			// 'allowed' 例外（2026-09-13）：wakeup 续跑轮渲染的闸门在转录里
			// state=allowed（工具已获准执行→挂起等待提交）且无 tool_result——
			// 它就是「未决闸门」本身，必须放行到下方跨消息配对判定，否则
			// wakeup 路径的 HITL 闸门永远不渲染、流程停滞。
			if (
				block.state !== 'asking' &&
				block.state !== 'submitted' &&
				block.state !== 'pending' &&
				block.state !== 'allowed'
			) {
				continue;
			}
			// 已消费判定二：跨消息配对 tool_result。后端 transcript 中 tool_result 是
			// 独立 role=tool 消息，mergeTranscript 的宽松 present 规则（本地已有
			// tool_call 即视为已处理）会让它永不落入本地，因此不能只看同一条
			// assistant 消息内是否配对——必须全局扫。
			// ERROR 占位例外：框架在闸门被中断/打断时会把旧 tool_call 补成
			// "Previous tool execution failed or was interrupted" 的 error result——
			// 它是占位而非主编决定（HitlRecoveryGuard 同口径），且父会话随后会重新
			// 渲染同一闸门。若把 ERROR 也算已消费，重渲染的那个挂起闸门将永远不会
			// 被恢复渲染（实测：probe 打断闸门1 → 旧闸门带 ERROR、新闸门前端不可见）。
			const hasResult = msgs.some((m) =>
				m.content.some(
					(b) =>
						b.type === 'tool_result' &&
						b.id === block.id &&
						!isErrorPlaceholder(b.output),
				),
			);
			if (hasResult) continue;

			// 已消费判定二之二：**用户拒绝**的闸门（按 output 判定）。
			//
			// <p>拒绝不发表单提交 user 消息（判据三不命中），且其 tool_result 在
			// 当前转录链路上通常不落本地（role=tool 分支只把 tool_call 置 finished，
			// 宽松 present 规则下 result 被吞），故判据二对「拒绝」实际不可依赖。
			// 本判据显式认 output 里的 approved=false，与判据二互为冗余：一旦后端
			// 把拒绝结果落地（或转录合并口径变化），无需再改此处即可正确判定
			// 「拒绝过 ⇒ 已决」（2026-10-09 用户报障：拒绝后刷新闸门重新渲染，
			// 反复必现）。</p>
			const rejected = msgs.some((m) =>
				m.content.some(
					(b) =>
						b.type === 'tool_result' &&
						b.id === block.id &&
						isGateRejection(b.output),
				),
			);
			if (rejected) continue;

			// 已消费判定三（2026-09-19）：该 tool_call 之后存在表单提交 user 消息。
			// 与后端 HitlRecoveryGuardMiddleware 同口径（提交消息 = 闸门已决）：
			// 降级 user-message 提交路径 / wakeup 平台通道下，闸门的 tool_result 是
			// 框架自动补的 ERROR 占位（上方被刻意排除出 hasResult），若不认提交消息，
			// 每次转录同步/刷新恢复都会把刚确认的表单当未决重新弹出（用户实测：
			// 「明明刚确认了的，马上又弹出来」）。位置语义保证不误伤：模型在收到
			// 提交后重新渲染的新闸门，其 tool_call 位于提交消息之后，依旧会被弹出。
			const decidedBySubmission = msgs.some(
				(m, mi) => mi > i && isFormSubmissionUserMsg(m),
			);
			if (decidedBySubmission) continue;

			let input: Record<string, unknown>;
			try {
				input = JSON.parse(block.input || '{}');
			} catch {
				return null;
			}

			const title = typeof input['title'] === 'string' ? String(input['title']) : '表单';
			const description =
				typeof input['description'] === 'string' ? String(input['description']) : '';
			const submitLabel =
				typeof input['submitLabel'] === 'string' ? String(input['submitLabel']) : undefined;
			const pages = Array.isArray(input['pages'])
				? (input['pages'] as PlatformFormBlock['pages'])
				: [];
			if (pages.length === 0) return null;

			return {
				id: block.id,
				title,
				description,
				pages,
				submitLabel,
				closeable: true,
			};
		}
	}
	return null;
}

/**
 * 对话模型选择（2026-09-19 需求）的注入口：宿主组件持有所选模型状态，
 * 通过 getModelSelection 惰性读取——run 发起时刻的最新选择会随每个
 * run（新消息 / resume / cancel）经 forwardedProps 发给后端。
 *
 * getWebSearchEnabled（2026-09-23「联网搜索」开关）：同款惰性读取；
 * false = 用户显式关闭，随 forwardedProps.web_search='off' 发送；
 * true / null（未提供）= 默认开启，不带字段走后端默认语义。
 */
export interface PlatformChatOptions {
	getModelSelection?: () => ChatModelConfig | null;
	getWebSearchEnabled?: () => boolean | null;
	/** 试运行调试模式（在线调试 2026-09-24）：true 时每个 run 携带 debug='1'，
	 * 后端装配期用编辑页登记的调试草稿覆盖发布配置。 */
	getDebugMode?: () => boolean | null;
}

/**
 * 平台运行时 → 参考对话页（ChatContent / ASMessageBubble / ConfirmCard）适配层。
 *
 * 完整 AG-UI v2 适配版：支持所有标准事件与 HITL resume[] 通道。
 */
export function usePlatformMessages(
	agentId: string | null,
	initialSessionId?: string | null,
	options?: PlatformChatOptions,
) {
	const [sessionId, setSessionId] = useState(() => initialSessionId || createSessionId());
	const [sessions, setSessions] = useState<PlatformSession[]>([]);
	/** 会话列表是否已完成首次加载（后端列表是会话存在性的一事实来源）。 */
	const [sessionsLoaded, setSessionsLoaded] = useState(false);
	const [msgs, setMsgs] = useState<Msg[]>([]);

	// ---------- 转录分批加载游标（2026-09-30） ----------
	// 全量拉取在超长会话（转录十几 MB）下把浏览器内存/主线程打爆——打开会话只拉
	// 尾部窗口、轮询只拉增量、向上滚动按页 prepend。游标一律用「服务端消息 id」，
	// 与本地 Msg 数量解耦（一条服务端 assistant 消息会拆成多条本地 Msg）。
	/** 服务端全量转录条数（最近一次响应）。 */
	const serverTotalRef = useRef(0);
	/** 最后一条已加载服务端消息 id（增量轮询 after 游标）。 */
	const lastServerIdRef = useRef<string | null>(null);
	/** 最前一条已加载服务端消息 id（向上翻页 before 游标）。 */
	const oldestServerIdRef = useRef<string | null>(null);
	/**
	 * 转录展示节流队列：一轮轮询带回的整批消息先入队，按固定节奏合并进 msgs。
	 * 见 transcriptQueue.ts——数据层节流，让 msgs 逐条增长而非整批涌出。
	 */
	const transcriptQueueRef = useRef(new TranscriptQueue());
	/** 服务端是否还有更早的未加载消息。 */
	const [hasOlder, setHasOlder] = useState(false);
	const hasOlderRef = useRef(false);
	const [loadingOlder, setLoadingOlder] = useState(false);
	const loadingOlderRef = useRef(false);
	const applyHasOlder = useCallback((v: boolean) => {
		hasOlderRef.current = v;
		setHasOlder(v);
	}, []);
	const resetTranscriptCursors = useCallback(() => {
		serverTotalRef.current = 0;
		lastServerIdRef.current = null;
		oldestServerIdRef.current = null;
		applyHasOlder(false);
	}, [applyHasOlder]);
	/**
	 * 导航条锚点（整个会话的用户轮次索引）。
	 *
	 * 不能从 {@link msgs} 推导：转录分批加载后本地只有尾部若干条消息，推出来的
	 * 轮次会随加载窗口一起缩水，长会话里少到不足两个时整条导航条就不显示了。
	 * 锚点由服务端单独下发（见 api/platform.sessionTurns），只在打开会话与新增
	 * 用户轮次时拉取。
	 */
	const [navAnchors, setNavAnchors] = useState<PlatformSessionTurn[]>([]);

	const [phase, setPhase] = useState<ReplyPhase>('idle');
	const [error, setError] = useState<Error | null>(null);
	/**
	 * 服务端检测的「无法应答的权限确认残留」（progress.hitlStuck）：后台子任务的
	 * ASKING 卡片浮到前端但 resume 送达不了，用户无任何入口解卡。轮询 progress
	 * 发现后显示"恢复会话"横幅（调 recover 端点清除残留）。
	 */
	const [hitlStuck, setHitlStuck] = useState(false);
	/**
	 * 用户主动停止标记（stop 按钮本轮点击）：abort() 置位、下一个 run 启动时
	 * 清除。用于把「主动停止」与「异常中断」区分开——停止点击后 SSE 流的收尾
	 * 形态有三种（本地 abort 抛 AbortError / 后端先掐流导致无 RUN_FINISHED 的
	 * 正常流结束 / RUN_ERROR 事件），此前后两者都会落进「运行出错」红色横幅，
	 * 把用户自己的操作报成故障（2026-09-30 实测）。
	 */
	const userStopRequestedRef = useRef(false);
	/**
	 * 「停止」请求在途标记：防连点重复提交。
	 *
	 * <p><b>为什么必须锁</b>：abort() 原本无幂等保护，用户连点会发出多个
	 * {@code POST .../interrupt}（每个都是独立请求），后端每次都要跑一遍
	 * dispose+interrupt 等待收敛；而前端在 streaming 态点停止后 {@code phase}
	 * 仍是 {@code streaming}（按钮不变灰），用户看到「按钮没变」会继续点。
	 * 两者叠加 = 连点风暴。</p>
	 *
	 * <p>用 ref 而不是 state 判重：连点发生在同一 tick 内，state 尚未提交，
	 * 判重会失效（这是「防抖」用 ref、「渲染」用 state 的分界）。</p>
	 */
	const stopInFlightRef = useRef(false);
	/**
	 * 停止请求在途（用于按钮禁用态与「停止中」文案）。
	 *
	 * <p>与 {@link stopInFlightRef} 分工：ref 只管判重（同步、每 tick 都准），
	 * state 驱动渲染（按钮禁用/文案切换）。单靠 state 会漏判同 tick 内的连点，
	 * 单靠 ref 则界面无从反映「正在停止」。</p>
	 */
	const [stopping, setStopping] = useState(false);
	/**
	 * abort 控制器下是否有 run 真的在断（仅作诊断留痕，不驱动 UI）。
	 * 主动停止完成后的中性提示（区别于 error 红色横幅）：「会话已停止」。
	 * 下一次发起 run / 新建 / 切换 / 恢复会话时清除。
	 */
	const [stoppedNotice, setStoppedNotice] = useState(false);
	/**
	 * 后台跟随态：本地 SSE 已断（SSE 超时 / 连接池压力 / 网络抖动），但服务端
	 * run-status 探测确认 run 仍在执行。此状态下 phase 保持 'streaming'
	 * （会话列表 spinner + 输入框禁用 + 停止按钮可中断），内容由转录同步持续
	 * 合并，由 watchRemoteRun 轮询直至 run 真正结束再回 idle。
	 */
	const [remoteRunning, setRemoteRunning] = useState(false);
	const remoteRunningRef = useRef(false);
	/**
	 * 后台跟随态的内容水位线：已消费的 AG-UI 事件序号（`agui_events`）。
	 *
	 * 服务端自行发起的 run 没有 SSE，内容在整轮 run 收尾前不落转录——跟随态
	 * 只能靠增量读取已落库事件来近实时渲染。seq 随会话走：会话切换后旧游标
	 * 对不上新会话的序号空间，按 `sessionId` 比对后弃用。
	 */
	const aguiCursorRef = useRef<{ sessionId: string; seq: number } | null>(null);
	/** 进入跟随态时本轮 run 是否已有内容经本地 SSE 渲染过（见 enterRemoteRun）。 */
	const aguiResumeFromStreamRef = useRef(false);
	/**
	 * 本次页面「实时起点」（epoch 毫秒）：转录增量的消息 `createdAt` 早于它，
	 * 说明该消息在页面打开前就已存在（离线期间的产出、审批前的内容），必须
	 * 静态渲染；晚于它才是打开后新到达的实时增量，才走打字机。
	 *
	 * 闸门语义从「第几批」换成「内容何时产生」——批次数是实现细节：审批提交
	 * 后 run 续跑会连拉**多批**转录增量，只护住首批会把第二批起的离线内容
	 * 当实时增量重播，即用户报的「审批后刷新又渲染一遍」。时间戳判据与批次
	 * 次数无关，且天然覆盖「刷新时 run 仍在跑」的场景。
	 */
	const liveSinceRef = useRef(0);
	/**
	 * `handleAgentEvent` 的间接引用：跟随循环的 effect 声明在它之前，直接在
	 * 依赖数组里引用会命中 const 的暂时性死区，故用 ref 转发。
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const handleAgentEventRef = useRef<(event: any) => void>(() => {});
	const [form, setForm] = useState<PlatformFormBlock | null>(null);
	const [formId, setFormId] = useState<string | null>(null);
	const [formReplyId, setFormReplyId] = useState<string | null>(null);
	const [formKind, setFormKind] = useState<'stream' | 'welcome' | null>(null);
	/**
	 * 该表单所属 AG-UI interrupt 的完整 id（`{replyId}:{toolCallId}`）。
	 * - 流内实时表单：applyInterrupts 时取自 `intr.id`；
	 * - 刷新后恢复的表单：从后端 form-interrupts 登记表取回。
	 * submitForm 优先用它构造 resume；为空时才回退 aguiInterruptKey(replyId, toolCallId)。
	 */
	const [formInterruptId, setFormInterruptId] = useState<string | null>(null);
	const [submittingForm, setSubmittingForm] = useState(false);
	/** 会话历史转录恢复中：进入已有会话时从后端拉取并还原对话。 */
	const [loading, setLoading] = useState(true);

	// AG-UI 流式对话相关 refs
	const abortControllerRef = useRef<AbortController | null>(null);
	/**
	 * 当前活跃 run 的 ID：每轮新对话（send）生成一个全新 UUID，
	 * HITL resume / cancel 复用同一个 runId 直到本轮 RUN_FINISHED。
	 * 这样即使上一轮异常中断，下一轮新消息也不会与旧 run 冲突。
	 */
	const currentRunIdRef = useRef<string>(crypto.randomUUID());
	// RUN_FINISHED 到达时后端可能仍在收尾 SSE；后续闸门提交必须等待该流真正结束。
	const activeStreamDoneRef = useRef<Promise<void>>(Promise.resolve());
	/**
	 * 同一 thread 的 AG-UI run 必须严格串行。RUN_FINISHED(interrupt) 已经
	 * 到达并不代表 starter 已经释放 activeRunsByThread；多个 HITL 卡片连续
	 * 操作时，单靠 runningRef/activeStreamDoneRef 仍会出现检查与发起之间的
	 * 竞态，因此在 streamRun 层统一排队。
	 */
	const streamQueueRef = useRef<Promise<void>>(Promise.resolve());
	/**
	 * 会话代际：新建 / 切换会话时递增。
	 *
	 * 旧 run 的 SSE 流在被 abort 前仍可能投递已到达缓冲区的事件，而这些事件的
	 * 处理器持有的是 `msgsRef.current`（切换会话时已被置空）—— 结果是上一会话
	 * 的工具行 / 文本块被追加进**新**会话，RUN_FINISHED 还会把新会话的 phase
	 * 误置为 idle（同类问题见 assistant-ui#6946 / #6855）。
	 * streamRun 启动时刻记录代际，事件回调里比对，不匹配即丢弃。
	 */
	const epochRef = useRef(0);

	// 对话模型选择注入口（见 PlatformChatOptions）：ref 承接，避免每次渲染重建回调
	const getModelSelectionRef = useRef<PlatformChatOptions['getModelSelection']>(undefined);
	// 联网搜索开关注入口（见 PlatformChatOptions）：同款 ref 承接
	const getWebSearchEnabledRef = useRef<PlatformChatOptions['getWebSearchEnabled']>(undefined);
	const getDebugModeRef = useRef<PlatformChatOptions['getDebugMode']>(undefined);
	useEffect(() => {
		getModelSelectionRef.current = options?.getModelSelection;
		getWebSearchEnabledRef.current = options?.getWebSearchEnabled;
		getDebugModeRef.current = options?.getDebugMode;
	}, [options]);

	// 状态 refs
	const currentReplyRef = useRef<Msg | null>(null);
	const msgsRef = useRef<Msg[]>([]);
	const toolArgDeltasRef = useRef<Record<string, string>>({});
	/**
	 * 思考流归组表：事件 messageId（或 replyId:blockId）→ 本地思考块 uid。
	 * REASONING_MESSAGE_* 三类事件按它路由到同一块；会话切换时清空。
	 */
	const reasoningBlocksRef = useRef<Map<string, string>>(new Map());
	const runningRef = useRef(false);
	/** 转录同步进行中标记：防止轮询与手动同步并发叠加。 */
	const syncInFlightRef = useRef(false);
	/** 历史恢复进行中的 Promise：send 前等待它落地，保证新消息排在恢复出的历史之后。 */
	const restoreInFlightRef = useRef<Promise<void> | null>(null);
	/** 转录同步连续失败次数（用于轮询退避，端点缺失/异常时不空转）。 */
	const syncFailStreakRef = useRef(0);
	/** 转录轮询下一次允许发起的时间戳（epoch ms），失败后按指数退避。 */
	const nextSyncAtRef = useRef(0);
	/**
	 * 通知流健康时兜底轮询的下一次允许发起时间戳（epoch ms）。
	 * 连接健康 → 兜底降频到 NOTIFY_HEALTHY_SYNC_INTERVAL_MS；断开时此 ref 不生效，
	 * 回到 30s 常规兜底周期。
	 */
	const nextHealthySyncAtRef = useRef(0);
	/**
	 * 本轮 run 是否出现过 RUN_ERROR（无 outcome.interrupts 的真正错误）。
	 * 用于防止后续 RUN_FINISHED 误清 pendingInterruptsRef。
	 * 场景：后端先发 RUN_FINISHED(interrupt) → RUN_ERROR → RUN_FINISHED(success)，
	 *       此时 RUN_FINISHED(success) 不应清中断，因为用户尚未操作。
	 */
	const runErrorRef = useRef(false);
	/**
	 * 本轮 run 收到的 RUN_ERROR 原始文案（空串 = 本轮没有 RUN_ERROR）。
	 *
	 * <p>存在的理由：AG-UI 契约被拒时框架只发 `RUN_ERROR` 而<b>不发</b>
	 * `RUN_FINISHED`（`emitRunFinishedAfterError` 默认 false），于是
	 * `streamRun` 走「流结束却无结束事件」分支抛通用文案。若该分支直接
	 * `setError(通用文案)`，就会把 RUN_ERROR 里的真实原因（契约错误原文）覆盖掉：
	 * 用户只看到「可能后端异常或重启」，且 `submitForm` 里针对
	 * `does not match any open interrupt` / `unresolved interrupts` 的降级
	 * 正则永远匹配不上 → 为「后端重启后 resume 失效」设计的 user-message
	 * 兜底路径成为死代码，闸门彻底卡死。此处留存原文供 streamRun 拼接，
	 * 使原因可读且降级可触发。</p>
	 */
	const runErrorMessageRef = useRef('');
	/**
	 * 待回复的中断列表：来自 `RUN_FINISHED.outcome.interrupts[]`，
	 * 用 `interruptId`（= `${replyId}:${toolCallId}`）做 key。
	 * 用户逐个答复（批准 / 拒绝 / 取消），全部清理后由下一次
	 * `RUN_FINISHED(outcome:success)` 收尾。
	 */
	const pendingInterruptsRef = useRef<Map<string, AguiInterrupt>>(new Map());
	/**
	 * 每条本地挂起中断的登记时刻（Date.now()，与 pendingInterruptsRef 同 key）。
	 * 供 syncPendingInterruptsFromBackend 修剪「后端已不持有、本地超 30s」的
	 * 陈旧条目——闸门被代批/他端处理后，残留条目会让 send 走 cancel-resume
	 * 撞「does not match any open interrupt」，排队消息被静默吞掉（2026-10-01）。
	 */
	const interruptRegisteredAtRef = useRef<Map<string, number>>(new Map());
	/**
	 * send 占用标记：守卫判定后同步置位（早于任何 await），保证排队释放 /
	 * 「立即发送」/ 手动发送并发调用时恰好一个被受理，其余拿到 false 回传
	 * 调用方（塞回队列），而不是全部通过守卫后重复发起 run（2026-10-01）。
	 */
	const sendInFlightRef = useRef(false);

	// 已提交表单的 toolCallId 登记（会话级）：提交成功发起后、其 tool_result 尚未
	// 落进转录的窗口期内，拦截转录同步 / 旧流收尾事件把同一张表单重新弹出
	// （2026-09-19 实测：提交后弹窗关闭又复活，用户以为要重复提交）。
	// 切会话 / 清空会话 / 恢复会话时随 pendingInterruptsRef 一并清空。
	const submittedFormToolCallIdsRef = useRef<Set<string>>(new Set());

	// 本会话**曾经出现过**的表单 toolCallId（会话级）：无论已提交与否都记。
	//
	// 作用：让「后端登记表否决」能区分**新闸门**与**已决闸门**。后端登记表是
	// 权威否决源，但 applyInterrupts 收到 interrupt 的那一刻，该闸门**还没被上报**
	// （上报是本函数末尾的 fire-and-forget），此时查后端必然「查无此项」。
	// 若直接拿「查不到」当已决，真闸门会被自己的修复挡掉（用户无法放行＝流程
	// 永久停滞，比原 bug 更严重）。故：
	//   - 不在本集合里 ⇒ 首次出现 ⇒ 后端查不到是正常的 ⇒ 必须弹（fail-open）；
	//   - 在本集合里 ⇒ 见过 ⇒ 后端查不到 ⇒ 权威判已决 ⇒ 不弹。
	// 生命周期同样对齐会话（切/新建/恢复时清），不对齐单轮 run。
	const seenFormToolCallIdsRef = useRef<Set<string>>(new Set());

	const formRef = useRef<{
		block: PlatformFormBlock | null;
		id: string | null;
		replyId: string | null;
		interruptId: string | null;
		kind: 'stream' | 'welcome' | null;
	} | null>(null);

	useEffect(() => {
		formRef.current = {
			block: form,
			id: formId,
			replyId: formReplyId,
			interruptId: formInterruptId,
			kind: formKind,
		};
	}, [form, formId, formReplyId, formInterruptId, formKind]);

	const refreshSessions = useCallback(async () => {
		if (!agentId) return;
		// 重载不回拨 sessionsLoaded：存在性（sessionExists）以「已加载过的最近
		// 一次列表」为准。回拨会让 sessionExists 在 true→null→true 间震荡，
		// 而它是 ArtifactLinkProvider.load 与 hitlStuck 轮询的依赖——每次刷新
		// 会话列表都会让下游 effect 整体重跑（产物树被反复重拉）。
		try {
			setSessions(await platformApi.sessions(agentId));
		} catch {
			// 会话列表失败不阻塞聊天；保留旧列表的判定结果
		} finally {
			setSessionsLoaded(true);
		}
	}, [agentId]);

	const clearFormState = useCallback(() => {
		setForm(null);
		setFormId(null);
		setFormReplyId(null);
		setFormInterruptId(null);
		setFormKind(null);
		formRef.current = null;
		setSubmittingForm(false);
	}, []);

	// ---------- 后台跟随态（remoteRunning）进入 / 退出 ----------
	/**
	 * 进入后台跟随：本地 SSE 断开但服务端 run 仍在跑。phase 置回 'streaming'
	 * 让 spinner / 禁用输入 / 停止按钮全部恢复「运行中」语义；runningRef 保持
	 * false（本地确无流），转录同步与通知信号不被误拦。
	 *
	 * @param resumeFromStream true = 本轮 run 的前半段已由本地 SSE 渲染过（断流
	 *   转入跟随），事件水位线必须取「当前最大序号」，否则重放已渲染的段落。
	 *   缺省 false = 首次发现这个服务端 run（页面刷新 / 后台补醒），水位线取
	 *   「本轮 RUN_STARTED」把 run 开头补齐——页面对这类 run 的发现延迟最长
	 *   可达转录轮询周期（30s/120s），只按当前序号起跟会漏掉整段。
	 *
	 * 已在跟随时不重置水位线：重置会让下一 tick 从 run 开头重放，把已渲染的
	 * 文本再追加一遍。
	 */
	const enterRemoteRun = useCallback((resumeFromStream = false) => {
		if (remoteRunningRef.current) return;
		aguiResumeFromStreamRef.current = resumeFromStream;
		remoteRunningRef.current = true;
		setRemoteRunning(true);
		setPhase('streaming');
	}, []);

	/** 退出后台跟随（run 结束 / 用户中断 / 切换会话）。 */
	const exitRemoteRun = useCallback(() => {
		if (!remoteRunningRef.current) return;
		remoteRunningRef.current = false;
		setRemoteRunning(false);
	}, []);

	/**
	 * streamRun 结束后的 phase 收敛（send / resume / cancel / 表单提交共用）：
	 * 流被掐断但服务端 run 仍在跑（streamRun 已探测并进入后台跟随态）时保持
	 * 'streaming'，否则 HITL 挂起保留 'interrupting'、其余回 'idle'。直接
	 * setPhase('idle') 会把刚进入的后台跟随态悄悄覆盖掉——spinner 消失、输入
	 * 框恢复可用，重演「后台在跑、前端装死」。
	 */
	const settlePhaseAfterStream = useCallback(() => {
		setPhase((p) =>
			p === 'interrupting' || remoteRunningRef.current ? p : 'idle',
		);
	}, []);

	const showWelcomeForm = useCallback((block: PlatformFormBlock) => {
		const id = block.id || crypto.randomUUID();
		setForm({ ...block, id });
		setFormId(id);
		setFormReplyId(null);
		setFormKind('welcome');
	}, []);

	useEffect(() => {
		void refreshSessions();
	}, [refreshSessions]);

	const setMsgsAndRef = useCallback((newMsgs: Msg[]) => {
		msgsRef.current = newMsgs;
		setMsgs(newMsgs);
	}, []);

	/**
	 * 拉取导航条锚点（整个会话的用户轮次索引）。
	 *
	 * 纯展示用途，失败静默——锚点缺失只影响左侧导航条，不该冒泡成会话错误。
	 * 会话代际校验与转录恢复同一契约：请求途中切走则丢弃，避免旧会话锚点落进
	 * 新会话（点击会跳到不存在的消息）。
	 */
	const loadNavAnchors = useCallback(async () => {
		if (!agentId || !sessionId) {
			setNavAnchors([]);
			return;
		}
		const requestEpoch = epochRef.current;
		try {
			const res = await platformApi.sessionTurns(agentId, sessionId);
			if (requestEpoch !== epochRef.current) return;
			setNavAnchors(res?.turns ?? []);
		} catch {
			// 导航条是可选增强：拉不到就保持上一次的锚点（切会话时已重置）。
		}
	}, [agentId, sessionId]);

	/**
	 * 最后一条用户消息的 id：新增用户轮次时锚点要跟着刷新（平台注入的 user
	 * 消息不算轮次，本地的注入消息本就不落地）。轮次稀少，锚点不做轮询。
	 */
	const lastUserMsgId = useMemo(() => {
		for (let i = msgs.length - 1; i >= 0; i--) {
			if (msgs[i].role === 'user') return msgs[i].id;
		}
		return null;
	}, [msgs]);

	// 会话切换（loadNavAnchors 随 agentId/sessionId 换身份）与新增用户轮次两处触发。
	useEffect(() => {
		void loadNavAnchors();
	}, [lastUserMsgId, loadNavAnchors]);

	/**
	 * 后端确认的会话存在性（会话是懒创建的：前端新建的 main-* 会话在首个 run
	 * 前没有归属记录，不在会话列表里）。
	 *
	 * - `true`：会话列表里有它 → 后端已确认存在，会话级接口再 404 就是真异常；
	 * - `false`：列表已加载但没它 → 懒创建会话（或已被删除），会话级接口的
	 *   404 属正常空态，调用方按空数据处理、不报错；
	 * - `null`：列表还没加载完 → 存在性未知，调用方先按未知会话处理（静默），
	 *   列表加载完成后本值会更新。
	 */
	const sessionExists: boolean | null = sessionsLoaded
		? sessions.some((s) => s.sessionId === sessionId)
		: null;

	// ---------- 未提交表单激活（初始恢复 / 增量同步共用） ----------
	/**
	 * 转录（恢复或轮询同步）中出现「末尾 assistant Msg 含未配对 ui_form_advanced」
	 * 时重建 FormCard，并尝试从后端 form-interrupts 登记表解析完整 interruptId
	 * 供 resume（有则走标准 resume；无登记则只重建卡片，提交降级为 user-message
	 * 新 run——见 {@link submitForm}）。
	 *
	 * 场景两类：
	 * - 初始恢复（M11）：刷新页面后原 runId 失效的未提交表单不会自己重新浮现；
	 * - 增量同步（wakeup 闸门）：后台续跑在 idle 期间推进到 HITL 闸门并调了
	 *   ui_form_advanced，转录轮询把该段合并进来后，需要把 FormCard 弹出
	 *   （否则用户只看到文字/工具行，无法放行）。
	 *
	 * 幂等保护：已有表单打开（formRef 非空）时跳过，避免与实时 interrupt 弹窗或
	 * 用户正在填写的表单互相覆盖。
	 *
	 * **后端登记表是权威否决源**（2026-10-06 修「提交闸门后立刻刷新又弹一次」）：
	 * 本方法此前只把登记表当「增强」用——查到条目就补全 interruptId，查不到照样
	 * `setForm` 弹卡片。而「提交后立刻刷新」恰好落在三道本地判据全失效的窗口里：
	 * ① `submittedFormToolCallIdsRef` 是**内存 Set，刷新即清**；
	 * ② tool_result 要等 run 收尾才落转录，提交后数秒内不存在 ⇒ `hasResult` 落空；
	 * ③ 提交 user 消息同理未落库（实测该会话转录里 `subUserIdx=-1`）。
	 * 三判据全空 ⇒ 已提交的闸门被当成未决重新弹出（用户截图复现）。
	 *
	 * <p>后端 `form-interrupts` 接口是唯一跨刷新的权威判据：它按框架
	 * {@code pendingInterruptsByThread} 对账后**只返回仍待答的中断**（resume 成功
	 * 即从该集合移除）——语义正是「这个闸门还等着你答吗」，且不依赖转录落库时机。
	 * 故本方法把它从「增强」升为「否决源」：<b>查得到 ⇒ 弹</b>，
	 * <b>查得到但没有这一项 ⇒ 已决，不弹</b>。</p>
	 *
	 * <p>⚠️ 与后端修复配套：接口此前不返回陈旧条目的对账结果（已消费条目要等 60s
	 * 巡检才清），前端拿到的是含已决闸门的陈旧列表，否决判据会失效。后端已改为
	 * 「先回灌框架映射、再 filterLive 只返存活」——顺序也不能颠倒，否则本次
	 * wakeup 刚登记的闸门会被当成已消费而丢弃。</p>
	 *
	 * <p>只有<b>查询本身失败</b>（网络/旧后端）才放行：宁可多弹一次，也不能
	 * 拦掉真闸门（用户无法放行 ⇒ 流程停滞，代价远大于多弹一次）。</p>
	 */
	const activatePendingTranscriptForm = useCallback(
		async (nextMsgs: Msg[]) => {
			if (formRef.current?.block) return;
			const pendingForm = restorePendingForm(nextMsgs);
			if (!pendingForm) return;
			// 本会话已提交过的表单不复活：tool_result 未落转录的窗口期内，
			// 转录同步仍会看到「未配对」的闸门（见 submittedFormToolCallIdsRef）。
			if (submittedFormToolCallIdsRef.current.has(pendingForm.id)) return;
			let resolvedInterruptId: string | null = null;
			let formBlock = pendingForm;

			// 先查后端待答中断表：**查得到 ⇒ 弹；查到但无此项 ⇒ 已决，不弹**。
			// 放在 setForm 之前是因为「弹了再撤」会闪一下并让用户以为还要再答。
			try {
				const [recorded, live] = await Promise.all([
					platformApi.listFormInterrupts(agentId!, sessionId),
					platformApi.listLiveInterrupts(agentId!, sessionId).catch(() => []),
				]);
				const rec = recorded.find((r) => r.toolCallId === pendingForm.id);
				const frameworkInterrupt = live.find((r) => r.toolCallId === pendingForm.id);
				if (!rec && !frameworkInterrupt) {
					// Only an interrupt absent from both stores is resolved.
					return;
				}
				resolvedInterruptId = frameworkInterrupt?.interruptId ?? rec?.interruptId ?? null;
				if (rec?.toolInput) {
					try {
						const input = JSON.parse(rec.toolInput) as Record<string, unknown>;
						if (Array.isArray(input['pages'])) {
							formBlock = {
								id: pendingForm.id,
								title: typeof input['title'] === 'string'
									? String(input['title']) : pendingForm.title,
								description: typeof input['description'] === 'string'
									? String(input['description']) : pendingForm.description,
								pages: input['pages'] as PlatformFormBlock['pages'],
								submitLabel: typeof input['submitLabel'] === 'string'
									? String(input['submitLabel']) : pendingForm.submitLabel,
								closeable: true,
							};
						}
					} catch {
						// toolInput 解析失败则沿用 transcript 重建结果
					}
				}
				// 把中断放回 pendingInterruptsRef：submitForm 先查这里，
				// 命中则走标准 resume（key 即完整 interruptId）。
				if (resolvedInterruptId) {
					pendingInterruptsRef.current.set(resolvedInterruptId, {
						id: resolvedInterruptId,
						reason: 'tool_call',
						toolCallId: pendingForm.id,
						metadata: rec?.replyId ? { replyId: rec.replyId } : undefined,
					});
				}
} catch {
				// 登记表不可达（旧后端 / 网络失败）：保持乐观展示，让用户能作答。
				// 代价是已提交的闸门可能在网络抖动时多弹一次，但「拦掉真闸门」的
				// 后果（用户无法放行、流程停滞）比多弹一次严重得多。
			}
			setForm(formBlock);
			setFormId(formBlock.id);
			// replyId 在转录/登记表都拿不到与当前 run 匹配的存活值，resume 走
			// interruptId 而非拼串（实时场景的 replyId 由 applyInterrupts 维护）。
			setFormReplyId(null);
			setFormInterruptId(resolvedInterruptId);
			setFormKind('stream');
		},
		[agentId, sessionId],
	);

	// ---------- 表单已被消费时自动关闭（HITL 超时取消等） ----------
	/**
	 * 转录同步合并后，若当前打开的流内表单对应 tool_call 已有 tool_result（用户在
	 * 别处提交 / 后端审批超时自动取消——工具结果文本带 [HITL_TIMEOUT] 标记），自动
	 * 关闭表单卡片。否则后端已取消的表单会一直挂在 UI 上，用户提交必然失败
	 * （"does not match any open interrupt"）。restorePendingForm 的已消费判定
	 * 只防「重新弹出」，防不了「已打开的不关闭」，本方法补齐另一半。
	 */
	const closeFormIfConsumed = useCallback(
		(nextMsgs: Msg[]) => {
			const cur = formRef.current;
			if (!cur?.block || cur.kind !== 'stream' || !cur.id) return;
			const consumed = nextMsgs.some((m) =>
				m.content.some((b) => b.type === 'tool_result' && b.id === cur.id),
			);
			if (consumed) {
				// 同步剔除该表单的本地 pending 中断：超时取消场景 Reaper 已在后端
				// 注销中断，本地残留条目会一直满足「有未决中断」的同步守卫，把
				// 后续转录同步全部拦掉（卡片关闭与守卫解除必须同拍，2026-09-29）。
				for (const [id, intr] of [...pendingInterruptsRef.current.entries()]) {
					if (intr.toolCallId && intr.toolCallId === cur.id) {
						pendingInterruptsRef.current.delete(id);
					}
				}
				clearFormState();
			}
		},
		[clearFormState],
	);

	/**
	 * pending 中断对账：后端已消费的「表单类」条目从本地 pendingInterruptsRef
	 * 剔除，返回是否发生了剔除。
	 *
	 * 背景（2026-09-29 实测）：表单/闸门挂起时本地 pending 非空，转录同步被
	 * 守卫跳过；而 HitlTimeoutReaper 的超时取消恰恰要靠转录同步
	 * （closeFormIfConsumed）关卡片——守卫与关闭机制互锁，卡片永远关不掉。
	 * 对账只动「表单类」条目（本地 pending 的 toolCallId 能在转录中找到
	 * isStructuredFormTool 命中的 tool_call）：这类中断在后端有登记表且
	 * listFormInterrupts 返回前已与框架 pending 集合对账（filterLive）；
	 * 权限确认等其他类型不在登记表范围，一律不碰。
	 */
	const pruneConsumedFormInterrupts = useCallback(async (): Promise<boolean> => {
		if (pendingInterruptsRef.current.size === 0) return false;
		const formToolCallIds = new Set<string>();
		for (const intr of pendingInterruptsRef.current.values()) {
			const tcId = intr.toolCallId;
			if (!tcId) continue;
			const isForm = msgsRef.current.some((m) =>
				m.content.some(
					(b) =>
						b.type === 'tool_call' && b.id === tcId && isStructuredFormTool(b.name),
				),
			);
			if (isForm) formToolCallIds.add(tcId);
		}
		if (formToolCallIds.size === 0) return false;
		try {
			const live = await platformApi.listFormInterrupts(agentId!, sessionId);
			const liveToolCallIds = new Set(live.map((r) => r.toolCallId));
			let removed = false;
			for (const [id, intr] of [...pendingInterruptsRef.current.entries()]) {
				if (
					intr.toolCallId &&
					formToolCallIds.has(intr.toolCallId) &&
					!liveToolCallIds.has(intr.toolCallId)
				) {
					pendingInterruptsRef.current.delete(id);
					removed = true;
				}
			}
			return removed;
		} catch {
			// 登记表不可用（旧后端 / 网络失败）：保持现状，下轮再对账
			return false;
		}
	}, [agentId, sessionId]);

	// ---------- 历史转录恢复（进入已有会话时还原对话） ----------
	/**
	 * 打开已有会话（刷新页面 / 分享链接 / 任务结果页）时，从后端拉取持久化
	 * 上下文并一次性还原为本地 Msg[]，避免「会话有历史、面板却是空的」。
	 *
	 * 与 {@link syncTranscript} 的分工：
	 * - 本方法只做「初始恢复」：从空开始铺设历史；
	 * - syncTranscript 只在本地已有消息时增量补齐后台唤醒续跑段落。
	 *
	 * 会话不存在（前端新建的 main-* 会话）时后端返回空列表，按空会话处理；
	 * 网络失败则暴露错误，避免把鉴权、服务异常误呈现为“没有历史”。
	 */
	const restoreTranscript = useCallback(() => {
		if (!agentId) {
			setLoading(false);
			return Promise.resolve();
		}
	setLoading(true);
	const requestEpoch = epochRef.current;
	// 恢复开始先重置游标：失败/切走后旧游标不能漏到新会话的增量轮询里。
	resetTranscriptCursors();
	// 实时起点 = 页面打开时刻。转录增量按消息 createdAt 与它比较：早于它的
	// 都是页面打开前就存在的离线内容（含审批提交前那段），思考块不进直播态。
	liveSinceRef.current = Date.now();
	// 思考流归组表同 reset：旧会话的 messageId→块 uid 映射对新会话全是悬空引用。
	reasoningBlocksRef.current.clear();
	// 转录节流队列同理：排队中的旧会话消息会被合并进新会话（内容错乱），
	// 其出队定时器也不会随卸载而停。
	transcriptQueueRef.current.reset();
		const task = (async () => {
			try {
				// 分批加载：只拉尾部窗口（其余靠向上翻页按页 prepend）。
				const t = await platformApi.transcript(agentId, sessionId, {
					limit: TRANSCRIPT_RESTORE_LIMIT,
				});
				// 会话代际已推进（切走 / 新建 / 恢复）→ 本次恢复整体作废，避免
				// 旧会话的转录在恢复完成前发生切换时写进新会话（与 streamRun
				// 的事件丢弃同一契约）。仅本地为空时落地还不够：switchSession
				// 恰好清空了 msgsRef，旧快照会乘虚而入。
				if (requestEpoch !== epochRef.current) return;
				const page = t?.messages ?? [];
				// 游标登记（服务端消息 id，与本地 Msg 数量解耦——一条服务端
				// assistant 消息可能拆成多条本地 Msg）。
				serverTotalRef.current = t?.total ?? page.length;
				lastServerIdRef.current = page.length > 0 ? page[page.length - 1].id ?? null : null;
				oldestServerIdRef.current = page.length > 0 ? page[0].id ?? null : null;
			applyHasOlder(page.length > 0 && page.length < serverTotalRef.current);
			// restore 只拉尾部窗口，游标之后可能还压着离线期间（或 run 进行中
			// 未落库）的内容：这些由后续增量同步按**消息 createdAt 与实时起点**
			// 的先后自动判定为离线回填并静态渲染，无需在此置标志。
			const next = page.length
				? mergeTranscript([], page, { restore: true }).msgs
				: [];
				// 仅在本地仍为空时落地：若用户在恢复完成前已发送新消息，
				// 不能拿旧快照覆盖本地转录。
				if (next.length > 0 && msgsRef.current.length === 0) {
					setMsgsAndRef(next);
					void refreshSessions();
					// M11: 在意向收集等阶段，刷新后原 runId 已失效的未提交表单不会
					// 自己重新浮现。重建逻辑已抽到 activatePendingTranscriptForm
					//（与增量同步共用以覆盖 wakeup 闸门场景），见其定义。
					void activatePendingTranscriptForm(next);
				}
			} catch (err) {
				// 代际已推进的失败同样丢弃，错误不能标到切换后的会话上。
				if (requestEpoch !== epochRef.current) return;
				// 不要把恢复失败伪装成空会话。否则 401/500/超时都会表现为
				// “历史轮次没有渲染”，用户也无法区分真正的新会话。
				setError(err instanceof Error ? err : new Error('历史消息加载失败'));
			}
			// 后台 run 探测：进入会话时服务端可能仍有 run 在跑——SSE 断开转后台、
			// 其他标签页/设备发起的 run。不探测的话刷新/回访会误判 idle（会话树
			// 无 spinner、输入框可用，但服务端在推进）。懒创建会话 404 按无后台
			// run 处理；本地已有流（runningRef）时以本地为准不重复探测。
			if (requestEpoch === epochRef.current && !runningRef.current) {
				try {
					const st = await platformApi.sessionRunStatus(agentId, sessionId);
					if (
						requestEpoch === epochRef.current &&
						!runningRef.current &&
						st?.running
					) {
						enterRemoteRun();
					}
				} catch {
					// 会话未落库 / 探测失败：按无后台 run 处理
				}
			}
		})();
		restoreInFlightRef.current = task;
		void task.finally(() => {
			// 只有自己的任务仍是当前恢复时才收尾（loading + in-flight 标记）：
			// 被更新的恢复取代后交给后者收尾，否则旧任务迟到会把新恢复的
			// loading 提前关掉。
			if (restoreInFlightRef.current === task) {
				setLoading(false);
				restoreInFlightRef.current = null;
			}
		});
		return task;
	}, [agentId, sessionId, setMsgsAndRef, refreshSessions, activatePendingTranscriptForm, enterRemoteRun, resetTranscriptCursors, applyHasOlder]);

	// 进入会话时恢复历史；sessionId 变化（switchSession / 路由参数）时重新恢复
	useEffect(() => {
		void restoreTranscript();
	}, [restoreTranscript]);

	// ---------- 转录同步（后台唤醒续跑补齐） ----------
	/**
	 * 拉取后端持久化上下文并合并缺失段落。
	 *
	 * AG-UI SSE 只推送前端自己发起的 run；子智能体完成 → 后端唤醒父会话续跑的
	 * 时间段落在服务端（Studio 可见），依赖本方法把新段落增量合并进本地转录，
	 * 避免「前端停在等待子任务、后端已推进到下一阶段」的状态不一致。
	 */
	/**
	 * 把一批转录消息合并进本地 msgs 并落地。
	 *
	 * 队列出队与闸门插队都走这里，保证两条路径的副作用（闸门弹出、表单关闭、
	 * 会话列表刷新）完全一致——否则闸门消息若只走插队路径就会漏弹卡片。
	 */
	const mergeTranscriptBatch = useCallback(
		(batch: unknown[]) => {
			if (batch.length === 0) return;
			const requestEpoch = epochRef.current;
			const {
				msgs: next,
				changed,
			} = mergeTranscript(msgsRef.current, batch as never[]);
			if (!changed) return;
			// 会话代际校验：排队期间切走会话的旧批次不能写入新会话。
			if (requestEpoch !== epochRef.current) return;
			// 内容到达即全量渲染（对齐 WorkBuddy 客户端口径）：正文不再逐字揭示，
			// 批量合并的「一大坨」观感由 transcriptQueue 的数据层节流吸收。
			setMsgsAndRef(next);
			void refreshSessions();
			// 后端可能已把打开中的表单消费掉（超时取消/别处提交），同步关卡片
			closeFormIfConsumed(next);
			// 后台续跑可能在 idle 期间推进到 HITL 闸门（ui_form_advanced）——
			// 只追加文本/工具行还不够，要把 FormCard 弹出（或命中 form-interrupts
			// 登记表恢复可 resume 的表单），否则主编无法放行。
			void activatePendingTranscriptForm(next);
		},
		[setMsgsAndRef, refreshSessions, activatePendingTranscriptForm, closeFormIfConsumed],
	);

	/**
	 * 这批转录消息是否全部产生于「实时起点」之前（即页面打开前就已存在的离线
	 * 内容）：是则整批静态渲染、不进打字机。
	 *
	 * 判据用**内容产生时刻**而非「第几批」：审批提交后 run 续跑期间，转录轮询
	 * 会连拉多批（每批间隔数秒），只护住首批会让后续批次里的**审批前内容**被
	 * 当成实时增量重播——即用户报的「审批后刷新页面又渲染一遍」。时间戳判据与
	 * 批次数无关，且天然覆盖「刷新时 run 仍在跑」。
	 *
	 * 时间戳缺失/不可解析时**按离线处理**（静态渲染）：宁可少一次逐字动画，
	 * 也不要把整段历史重播一遍——重播是用户明确报障的观感。
	 */
	const isOfflineBackfill = useCallback((batch: unknown[]): boolean => {
		const since = liveSinceRef.current;
		if (!since) return false;
		return batch.every((raw) => {
			const m = raw as { createdAt?: unknown; created_at?: unknown };
			const ts = typeof m.createdAt === 'string' ? m.createdAt : m.created_at;
			if (typeof ts !== 'string') return false;
			const parsed = Date.parse(ts);
			if (Number.isNaN(parsed)) return false;
			return parsed < since;
		});
	}, []);

	const syncTranscript = useCallback(async () => {
		if (!agentId || syncInFlightRef.current) return;
		// 空会话（欢迎表单场景等）不拉取，避免无谓请求
		if (msgsRef.current.length === 0) return;
		syncInFlightRef.current = true;
		try {
			// 分批加载：有增量游标时只拉「游标之后」的追加段落（常态轮询响应
			// 只有几 KB），游标未建立（旧恢复失败等）才退回尾部窗口拉取。
			const after = lastServerIdRef.current;
			const t = await platformApi.transcript(
				agentId,
				sessionId,
				after ? { after } : { limit: TRANSCRIPT_RESTORE_LIMIT },
			);
			if (!t) return;
			// 搭车探活：run 启动没有任何推送信号（通知流只在 run 结束时发
			// run-finished），idle 期又没有 run-status 轮询——后台 run
			// （wakeup 续跑 / 其他标签页发起）在进入会话探测之后启动时，
			// 前端会整个 run 存续期误判 idle、无 spinner。transcript 轮询是
			// idle 期唯一常态请求，响应带 running 标志：发现 true 且本地
			// 空闲即进后台跟随态（5s run-status 轮询负责收尾回 idle）。
			if (!runningRef.current && t.running) {
				enterRemoteRun();
			}
			// 游标失效（Compaction 重写历史）或服务端列表收缩 → 本次增量作废，
			// 全量重拉合并自愈（mergeTranscript 按 id/签名去重，本地多出的
			// 段落不会重复）。
		if (t.stale || (serverTotalRef.current > 0 && t.total < serverTotalRef.current)) {
			// 自愈走全量重拉，队列里的增量已无意义（会被全量覆盖）——先冲掉，
			// 否则排队中的旧批次会在全量之后再次合并，虽有去重但白白多跑一轮。
			transcriptQueueRef.current.flush(mergeTranscriptBatch);
			const full = await platformApi.transcript(agentId, sessionId);
				const page = full?.messages ?? [];
				const { msgs: next, changed } = mergeTranscript(msgsRef.current, page);
				serverTotalRef.current = full?.total ?? page.length;
				lastServerIdRef.current = page.length > 0 ? page[page.length - 1].id ?? null : null;
				oldestServerIdRef.current = page.length > 0 ? page[0].id ?? null : null;
				applyHasOlder(false);
				if (changed) {
					setMsgsAndRef(next);
					void refreshSessions();
					void activatePendingTranscriptForm(next);
				}
				syncFailStreakRef.current = 0;
				nextSyncAtRef.current = 0;
				return;
			}
			serverTotalRef.current = t.total;
			const page = t.messages ?? [];
			if (page.length > 0) {
				lastServerIdRef.current = page[page.length - 1].id ?? lastServerIdRef.current;
			}
		if (!t.messages?.length) {
			// 无新消息：常态路径，什么都不合并
		} else if (isOfflineBackfill(t.messages)) {
			// 整批都是页面打开前就产生的内容（离线回填、审批提交前那段）：
			// 立即合并（不走慢速出队队列）且不开闸 ⇒ 一次性静态渲染，与首屏
			// 历史同一待遇。判据是**消息 createdAt 与实时起点**的先后，不是
			// 「第几批」——审批后 run 续跑会连拉多批，只护首批会让第二批起的
			// 离线内容被当成实时增量重播（用户报的「刷新后又渲染一遍」）。
			// 离线内容重播（用户报的「审批后又渲染一遍」的来源）。
			const { msgs: next, changed } = mergeTranscript(msgsRef.current, page);
			if (changed) {
				setMsgsAndRef(next);
				void refreshSessions();
				void activatePendingTranscriptForm(next);
			}
		} else {
				// 实时增量：整批先入队、按固定节奏出队——一轮轮询可能带回几十条
				// 消息（实测单会话 131 条 / 12.2 万字符思考），直接合并会让整批
				// 同时进 DOM，观感是「一大坨」。游标已在上方推进，队列期间不会被
				// 重复拉取。
				transcriptQueueRef.current.enqueue(t.messages, mergeTranscriptBatch);
				transcriptQueueRef.current.start(mergeTranscriptBatch);
			}
			// 成功：清空失败计数，恢复常规兜底周期（30s；通知流健康时更久，见轮询处降频逻辑）
			syncFailStreakRef.current = 0;
			nextSyncAtRef.current = 0;
		} catch (err) {
			// 转录同步失败不打断聊天主流程；按失败情况退避轮询，
			// 避免端点未部署/异常时每 5s 发起无效请求：
			// - 404：后端未重启、端点不存在 → 5 分钟后再探一次（重启后自动恢复）
			// - 其它错误：指数退避，最坏 30s 一次
			syncFailStreakRef.current += 1;
			// 退避前先把异常打出来：catch 会吞掉一切（含 mergeTranscript 等
			// 本地代码的 TypeError），全静默会让渲染类 bug 只表现为
			// 「后台段落迟迟不出现」，无从诊断（2026-09-13 教训）。
			console.error('[usePlatformMessages] transcript 同步失败', err);
			const status = (err as { status?: number } | null)?.status;
			const backoffMs = status === 404
				? 300_000
				: Math.min(30_000, TRANSCRIPT_SYNC_INTERVAL_MS * syncFailStreakRef.current);
			nextSyncAtRef.current = Date.now() + backoffMs;
		} finally {
			syncInFlightRef.current = false;
		}
	}, [agentId, sessionId, setMsgsAndRef, refreshSessions, activatePendingTranscriptForm, closeFormIfConsumed, applyHasOlder, enterRemoteRun, mergeTranscriptBatch, isOfflineBackfill]);

	// ---------- 向上翻页（服务端分页 prepend） ----------
	/**
	 * 加载更早的历史：窗口化只解决「渲染量」，内存里也只持有尾部窗口拉回的
	 * 数据——用户滚到已加载区顶部且服务端还有更早消息时，按页拉取并 prepend。
	 *
	 * 页面转换用 {@link mergeTranscript} 空列表起步（每块都有 id/签名去重，
	 * 页与已加载区按 before 游标严格切齐、零重叠），结果整体前插；不经过
	 * mergeTranscript(local, page) 是因为后者只会尾部追加，无法把更早消息
	 * 垫到前面。
	 */
	const loadOlder = useCallback(async () => {
		if (!agentId || loadingOlderRef.current || !hasOlderRef.current) return;
		const before = oldestServerIdRef.current;
		if (!before) {
			applyHasOlder(false);
			return;
		}
		loadingOlderRef.current = true;
		setLoadingOlder(true);
		const requestEpoch = epochRef.current;
		try {
			const t = await platformApi.transcript(agentId, sessionId, {
				before,
				limit: TRANSCRIPT_PAGE_LIMIT,
			});
			if (requestEpoch !== epochRef.current) return;
			if (t.stale) {
				// 翻页游标失效（历史被压缩重写）：放弃翻页；下一次增量轮询
				// 检测到收缩后会全量重恢复自愈。
				applyHasOlder(false);
				return;
			}
			const page = t.messages ?? [];
			if (page.length === 0 || page[page.length - 1].id === before) {
				applyHasOlder(false);
				return;
			}
			const { msgs: pageMsgs } = mergeTranscript([], page, { restore: true });
			// 会话代际校验后再落地：prepend 期间切走会话的旧页数据不能写入新会话。
			if (requestEpoch !== epochRef.current) return;
			if (pageMsgs.length > 0) {
				setMsgsAndRef([...pageMsgs, ...msgsRef.current]);
			}
			oldestServerIdRef.current = page[0].id ?? oldestServerIdRef.current;
			applyHasOlder(page.length >= TRANSCRIPT_PAGE_LIMIT);
		} catch (err) {
			// 翻页失败不打断主流程：保留游标，用户再次滚动/点击可重试。
			console.error('[usePlatformMessages] 加载更早消息失败', err);
		} finally {
			loadingOlderRef.current = false;
			setLoadingOlder(false);
		}
	}, [agentId, sessionId, setMsgsAndRef, applyHasOlder]);

	// 空闲时低频轮询兜底：捕捉后台唤醒续跑产生的新段落。
	// 主感知路径是实时通知流（下方 subscribeSessionActivity）——通知只在
	// 本会话有游标信号时触发同步；本定时器在通知流断开/漏发时兜底。
	// 降频策略（2026-09-14）：通知流健康连接时兜底周期拉长到
	// NOTIFY_HEALTHY_SYNC_INTERVAL_MS（信号驱动为主，定时器只是保险）；
	// 断开/重连中恢复 30s 高频，覆盖信号缺失窗口。run 活跃、有未决中断、
	// 会话代际已推进时一律跳过。
	useEffect(() => {
		if (!agentId) return;
		const timer = window.setInterval(() => {
			if (document.visibilityState !== 'visible') return;
			if (runningRef.current) return;
			if (Date.now() < nextSyncAtRef.current) return;
			if (
				isNotifyStreamConnected() &&
				Date.now() < nextHealthySyncAtRef.current
			) {
				return;
			}
			if (isNotifyStreamConnected()) {
				nextHealthySyncAtRef.current =
					Date.now() + NOTIFY_HEALTHY_SYNC_INTERVAL_MS;
			}
			// pendingInterrupts 挂着时转录同步原本被一刀切跳过；但后端可能已把
			// 中断消费掉（Reaper 超时取消 / 别处提交）——本地永远等不到解除，
			// 卡片关不掉、守卫也解不开（2026-09-29 实测互锁）。先对账剔除
			// 「表单类」陈旧条目（权限确认类不在登记表范围、不受影响），确实
			// 剔除了才继续走同步（closeFormIfConsumed 据此关卡片）。
			if (pendingInterruptsRef.current.size > 0) {
				void pruneConsumedFormInterrupts().then((pruned) => {
					if (pruned) void syncTranscript();
				});
				return;
			}
			void syncTranscript();
		}, TRANSCRIPT_SYNC_INTERVAL_MS);
		return () => window.clearInterval(timer);
	}, [agentId, syncTranscript, pruneConsumedFormInterrupts]);

	// 实时通知（主路径）：服务端自发 run（wakeup 续跑 / 定时汇报 / 后台闸门挂起）
	// 结束时，后端经 user 级通知流推送游标信号——立即同步一次，替代「等下一个
	// 轮询窗口」。信号不带内容，数据仍由 transcript 拉取 + mergeTranscript 去重。
	// 守卫与轮询完全一致：run 活跃（自己的 SSE 在直播）、有未决中断、会话代际
	// 已推进时不同步。
	const syncOnNotifyRef = useRef<(reason?: string) => void>(() => {});
	useEffect(() => {
		syncOnNotifyRef.current = (reason?: string) => {
			if (runningRef.current) return;
			// interrupt 类信号（Reaper 超时取消 / 中断注销 / wakeup 闸门挂起）
			// 本身就是「pending 状态可能变了」的明确宣告：不再被本地 pending
			// 守卫拦下——那正是「超时取消后表单卡片永不关闭」的互锁点
			// （2026-09-29 实测）。同步后 closeFormIfConsumed 关卡片。
			if (reason !== 'interrupt') {
				if (pendingInterruptsRef.current.size > 0) return;
				if (Date.now() < nextSyncAtRef.current) return;
			}
			void syncTranscript();
		};
	}, [syncTranscript]);
	useEffect(() => {
		if (!agentId) return;
		return subscribeSessionActivity((activity) => {
			if (document.visibilityState !== 'visible') return;
			syncOnNotifyRef.current(activity.reason);
		});
	}, [agentId]);

	// ---------- 后台跟随轮询（remoteRunning）：结束探测 + 内容近实时推进 ----------
	// 本地 SSE 断开而服务端 run 仍在跑时，跟随期有两条内容来源：
	//   1) 已落库的 AG-UI 事件（agui_events）——写入侧逐条实时，本循环按水位线
	//      增量拉取并喂给与 SSE 同一个 handleAgentEvent，run 存续期即可见推进；
	//   2) 转录——整轮 run 收尾才写一次，作为最终对账（按文本/工具 id 去重，
	//      与事件重放渲染出的段落合并而不重复）。
	// 通知流的 run-finished 信号只保证「结束时有一次同步」；run-status 转 false
	// （正常结束 / 被 interrupt / 被静默探测器判死 forceEnd）即收尾：补拉最后
	// 一段事件 → 最终转录同步 → 回 idle。后端重启场景由租约对账删 lease →
	// running=false 收敛。
	useEffect(() => {
		if (!remoteRunning || !agentId) return;
		let cancelled = false;
		let failStreak = 0;
		/** 本 effect 已进入本轮 run 的收尾流程（见 tick 的 !running 分支）。 */
		let finishing = false;
		/**
		 * 是否应放弃本轮工作。收尾流程自带 `exitRemoteRun()`，它会立刻触发本
		 * effect 的 teardown、把 cancelled 置位；但收尾本身要跑的网络动作正是在
		 * teardown 之后才开始的，不能连它一起掐掉——故 finishing 期间不算取消。
		 */
		const aborted = () => cancelled && !finishing;
		/** 事件通道不可用（后端无水位线能力 / 端点 404）时放弃，退回仅转录同步。 */
		let eventsDisabled = false;

		/**
		 * 增量拉取已落库事件并重放。
		 *
		 * 基线取法见 enterRemoteRun：断流转入取「当前水位」（前半段已渲染），
		 * 首次发现取「本轮 RUN_STARTED」（补齐发现延迟内已产生的内容）。
		 * 单次上限 {@link AGUI_EVENT_PAGE_LIMIT}，落后多时一个 tick 内连拉数轮。
		 *
		 * 失败一律静默降级——事件通道只让内容「更早可见」，缺了它页面行为与
		 * 引入本通道之前一致，不该影响跟随态自身的收敛。
		 */
		const pumpAguiEvents = async () => {
			if (eventsDisabled || aborted()) return;
			try {
				const cached = aguiCursorRef.current;
				let next = cached && cached.sessionId === sessionId ? cached.seq : null;
				if (next === null) {
					// 必须校验 latest 能力标记：忽略该参数的旧版本后端会按普通查询
					// 返回最早的一页事件，误当增量会把历史整段重放成重复气泡。
					const wm = await platformApi.aguiEventsWatermark(sessionId);
					if (aborted()) return;
					if (wm?.latest !== true) {
						eventsDisabled = true;
						return;
					}
					const max = wm.nextAfterSequence ?? 0;
					const runStart = wm.lastRunStartSequence ?? 0;
					// 水位线为 0 = 服务端没有可用的起点（会话无事件，或归属过滤对不上）。
					// 此时绝不能带着 0 去拉增量——那是「从头取一页」，会把历史整段
					// 当成新内容重放。直接放弃事件通道。
					if (max <= 0) {
						eventsDisabled = true;
						return;
					}
			const useCurrent = aguiResumeFromStreamRef.current || runStart <= 0;
			next = useCurrent ? max : runStart - 1;
			aguiResumeFromStreamRef.current = false;
			// 此处只定「从哪个游标起读」。二元判定（从当前水位 vs 从 runStart）
			// 不足以区分「刷新前已看完的那段」与「刷新后新到的」——run 存续期
			// 刷新时二者都落在 runStart 之后。
			}
				/**
				 * 本页要重放的事件数超过 {@link REPLAY_BULK_THRESHOLD} 时判定为
				 * 「批量回放」——断流期间攒下的内容，不是实时到达。
				 */
				let replayed = 0;
				for (let round = 0; round < 5 && !aborted(); round += 1) {
					const page = await platformApi.aguiEvents(sessionId, next);
					if (aborted()) return;
					const events = page?.events ?? [];
					// 判重口径与转录通道统一（见 collectDuplicateReplayIds）：
					// 命中的 messageId 整组跳过，避免重放出一模一样的第二条。
					const duplicated = collectDuplicateReplayIds(events, msgsRef.current);
					// 批量回放时按**块边界**切段，而不是固定条数。
					// 固定条数切分会跨块：同一段里同时推进好几个尚未完成的思考块，
					// 屏幕上就是「多个块并行输出」——而实测真实时序是严格串行的
					// （块间序号不交错、单块 delta 均约 48ms 到达）。
					// 按块切则每段只推进一个块，串行性得以保持。
				const bulk = events.length >= REPLAY_BULK_THRESHOLD;
				if (!bulk) {
					for (const ev of events) {
						const mid = (ev?.payload as { messageId?: unknown } | undefined)?.messageId;
						if (typeof mid === 'string' && duplicated.has(mid)) continue;
						try {
							handleAgentEventRef.current(ev.payload);
						} catch (err) {
							console.error(
								'[usePlatformMessages] 事件重放异常（已隔离）',
								ev?.eventType,
								err,
							);
						}
						replayed += 1;
					}
				} else {
					for (const seg of segmentByBlock(events, duplicated)) {
						if (aborted()) return;
						for (const ev of seg) {
							try {
								handleAgentEventRef.current(ev.payload);
							} catch (err) {
								console.error(
									'[usePlatformMessages] 事件重放异常（已隔离）',
									ev?.eventType,
									err,
								);
							}
							replayed += 1;
						}
							// 段与段之间让出主线程等一帧：既保证中间态真的被渲染，
							// 也给浏览器机会处理用户交互（滚动、展开思考块）。
							await new Promise<void>((r) =>
								window.setTimeout(r, REPLAY_CHUNK_INTERVAL_MS),
							);
						}
					}
					next = page?.nextAfterSequence ?? next + events.length;
					if (events.length < AGUI_EVENT_PAGE_LIMIT) break;
				}
				aguiCursorRef.current = { sessionId, seq: next };
				// 调试口径：批量回放结束后打一行，便于区分「实时推进」与
				//「断流后一次性回填」两种观感来源。
				if (replayed > 0) {
					console.debug(
						`[usePlatformMessages] 事件重放 ${replayed} 条（阈值 ${REPLAY_BULK_THRESHOLD}）`,
					);
				}
				} catch (err) {
				// 端点不存在（后端未升级，404）/ 网络异常：放弃事件通道。
				console.error('[usePlatformMessages] 事件重放不可用，退回转录同步', err);
				eventsDisabled = true;
			}
		};

		const tick = async () => {
			if (cancelled) return;
			try {
				const st = await platformApi.sessionRunStatus(agentId, sessionId);
				if (cancelled) return;
				failStreak = 0;
				if (!st?.running) {
					// 收尾：先把最后一段事件补上，再由转录对账（顺序反了会让转录
					// 先把这段内容落成消息、事件重放再追加一条）。finishing 让收尾
					// 自身触发的 teardown 不至于把后续动作一并掐掉；「会话已切换」
					// 这条真正的取消路径用 epoch 判定。
					const finishEpoch = epochRef.current;
					finishing = true;
					exitRemoteRun();
					await pumpAguiEvents();
					await syncTranscript();
					if (finishEpoch !== epochRef.current) return;
					setPhase('idle');
					void refreshSessions();
					// 会话摘要/状态已最终落库 → 广播会话树刷新
					notifySessionsChanged(agentId);
					return;
				}
			} catch {
				// 探测失败（瞬时网络异常等）：保留跟随态，下一 tick 重试；
				// 会话被删除/后端重启后 run-status 会转为 not-running 收敛。
				// 连续失败超 1 分钟（12 次）则不再无限跟随——服务端 run 大概率
				// 已随进程消失，收敛回 idle 让用户重发（2026-10-01 停止按钮
				// 不恢复的残留态来源之一）。
				failStreak += 1;
				if (failStreak < 12) {
					// 探测失败不代表 run 已停：内容通道继续推进。
					void pumpAguiEvents();
					void syncTranscript();
					return;
				}
				if (cancelled) return;
				exitRemoteRun();
				setPhase('idle');
				return;
			}
			await pumpAguiEvents();
			void syncTranscript();
		};
		void tick();
		const timer = window.setInterval(tick, 5_000);
		return () => {
			cancelled = true;
			window.clearInterval(timer);
		};
	}, [remoteRunning, agentId, sessionId, exitRemoteRun, syncTranscript, refreshSessions]);

	// ---------- 工具函数：添加块到当前助手消息 ----------
	const appendBlock = useCallback((block: ContentBlock) => {
		const copy = [...msgsRef.current];
		let foundIdx = -1;
		// 从末尾找最后一条未收尾的助手消息
		for (let i = copy.length - 1; i >= 0; i--) {
			if (copy[i].role === 'assistant') {
				if (copy[i].finished_at) break; // 已收尾，跳过
				foundIdx = i;
				break;
			}
		}
		if (foundIdx >= 0) {
			copy[foundIdx] = { ...copy[foundIdx], content: [...copy[foundIdx].content, block] };
		} else {
			// 新开工具气泡必须用新鲜 id：currentReplyRef 指向的是刚被
			// TEXT_MESSAGE_END 收尾的正文消息，复用它会让同一 id 出现两条
			// 消息（React key 撞车 + 一条空工具气泡）。与转录侧
			// appendToOpenToolMsg 的 uid() 口径一致。
			copy.push({
				id: uid(),
				name: 'assistant',
				role: 'assistant',
				content: [block],
				metadata: {},
				created_at: now(),
			});
		}
		setMsgsAndRef(copy);
	}, [setMsgsAndRef]);

	const appendTextDelta = useCallback((msgId: string, delta: string) => {
		const copy = [...msgsRef.current];
		const msgIndex = copy.findIndex(m => m.id === msgId);
		if (msgIndex !== -1) {
			const msg = copy[msgIndex];
			const last = msg.content[msg.content.length - 1];
			// 不可变更新（2026-09-17）：ASMessageBubble 已 memo 化，原地改文本会
			// 保住旧对象引用被 memo 跳过——必须替换消息对象（copy-on-write）。
			const nextContent =
				last?.type === 'text'
					? [
							...msg.content.slice(0, -1),
							{ ...(last as TextBlock), text: (last as TextBlock).text + delta },
						]
					: [...msg.content, textBlock(delta, msgId)];
			copy[msgIndex] = { ...msg, content: nextContent };
			setMsgsAndRef(copy);
		}
	}, [setMsgsAndRef]);

	const updateToolBlock = useCallback((toolCallId: string, updater: (b: ToolCallBlock) => ToolCallBlock) => {
		const copy = [...msgsRef.current];
		for (let mi = 0; mi < copy.length; mi++) {
			const msg = copy[mi];
			if (msg.role !== 'assistant') continue;
			for (let bi = 0; bi < msg.content.length; bi++) {
				const b = msg.content[bi];
				if (b.type === 'tool_call' && b.id === toolCallId) {
					// 不可变更新（2026-09-17）：消息与块都换新对象，配合 React.memo
					const nextContent = [...msg.content];
					nextContent[bi] = updater(b);
					copy[mi] = { ...msg, content: nextContent };
					setMsgsAndRef(copy);
					return;
				}
			}
		}
	}, [setMsgsAndRef]);

	/**
	 * run 终态兜底：给本轮「有 tool_call 但没有配对 tool_result」的块补一条
	 * 空结果，使其派生为 done。
	 *
	 * <p>ToolBullet 的 running 判据是「没有配对的 tool_result」。事件库是
	 * 尽力而为旁路（队列满/落库失败会丢事件），缺 RESULT 的工具块会永远转圈，
	 * 只有刷新后从转录侧补齐才恢复。RUN_ERROR 走同一条路径。
	 *
	 * <p>只在本 run 之后新增的块上补，不动历史里本就缺结果的老块——那些由
	 * 转录通道负责（它带完整 state/output），避免与转录侧结果重复配对。</p>
	 */
	const closeOrphanToolCalls = useCallback(() => {
		const copy = msgsRef.current.map((msg) => ({ ...msg, content: [...msg.content] }));
		const withResult = new Set<string>();
		for (const msg of copy) {
			for (const b of msg.content) {
				if (b.type === 'tool_result') withResult.add(b.id);
			}
		}
		let patched = false;
		for (const msg of copy) {
			for (const b of msg.content) {
				if (b.type !== 'tool_call' || withResult.has(b.id)) continue;
				// asking/submitting 是等用户应答，不是「跑飞了」，不代劳收尾。
				if (b.state !== 'pending') continue;
				msg.content.push(toolResultBlock(b.id, b.name, '', 'success'));
				withResult.add(b.id);
				patched = true;
			}
		}
		if (patched) setMsgsAndRef(copy);
	}, [setMsgsAndRef]);

	// ---------- HITL 中断处理 ----------
	/**
	 * 把 AG-UI v2 `outcome.interrupts[]` 落到本地状态：
	 *   - `toolName === 'ui_form_advanced'` 或 `ui_gate` 的中断进入 FormCard；
	 *   - 其余进入 ConfirmCard（`state: 'asking'`）。
	 */
	const applyInterrupts = useCallback(async (interrupts: AguiInterrupt[]) => {
		for (const intr of interrupts) {
			pendingInterruptsRef.current.set(intr.id, intr);
			interruptRegisteredAtRef.current.set(intr.id, Date.now());

			// 解析 toolCallId：优先用 intr.toolCallId，否则从 intr.id 提取。
			// intr.id 格式为 `${replyId}:${toolCallId}`，需要拆分。
			let toolCallId = intr.toolCallId;
			if (!toolCallId && intr.id) {
				const parts = intr.id.split(':');
				if (parts.length >= 2) {
					toolCallId = parts[parts.length - 1]; // 最后一段是 toolCallId
				}
			}
			if (!toolCallId) {
				console.warn('[applyInterrupts] 无法解析 toolCallId:', intr);
				continue;
			}

			const replyId = intr.metadata?.replyId ?? '';

			// 优先从 metadata 获取工具名；缺失时从 ToolCallBlock 回退查找。
			// 后端 AG-UI starter 有时不设置 metadata.toolName，导致表单中断
			// 被误判为普通工具确认，ConfirmCard 渲染原始 JSON。
			let toolName = intr.metadata?.toolName;
			if (!toolName) {
				for (const msg of msgsRef.current) {
					if (msg.role === 'assistant') {
						for (const block of msg.content) {
							if (block.type === 'tool_call' && block.id === toolCallId) {
								toolName = block.name;
								break;
							}
						}
					}
					if (toolName) break;
				}
			}

			const toolInput = readInterruptToolInput(intr);

			// 如果 toolName 仍然缺失，基于 toolInput 结构推断：
			// ui_form_advanced 有 pages 字段（数组），这是独特特征。
			if (!toolName && Array.isArray(toolInput['pages'])) {
				const pages = toolInput['pages'] as Array<Record<string, unknown>>;
				const isGate = pages.some((page) => Array.isArray(page?.items)
					&& (page.items as Array<Record<string, unknown>>).some((item) => item?.key === 'decision'));
				toolName = isGate ? 'ui_gate' : 'ui_form_advanced';
			}

			// 调试日志：帮助定位间歇性渲染失败
			if (import.meta.env.DEV) {
				console.log('[applyInterrupts]', {
					toolCallId,
					metadataToolName: intr.metadata?.toolName,
					fallbackToolName: toolName,
					hasPages: Array.isArray(toolInput['pages']),
					toolInputKeys: Object.keys(toolInput),
				});
			}

			toolName = toolName ?? 'unknown';

if (isStructuredFormTool(toolName)) {
			// 已提交守卫：resume 已发出的闸门若在同一旧流的收尾 RUN_FINISHED
			// (interrupt) 里再次出现，不得重新弹出/重登记（提交已在途）。
			if (submittedFormToolCallIdsRef.current.has(toolCallId)) {
				pendingInterruptsRef.current.delete(intr.id);
				updateToolBlock(toolCallId, (b) => ({
					...b,
					state: 'finished' as ToolCallBlock['state'],
				}));
				continue;
			}
			// 后端登记表否决（2026-10-08）：与 activatePendingTranscriptForm 同口径，
			// 让**运行期**也拿后端的权威状态判「是否已决」，而不是只依赖内存
			// submittedFormToolCallIdsRef（那份记忆会被 RUN_FINISHED 等路径清掉）。
			//
			// ⚠️ 但**首次出现**的闸门此刻必然查不到后端（上报在本函数末尾才发出），
			// 「查不到」对它意味着「还没登记」而非「已决」。故用
			// seenFormToolCallIdsRef 区分两种「查不到」：
			//   首次见到 ⇒ fail-open 照常弹（宁可多弹一次，也不能拦掉真闸门：
			//     用户无法放行＝流程永久停滞，代价远大于多弹一次）；
			//   见过（提交在途/已提交）⇒ 查后端确认，查不到即已决 ⇒ 不弹。
			// 异步查询期间先照常弹（与首屏行为一致），查到已决再收起：弹了又收
			// 会闪一下，但仅在「见过且已决」这一罕见分支发生，可接受；反之
			// 「等查询再弹」会让每个新闸门的呈现都多一个网络往返，不可取。
			const alreadySeen = seenFormToolCallIdsRef.current.has(toolCallId);
			if (alreadySeen && agentId) {
				let decided = false;
				try {
					const recorded = await platformApi.listFormInterrupts(agentId, sessionId);
					decided = !recorded.some((r) => r.toolCallId === toolCallId);
				} catch {
					// 查询失败：保守放行（与转录路径同取舍）
					decided = false;
				}
				if (decided) {
					// 已决：撤掉刚登记的中断并把工具块收成已完成，用户不再看到表单。
					pendingInterruptsRef.current.delete(intr.id);
					interruptRegisteredAtRef.current.delete(intr.id);
					updateToolBlock(toolCallId, (b) => ({
						...b,
						state: 'finished' as ToolCallBlock['state'],
					}));
					continue;
				}
			}
			seenFormToolCallIdsRef.current.add(toolCallId);
			// 构造 PlatformFormBlock（pages/title/description）。
				const formBlock: PlatformFormBlock = {
					id: toolCallId,
					replyId,
					title: typeof toolInput['title'] === 'string' ? String(toolInput['title']) : '表单',
					description: typeof toolInput['description'] === 'string'
						? String(toolInput['description'])
						: '',
					pages: Array.isArray(toolInput['pages']) ? (toolInput['pages'] as PlatformFormBlock['pages']) : [],
					closeable: true,
				};
				setForm(formBlock);
				setFormId(toolCallId);
				setFormReplyId(replyId);
				// M11: 完整 interruptId（replyId:toolCallId）记入 form state，
				// submitForm 用它构造 resume（不依赖未来 replyId 存活）。
				setFormInterruptId(intr.id);
				setFormKind('stream');
				// 表单由 FormCard 渲染，对应的 ToolCallBlock 也显示为已完成态，
				// 避免 ConfirmCard 同时弹出。
				updateToolBlock(toolCallId, (b) => ({ ...b, state: 'finished' as ToolCallBlock['state'] }));
				// M11: 刷新后 resume 的关键——replyId 只在本次 SSE 事件流里出现，
				// transcript/state store 都不存。趁 interrupt 在手立即上报到后端
				// 登记表（进程内存，与 AG-UI pending 同生命周期）；fire-and-forget，
				// 上报失败不阻塞表单渲染（同一页面内 resume 仍可用本地 intr）。
				if (agentId) {
					platformApi
						.putFormInterrupt(agentId, sessionId, {
							interruptId: intr.id,
							replyId,
							toolCallId,
							toolName,
							toolInput: JSON.stringify(toolInput),
							createdAt: now(),
						})
						.catch(() => {
							// 上报失败：仅影响「刷新后 resume」能力，当前页面不受影响
						});
				}
			} else {
				// 普通工具确认：把 ToolCallBlock 标为 asking，由 ChatContent 渲染 ConfirmCard。
				updateToolBlock(toolCallId, (b) => ({ ...b, state: 'asking' as ToolCallBlock['state'] }));
			}
		}
		setPhase('interrupting');
	}, [updateToolBlock, agentId, sessionId]);

	/**
	 * 按 uid 定位思考块并应用更新（不可变替换，配合 React.memo）。
	 * 返回 false = 块已不存在（被折叠清理/会话切换），调用方据此改走新建。
	 */
	const updateThinkingBlockByUid = useCallback(
		(
			blockUid: string,
			fn: (tb: PlatformThinkingBlock) => PlatformThinkingBlock | null,
		): boolean => {
			const copy = [...msgsRef.current];
			for (let i = 0; i < copy.length; i++) {
				const m = copy[i];
				if (m.role !== 'assistant') continue;
				const idx = m.content.findIndex(
					(b) => b.type === 'thinking' && (b as PlatformThinkingBlock).id === blockUid,
				);
				if (idx < 0) continue;
				const next = fn(m.content[idx] as PlatformThinkingBlock);
				if (!next) return false;
				const nextContent = [...m.content];
				nextContent[idx] = next;
				copy[i] = { ...m, content: nextContent };
				setMsgsAndRef(copy);
				return true;
			}
			return false;
		},
		[setMsgsAndRef],
	);

	/** 收折单个思考块：置 streaming=false、算时长、写 finished_at（供光标判定）。 */
	const settleThinkingBlockByUid = useCallback(
		(blockUid: string): void => {
			updateThinkingBlockByUid(blockUid, (tb) => {
				if (!tb.streaming) return null;
				const elapsed = Date.now() - Date.parse(tb.created_at);
				return {
					...tb,
					streaming: false,
					finished_at: now(),
					durationSeconds: Number.isFinite(elapsed)
						? Math.max(0, Math.round(elapsed / 1000))
						: undefined,
				};
			});
		},
		[updateThinkingBlockByUid],
	);

	/**
	 * 结束思考直播：把所有仍处 streaming 态的 thinking 块收折——
	 * 清 `streaming` 标记并按 created_at 补算思考时长（折叠条显示「已思考 Ns」）。
	 * 触发时机：正文（TEXT_MESSAGE_START）开始输出、run 收尾/出错。
	 */
	const settleThinkingBlocks = useCallback(() => {
		const copy = [...msgsRef.current];
		let changed = false;
		for (let i = 0; i < copy.length; i++) {
			const m = copy[i];
			if (m.role !== 'assistant') continue;
			const hasStreaming = m.content.some(
				(b) => b.type === 'thinking' && (b as PlatformThinkingBlock).streaming,
			);
			// 空 thinking 块（有 START 无 delta，多流交错/重放缺页的残骸）一并清掉：
			// 留着就是一个带光标的空「深度思考」折叠条。
			const hasEmpty = m.content.some(
				(b) => b.type === 'thinking' && !(b as PlatformThinkingBlock).thinking,
			);
			if (!hasStreaming && !hasEmpty) continue;
			const nextContent = m.content.flatMap((b): ContentBlock[] => {
				if (b.type !== 'thinking') return [b];
				const tb = b as PlatformThinkingBlock;
				// 空块直接剔除（无论 streaming 与否——流式块被清的唯一场景就是
				// 它一个 delta 都没等到，此后也不会再等到：调用点都是正文开始/
				// run 收尾）。
				if (!tb.thinking) return [];
				if (!tb.streaming) return [b];
				const elapsed = Date.now() - Date.parse(tb.created_at);
				const settled: PlatformThinkingBlock = {
					...tb,
					streaming: false,
					finished_at: now(),
					durationSeconds: Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed / 1000)) : undefined,
				};
				return [settled];
			});
			if (nextContent.length === 0 && m.content.length > 0) {
				// 整条消息只剩空思考块：整个消息移除，避免留下空气泡。
				copy.splice(i, 1);
				i -= 1;
			} else {
				copy[i] = { ...m, content: nextContent };
			}
			changed = true;
		}
		if (changed) setMsgsAndRef(copy);
	}, [setMsgsAndRef]);

	// ---------- 核心事件处理器（AG-UI v2 标准事件） ----------
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const handleAgentEvent = useCallback((event: any) => {
		const type = event.type;

		// ---------- 文本消息 ----------
		if (type === 'TEXT_MESSAGE_START') {
			// 此处不收折 thinking：正文一开始输出就把思考折叠掉，用户看到的是
			// 「思考流式播了几秒 → 整段瞬间消失」，正在读的内容被抢走。改为
			// TEXT_MESSAGE_END（正文输出完）才收折，思考全程保持展开可读。
			const { messageId, role = 'assistant' } = event;
			const existing = msgsRef.current.find((m) => m.id === messageId);
			if (!existing) {
				const msg: Msg = {
					id: messageId,
					name: role,
					role: 'assistant',
					content: [],
					metadata: {},
					created_at: now(),
				};
				msgsRef.current = [...msgsRef.current, msg];
				currentReplyRef.current = msg;
				setPhase('streaming');
				setMsgsAndRef(msgsRef.current);
			}
			return;
		}
		if (type === 'TEXT_MESSAGE_CONTENT') {
			const { messageId, delta } = event;
			appendTextDelta(messageId, delta);
			return;
		}
		if (type === 'TEXT_MESSAGE_END') {
			const { messageId } = event;
			// 收尾口径必须落到**块级** finished_at：光标判定读的是
			// block.finished_at（ASBlock 的 isAnimating={!block.finished_at}），
			// 只写消息级 = 本 run 的每个正文块光标永不消失，页面上「多个光标
			// 同时闪、下方内容却已渲染完」。转录通道的 textBlock 自带
			// finished_at，两通道此前口径不一致。
			// COW（2026-09-17 纪律）：原地改字段会被 ASMessageBubble 的 memo 按
			// 引用跳过，UI 永不更新——必须换消息对象（必要时连同数组）。
			const mi = msgsRef.current.findIndex((m) => m.id === messageId);
			if (mi !== -1) {
				const msg = msgsRef.current[mi];
				const needsBlockSettle = msg.content.some(
					(b) => b.type === 'text' && !b.finished_at,
				);
				if (!msg.finished_at || needsBlockSettle) {
					const nextContent = needsBlockSettle
						? msg.content.map((b) =>
								b.type === 'text' && !b.finished_at
									? { ...b, finished_at: now() }
									: b,
							)
						: msg.content;
					const next = [...msgsRef.current];
					next[mi] = { ...msg, finished_at: now(), content: nextContent };
					setMsgsAndRef(next);
				}
			}
			// 正文输出完才结束思考直播（收折叠条、补算「已思考 Ns」）。早于此
			// 收折会让思考内容在流式播到一半时被折叠抢走。
			settleThinkingBlocks();
			// 不在这里清 phase —— 后续的 TOOL_CALL_* / RUN_FINISHED 还会再切换。
			setMsgsAndRef(msgsRef.current);
			return;
		}

		// ---------- 思考块（可选） ----------
		if (type === 'REASONING_MESSAGE_START' || type === 'THINKING_BLOCK_START') {
			// streaming=true：直播态自动展开流式渲染；正文输出完（TEXT_MESSAGE_END）
			// 或本轮收尾（RUN_FINISHED/RUN_ERROR）才收折。
			// 幂等：同一 messageId 重复 START（重放重叠页/重发）不重复开块。
			const key = thinkingBlockKey(event);
			if (key) {
				const known = reasoningBlocksRef.current.get(key);
				if (known) {
					const exists = updateThinkingBlockByUid(known, (tb) => ({ ...tb }));
					if (exists) return;
					// 块已被清理（会话切换/空块收折）：清掉失效映射后走新建。
					reasoningBlocksRef.current.delete(key);
				}
			}
			const block = thinkingBlock('', true);
			appendBlock(block);
			if (key) reasoningBlocksRef.current.set(key, block.id);
			return;
		}
		if (type === 'REASONING_MESSAGE_CONTENT' || type === 'THINKING_BLOCK_DELTA') {
			// 按 messageId 归组（见 thinkingBlockKey）：找到键对应的块就追加；
			// 找不到（重放从消息中段起步、START 在游标之前）就**新建键控块**。
			// 绝不回退到「追加到最后一个 thinking 块」——多流交错时最后一块多半
			// 是别的流的，正文会被拦腰切碎成多个碎片块（2026-10-05 实测）。
			const delta = event.delta ?? '';
			if (!delta) return;
			const key = thinkingBlockKey(event);
			const targetUid = key ? reasoningBlocksRef.current.get(key) : undefined;
			if (targetUid) {
				const appended = updateThinkingBlockByUid(targetUid, (tb) => ({
					...tb,
					thinking: tb.thinking + delta,
				}));
				if (appended) return;
				reasoningBlocksRef.current.delete(key as string);
			}
			const block = thinkingBlock(delta, true);
			appendBlock(block);
			if (key) reasoningBlocksRef.current.set(key, block.id);
			return;
		}
		if (type === 'REASONING_MESSAGE_END' || type === 'THINKING_BLOCK_END') {
			// 只结束该 messageId 对应块的 streaming 标记，**不折叠**（按产品约定，
			// 正文输出完/本轮收尾时才自动折叠）。
			//
			// 这一步是逐字揭示能生效的前提：ThinkingCollapse 里直播态显式跳过
			// 揭示器（delta 本身已在逐字到达）。此前 END 是空实现，块永远
			// streaming=true ⇒ 事件重放回灌的思考块永远走「直播态」分支 ⇒
			// 揭示器对它完全不生效，表现为「深度思考整块跃现」。
			//
			// 结算也按 messageId 定位：交错流下「最后一块」可能是别的流的，
			// 误结算会把还活着的那条流提前收折、把已死的流一直挂着光标。
			const key = thinkingBlockKey(event);
			if (key) {
				const targetUid = reasoningBlocksRef.current.get(key);
				if (targetUid) {
					settleThinkingBlockByUid(targetUid);
					reasoningBlocksRef.current.delete(key);
				}
				return;
			}
			// 无身份字段的事件形态：退回旧行为（结算最后一个 streaming 块）。
			const copy = [...msgsRef.current];
			const lastMsg = copy[copy.length - 1];
			if (lastMsg?.role === 'assistant') {
				const last = lastMsg.content[lastMsg.content.length - 1];
				if (last?.type === 'thinking' && (last as PlatformThinkingBlock).streaming) {
					const elapsed = Date.now() - Date.parse(last.created_at);
					const settled: PlatformThinkingBlock = {
						...(last as PlatformThinkingBlock),
						streaming: false,
						finished_at: now(),
						durationSeconds: Number.isFinite(elapsed)
							? Math.max(0, Math.round(elapsed / 1000))
							: undefined,
					};
					const nextContent = [
						...lastMsg.content.slice(0, -1),
						settled,
					];
					copy[copy.length - 1] = { ...lastMsg, content: nextContent };
					setMsgsAndRef(copy);
				}
			}
			return;
		}

		// ---------- 工具调用 ----------
		if (type === 'TOOL_CALL_START') {
			const { toolCallId, toolCallName } = event;
			appendBlock(toolCallBlock(toolCallId, toolCallName, {}, 'pending'));
			return;
		}
		if (type === 'TOOL_CALL_ARGS' || type === 'TOOL_CALL_DELTA') {
			const { toolCallId, delta } = event;
			if (toolCallId && delta !== undefined) {
				// Keep the raw partial JSON outside the renderable ToolCallBlock. The
				// complete input is applied at TOOL_CALL_END; this buffer is only a
				// fallback for streams that omit the END payload.
				toolArgDeltasRef.current[toolCallId] =
					(toolArgDeltasRef.current[toolCallId] ?? '') + String(delta);
			}
			return;
		}
		if (type === 'TOOL_CALL_END') {
			const { toolCallId, toolCallName, input } = event;
			// AG-UI v2 在 END 时携带完整 input（JSON 字符串或对象）。优先用它。
			let parsedInput: Record<string, unknown> = {};
			if (input != null) {
				if (typeof input === 'string') {
					try { parsedInput = JSON.parse(input) as Record<string, unknown>; } catch { /* ignore */ }
				} else if (typeof input === 'object') {
					parsedInput = input as Record<string, unknown>;
				}
			}
			if (Object.keys(parsedInput).length === 0 && toolArgDeltasRef.current[toolCallId]) {
				try {
					const fallback = JSON.parse(toolArgDeltasRef.current[toolCallId]) as Record<string, unknown>;
					if (fallback && typeof fallback === 'object') parsedInput = fallback;
				} catch {
					// Preserve an empty input when the provider emitted malformed JSON.
				}
			}
			delete toolArgDeltasRef.current[toolCallId];
			updateToolBlock(toolCallId, (b) => {
				// input 字段本身是字符串以适配 ToolCallBlock 形状。
				const newInput = Object.keys(parsedInput).length > 0
					? JSON.stringify(parsedInput)
					: b.input;
				return { ...b, name: toolCallName ?? b.name, input: newInput };
			});
			return;
		}

		// ---------- 工具结果 ----------
		if (type === 'TOOL_CALL_RESULT' || type === 'TOOL_RESULT_END') {
			const { toolCallId, toolCallName, content, output, state } = event;
			const resultText = typeof content === 'string'
				? content
				: typeof output === 'string'
					? output
					: (output != null ? JSON.stringify(output) : 'OK');
			// AG-UI 的 ToolCallResult 不带 toolCallName（record 字段只有 threadId/
			// runId/toolCallId/content/role/messageId），事件里取到的 name 恒为
			// undefined。原先 `if (toolCallId && toolCallName)` 因此从不成立——
			// 结果块在两条通道上都没被创建过，工具气泡永远停在 loading。工具名
			// 按 toolCallId 从已建好的 tool_call 块反查。
			const resolvedName = toolCallName
				?? (() => {
					const hit = msgsRef.current
						.flatMap((msg) => msg.content)
						.find((block) => block.type === 'tool_call' && block.id === toolCallId);
					return hit && hit.type === 'tool_call' ? hit.name : undefined;
				})();
			if (toolCallId && resolvedName) {
				appendBlock(toolResultBlock(
					toolCallId,
					resolvedName,
					resultText,
					state === 'ERROR' ? 'error' : 'success',
				));
				// AgentScope 2.0.2 may expose external UI tools as a RUNNING
				// tool result without emitting RUN_FINISHED(interrupt). Build the
				// form directly so ui_gate is still actionable in the chat.
				if (
					state === 'RUNNING' &&
					isStructuredFormTool(resolvedName) &&
					// 已提交守卫：提交在途的表单不因 RUNNING 结果事件重新弹出。
					!submittedFormToolCallIdsRef.current.has(toolCallId)
				) {
					const tool = msgsRef.current
						.flatMap((msg) => msg.content)
						.find((block) => block.type === 'tool_call' && block.id === toolCallId);
					if (tool?.type === 'tool_call') {
						try {
							const input = JSON.parse(tool.input || '{}') as Record<string, unknown>;
							if (Array.isArray(input.pages)) {
								const formBlock: PlatformFormBlock = {
									id: toolCallId,
									title: typeof input.title === 'string' ? input.title : '表单',
									description: typeof input.description === 'string' ? input.description : '',
									pages: input.pages as PlatformFormBlock['pages'],
									submitLabel: typeof input.submitLabel === 'string' ? input.submitLabel : undefined,
									closeable: true,
								};
								setForm(formBlock);
								setFormId(toolCallId);
								setFormReplyId(currentReplyRef.current?.id ?? null);
								setFormInterruptId(null);
								setFormKind('stream');
							}
						} catch {
							// The normal interrupt event path can still recover it later.
						}
					}
				}
			}
			return;
		}

		// ---------- AG-UI v2 中断收尾 ----------
		if (type === 'RUN_FINISHED') {
			// 兜底：本轮若无正文输出（纯工具 run），直播中的 thinking 块也应收折。
			settleThinkingBlocks();
			// 兜底：本轮已结束但没拿到 TOOL_CALL_RESULT 的工具块就地收尾。
			// 事件库是尽力而为旁路（队列满/落库失败会丢事件），若不收口，这些
			// 块会永远停在 Loader2 旋转——用户看到的是「工具一直在跑」，刷新
			// 后从转录侧补齐才消失。缺结果时补一条空 tool_result，让配对逻辑
			// 能派生 done（真实结果到达前的内容仍以 RESULT 事件为准）。
			closeOrphanToolCalls();
			// 提交中的表单（submitting=true）此刻应复位：RUN_FINISHED 即后端本轮
			// 处理结束（interrupt=挂起等用户 / success=完成 / error 走 RUN_ERROR）。
			// 不能把复位绑死在 SSE 流关闭（streamRun finally）上——流可能在
			// RUN_FINISHED 后延迟数秒到数十秒才 complete，期间若 applyInterrupts
			// 弹出了下一张闸门表单，其提交按钮会带着 spinner 长时间不可用
			// （2026-09-07 教材闸门实测：按钮等 ~30-60s 才可点）。
			setSubmittingForm(false);
			const outcome: AguiRunFinishedOutcome | undefined = event.outcome;
			if (outcome?.type === 'interrupt' && Array.isArray(outcome.interrupts)) {
				// 中断：HITL/外部执行。把 interrupt 列表落到本地状态。
				runErrorRef.current = false; // 取消错误标记，中断优先
				// 不 await：handleAgentEvent 是同步事件泵（经 ref 被 SSE 与轮询共2593
				// 处直接调用），改成 async 会牵动整条链路。applyInterrupts 的异步部分
				// 只用于「见过且已决」的否决复查，查到即收起表单；此处无需等它。
				void applyInterrupts(outcome.interrupts);
				return;
			}

			// 成功 / 缺省 outcome：收尾当前未结束的回复（块级 finished_at 同步补齐，
			// COW 替换——理由同 TEXT_MESSAGE_END）。
			const lastMsg = msgsRef.current[msgsRef.current.length - 1];
			if (lastMsg?.role === 'assistant' && !lastMsg.finished_at) {
				const nextContent = lastMsg.content.map((b) =>
					b.type === 'text' && !b.finished_at ? { ...b, finished_at: now() } : b,
				);
				const next = [...msgsRef.current];
				next[next.length - 1] = { ...lastMsg, finished_at: now(), content: nextContent };
				setMsgsAndRef(next);
			}
			// 若本轮出现过 RUN_ERROR（agent 暂停但未携带 interrupts），
			// RUN_FINISHED(success) 不应清 pendingInterruptsRef——
			// 否则 ConfirmCard 会被悄悄移除。
			//
			// ⚠️ 这里**刻意不清** `submittedFormToolCallIdsRef`（2026-10-08 修
			// 「不刷新页面也重弹已提交闸门」）：run 成功收尾只说明**这一轮**跑完，
			// 不说明**整个会话**没有闸门。而闸门的形态恰恰是「run 以 TOOL_SUSPENDED
			// 挂起」——提交后续跑的那一轮**必然**会正常收尾 ⇒ 必然走到这里 ⇒
			// 必然抹掉「已提交」记忆 ⇒ 之后的 interrupt/转录同步三道判据全空
			// ⇒ 已决闸门重新弹出。该集合的生命周期应对齐**闸门**，不是对齐一轮 run，
			// 故只在切会话/新建/恢复/取消时清（见各自 reset 点）。
			if (!runErrorRef.current) {
				pendingInterruptsRef.current.clear();
				// M11: run 成功收尾 = 所有中断已消费，清后端登记表，
				// 避免旧表单在后续会话里被误恢复。
				if (agentId) {
					platformApi.clearFormInterrupts(agentId, sessionId).catch(() => {
						// 清登记失败仅影响下次恢复的准确性
					});
				}
			}
			runErrorRef.current = false;
			setPhase('idle');
			void refreshSessions();
			return;
		}

		if (type === 'RUN_ERROR') {
			// 错误也是本轮处理结束：提交中的表单按钮必须复位（同 RUN_FINISHED 理由）。
			setSubmittingForm(false);
			// 兜底：错误路径下直播中的 thinking 块同样收折（防永久展开）。
			settleThinkingBlocks();
			// 兜底：本轮同样结束，缺 RESULT 的工具块不该永远转圈。
			closeOrphanToolCalls();
			// 优先检查是否携带 outcome.interrupts[]（HITL 中断）。
			// 某些 starter 在 agent 暂停时先发 RUN_ERROR 再发 RUN_FINISHED，
			// 若直接清 pendingInterruptsRef 会导致后续 RUN_FINISHED 的
			// applyInterrupts 失效，ConfirmCard 消失。
			const outcome: AguiRunFinishedOutcome | undefined = event.outcome;
			if (outcome?.type === 'interrupt' && Array.isArray(outcome.interrupts)) {
				void applyInterrupts(outcome.interrupts);
				return;
			}
			// 真正的错误（无 interrupts）：标记 runErrorRef，防止后续
			// RUN_FINISHED(success) 误清 pendingInterruptsRef。
			runErrorRef.current = true;
			// 留存原文：契约错误路径没有 RUN_FINISHED，streamRun 会用本值拼出
			// 可诊断的错误（见 runErrorMessageRef 注释）。
			runErrorMessageRef.current = event.message ?? '';
			if (userStopRequestedRef.current) {
				// 用户刚点过停止：中断路径产生的 RUN_ERROR 是主动停止的伴生
				// 形态，落中性提示而非红色「运行出错」。
				userStopRequestedRef.current = false;
				setStoppedNotice(true);
				setPhase('idle');
				return;
			}
			setError(new Error(event.message ?? 'Agent run error'));
			setPhase('idle');
			return;
		}
	}, [appendBlock, appendTextDelta, updateToolBlock, refreshSessions, setMsgsAndRef, applyInterrupts, settleThinkingBlocks, updateThinkingBlockByUid, settleThinkingBlockByUid, agentId, sessionId, setSubmittingForm]);
	// 跟随循环（声明在本回调之前）经 ref 复用同一个事件处理器：事件重放与 SSE
	// 直播必须走同一条渲染管线，否则两边的消息形状会分叉。
	useEffect(() => {
		handleAgentEventRef.current = handleAgentEvent;
	}, [handleAgentEvent]);

	// ---------- 发送后驱动 SSE 解析（普通 send + HITL resume 共用） ----------
	/**
	 * 对单条 `(threadId, runId)` 发起一个 run（messages 或 resume 二选一），
	 * 把 SSE 事件流喂给 `handleAgentEvent`。
	 */
	const streamRun = useCallback(async (request: AguiRunRequest) => {
		// 把所有入口（普通消息、确认、表单 resume、cancel resume）串成一条
		// promise 链。每个调用都先等待前一个请求真正结束，再占用 thread。
		const requestEpoch = epochRef.current;
		// 本轮 RUN_ERROR 原文按 run 归属：每个入口（send / resume / cancel /
		// 表单降级）都经过 streamRun，在此归零即可覆盖全部入口，无需在每个
		// 调用方各自复位。
		runErrorMessageRef.current = '';
		const previous = streamQueueRef.current;
		let releaseQueue!: () => void;
		const queueTurn = new Promise<void>((resolve) => {
			releaseQueue = resolve;
		});
		streamQueueRef.current = previous.then(() => queueTurn);
		await previous;
		// 会话切换会递增 epoch；排队期间尚未发出的旧请求直接丢弃，不能
		// 在新会话里执行（否则其事件会被错误地归属到新会话）。
		if (requestEpoch !== epochRef.current) {
			releaseQueue();
			return;
		}

		const controller = new AbortController();
		let resolveStreamDone!: () => void;
		activeStreamDoneRef.current = new Promise<void>((resolve) => {
			resolveStreamDone = resolve;
		});
		abortControllerRef.current = controller;
		runningRef.current = true;
		// 新 run 启动：清上一轮的主动停止标记与「已停止」中性提示（error 由
		// 各自入口自行管理，这里不动）。
		userStopRequestedRef.current = false;
		setStoppedNotice(false);
		try {
			// 对话选模型：发起时刻的最新选择随 forwardedProps 发给后端；
			// 未选择（null）= 智能体默认模型，不带模型字段。
			// 联网搜索开关：显式 false 时带 web_search='off'，开启时不带（后端默认开）。
			// 合并语义（2026-09-21）：send() 可能在 request.forwardedProps 预置
			// skill_invocations（面板选中的技能调用），不能被模型选择覆盖——
			// 做字段级合并；全部缺省时保持原 request（不带 forwardedProps）。
			const selection = getModelSelectionRef.current?.() ?? null;
			const webSearchEnabled = getWebSearchEnabledRef.current?.() ?? null;
			const debugMode = getDebugModeRef.current?.() ?? null;
			const baseProps = request.forwardedProps ?? {};
			const payload: AguiRunRequest =
				selection ||
				webSearchEnabled === false ||
				debugMode === true ||
				Object.keys(baseProps).length > 0
					? {
							...request,
							forwardedProps: {
								...baseProps,
								...(selection
									? {
											credential_id: selection.credential_id,
											model: selection.model,
										}
									: {}),
								...(webSearchEnabled === false
									? { web_search: 'off' as const }
									: {}),
								// 试运行调试：装配期用编辑页登记的调试草稿覆盖发布配置
								...(debugMode === true ? { debug: '1' as const } : {}),
							},
						}
					: request;
			const response = await aguiApi.run(agentId!, payload);
			// 代际守卫：本 run 属于发起时刻的会话，会话一旦切换（epoch 递增）
			// 后续事件全部丢弃，避免写脏新会话（见 epochRef 注释）。
			const epoch = requestEpoch;
			let sawRunFinished = false;
			await parseAguiStream(
				response,
				(event) => {
					if (epoch !== epochRef.current) return;
					const ev = event as { type?: string };
					if (ev?.type === 'RUN_FINISHED') sawRunFinished = true;
					try {
						handleAgentEvent(event);
					} catch (err) {
						// 单事件故障隔离（2026-09-13）：事件处理器偶发抛 TypeError（如
						// "Cannot read properties of undefined (reading 'status')"）会沿
						// parseAguiStream 传播到 streamRun 的 catch → banner 显示一条
						// 无上下文的报错，且后续正常事件全部丢失（流中断）。
						// 这里改为：完整事件载荷 + 堆栈打进 console（定位真正源头），
						// 流继续消费——单事件失败不该让整轮 run 报废。
						console.error(
							'[usePlatformMessages] 事件处理异常（已隔离，流继续）',
							'eventType=', ev?.type,
							'event=', event,
							'error=', err,
						);
					}
				},
				controller.signal,
			);
		// AG-UI 契约：每个 run 以 RUN_FINISHED 收尾（success/interrupt/cancelled）。
		// 流结束却未收到它有两种可能：
		// 1) 服务端 run 已死（后端报错/重启导致连接被掐）→ 按异常收尾，显式抛错
		//    让 catch 落 setError，配合恢复入口（hitlStuck 轮询 / 恢复按钮）；
		// 2) SSE 连接被超时/连接池掐断，但框架不因客户端断连取消 run——run 仍
		//    在后台继续执行（内容经转录同步呈现）。此时报「对话流中断」是误报：
		//    会话列表 spinner 消失、输入框恢复可用，与后台仍在推进的事实矛盾。
		//    先探测 run-status：仍在跑 → 进入后台跟随态（watchRemoteRun 接管
		//    收尾），而不是把 run 判死。
		if (!sawRunFinished && epoch === epochRef.current) {
			if (userStopRequestedRef.current) {
				// 用户主动停止：后端 interrupt 先掐停 run 并正常关闭 SSE（不带
				// RUN_FINISHED），本地 abort 尚未执行到——流「无结束事件收尾」
				// 是主动停止的正常形态，不是故障。落中性提示，不进异常分支。
				userStopRequestedRef.current = false;
				setStoppedNotice(true);
				return;
			}
			if (!controller.signal.aborted) {
				try {
					const st = await platformApi.sessionRunStatus(agentId!, request.threadId);
					if (epoch === epochRef.current && st?.running) {
						// 本轮前半段内容已由本地 SSE 渲染：水位线取当前最大序号，
						// 从此刻起才消费事件（重放会把这半段再追加一遍）。
						enterRemoteRun(true);
						// runningRef / 流收尾交给 finally：本地流确实已结束
						return;
					}
				} catch {
					// 探测失败（会话未落库 404 / 网络异常）按「run 已死」处理
				}
			}
			// 本轮收到过 RUN_ERROR ⇒ 服务端已给出权威原因（最典型是 AG-UI 契约
			// 校验失败：resume 集合与框架 pending 集合不相等 / 线程锁被占）。
			// 直接透传该原文而不是通用文案：既让用户看到可执行的原因，也让
			// submitForm 的降级正则（does not match any open interrupt /
			// unresolved interrupts）能真正匹配上，走既定的 user-message 兜底。
			const serverReason = runErrorMessageRef.current;
			throw new Error(
				serverReason
					? `对话流意外中断：服务端拒绝了本次请求（${serverReason}）`
					: '对话流意外中断：服务端未返回运行结束事件（可能后端异常或重启）。' +
						'请重新发送消息继续；若会话卡死无法发送，稍候会出现「恢复会话」入口。',
			);
		}
		} catch (err) {
			if ((err as Error).name !== 'AbortError') {
				const e = err as Error;
				// AG-UI 线程被未结束的 HITL run 长期持有（多为后端重启导致表单中断
				// 丢失，框架 AguiResumeCoordinator.activeRunsByThread 锁未释放）。该锁
				// 只存于后端进程内存，唯一释放方式是重启后端——给出明确可执行的修复
				// 提示，避免前端静默卡在 spinner。
				if (/already has an active run/i.test(e.message)) {
					setError(new Error(
						e.message +
						'（线程锁被一个未结束的 HITL run 持有；该锁仅存于后端进程内存，' +
						'请重启后端服务后刷新页面重试。）',
					));
				} else {
					setError(e);
				}
			} else if (userStopRequestedRef.current) {
				// 主动停止的本地 abort 路径：同样落「已停止」中性提示而非静默，
				// 让两条停止收尾形态的用户感知一致。
				userStopRequestedRef.current = false;
				setStoppedNotice(true);
			}
		} finally {
			runningRef.current = false;
			abortControllerRef.current = null;
			resolveStreamDone();
			releaseQueue();
		}
	}, [agentId, handleAgentEvent, enterRemoteRun]);

	// ---------- 取消中断（放弃当前所有 pending，供 HITL 卡片与 send 前解锁共用） ----------
	/**
	 * 向同一 `(threadId, runId)` 发 `status: 'cancelled'` 的 resume 项，覆盖
	 * 当前全部 pending 中断，让后端收尾该 run。
	 *
	 * 除「用户主动放弃」外，也用于 send()/表单兜底发新消息前的线程解锁：
	 * AG-UI 契约要求线程上 open interrupts 存在时，续跑必须以 resume[] 覆盖
	 * 全部中断（纯 messages run 会被拒——"Thread has unresolved interrupts;
	 * RunAgentInput.resume must address all of them"，2026-09-05 双闸门实测）。
	 */
	const cancelPending = useCallback(async () => {
		if (!agentId || pendingInterruptsRef.current.size === 0) return;
		const resume: AguiResumeItem[] = [];
		for (const [interruptId] of pendingInterruptsRef.current) {
			resume.push({ interruptId, status: 'cancelled', payload: { approved: false } });
		}
		pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
		seenFormToolCallIdsRef.current.clear();
		runErrorRef.current = false;
		setPhase('streaming');
		await streamRun({
			threadId: sessionId,
			runId: currentRunIdRef.current,
			messages: [],
			resume,
		});
		settlePhaseAfterStream();
	}, [agentId, sessionId, streamRun, settlePhaseAfterStream]);

	// ---------- 与后端 form-interrupts 登记表对齐（M11 续） ----------
	/**
	 * 提交 / 发送前把后端 {@link platformApi.listFormInterrupts} 登记表同步回本地
	 * `pendingInterruptsRef`。
	 *
	 * <p>动机：前端内存 ref 可能因刷新页面、SSE 中断事件丢失或实时页面未登记而缺条；
	 * 但后端登记表（进程内存，仅后端重启清空）往往仍持有完整 interruptId。命中后放回
	 * ref，使 `submitForm` / `send` 走标准 resume（或 cancel-resume）而非降级为
	 * 「user-message 新 run」——后者会与仍被锁的线程（suspended/HUNG HITL run 持有
	 * thread lock）相撞，报 "Thread already has an active run"。</p>
	 *
	 * <p>注意：若后端也未持有该中断（已重启清空），同步无副作用，调用方仍走原有降级
	 * 路径；若线程确被 HUNG run 占用（Flux 未终止、锁不释放），resume 同样会被拒，
	 * 此时错误由 {@link streamRun} 统一给出「重启后端」的可执行提示。</p>
	 */
	const syncPendingInterruptsFromBackend = useCallback(async () => {
		if (!agentId) return;
		try {
			// 两路来源并行取：平台登记表（含 replyId/toolInput，仅 HITL）与框架
			// pendingInterruptsByThread 快照（全类型权威源）。框架这路失败（旧后端
			// 无该接口）降级为空数组，行为退回修复前。
			const [recorded, live] = await Promise.all([
				platformApi.listFormInterrupts(agentId, sessionId),
				platformApi.listLiveInterrupts(agentId, sessionId).catch(() => []),
			]);
			const backendIds = new Set<string>();
			for (const rec of recorded) {
				if (!rec.interruptId) continue;
				backendIds.add(rec.interruptId);
				if (pendingInterruptsRef.current.has(rec.interruptId)) continue;
				pendingInterruptsRef.current.set(rec.interruptId, {
					id: rec.interruptId,
					reason: 'tool_call',
					toolCallId: rec.toolCallId,
					metadata: rec.replyId ? { replyId: rec.replyId } : undefined,
				});
				interruptRegisteredAtRef.current.set(rec.interruptId, Date.now());
			}
			// 框架侧活中断：平台登记表可能压根没有它（服务端自发 run 收尾登记漏做 /
			// 回灌巡检尚未跑到 / 非 HITL 类型的工具权限确认）。框架仍持锁，不并入
			// 则 send 前置枚举为空 → cancel 解锁失效 → 新消息被 AG-UI 契约以
			// "Thread has unresolved interrupts; RunAgentInput.resume must address
			// all of them" 打死（2026-10-12 实测：闸门卡片未渲染，发新消息即报该错）。
			for (const rec of live) {
				if (!rec.interruptId) continue;
				backendIds.add(rec.interruptId);
				if (pendingInterruptsRef.current.has(rec.interruptId)) continue;
				pendingInterruptsRef.current.set(rec.interruptId, {
					id: rec.interruptId,
					reason: 'tool_call',
					toolCallId: rec.toolCallId,
				});
				interruptRegisteredAtRef.current.set(rec.interruptId, Date.now());
			}
			// 修剪陈旧条目：后端登记表已不持有（被代批/他端处理/后端重启清空）、
			// 且本地登记超过 30s（跨过登记到可查询的延迟窗口）→ 删除。否则残留
			// 条目会让 send 永远走 cancel-resume 路径并撞「no open interrupt」，
			// 新消息发不出去（2026-10-01 排队「立即发送」被吞的根源之一）。
			const now = Date.now();
			for (const [id, at] of interruptRegisteredAtRef.current) {
				if (!backendIds.has(id) && now - at > 30_000) {
					pendingInterruptsRef.current.delete(id);
					interruptRegisteredAtRef.current.delete(id);
				}
			}
		} catch {
			// 登记表不可用（旧后端 / 网络失败）：不阻塞，维持本地 ref
		}
	}, [agentId, sessionId]);

	// ---------- 发送用户消息（普通文本 + 会话附件引用） ----------
	/**
	 * 追加一条本地回显的用户消息，作为**轮次分界**。
	 *
	 * <p>msgs 是只追加数组，元素位置由写入时刻决定。用户气泡若在「转录出队」
	 * 尚未排空时落地，随后出队的**上一轮**内容会追加到它之后 —— 观感是气泡被
	 * 夹在助手轮次中间（用户报障：气泡应在这条助手回复前面，实际落在后面）。
	 * 两条写入路径之间没有先后契约：回显是同步的，队列按 280ms 节奏异步出队。</p>
	 *
	 * <p>修法：落地前 {@link TranscriptQueue.flush} 把队列里待合并的内容一次性
	 * 合并完，此后每一次追加都必然发生在气泡之后，时序即真实时序。flush 而非
	 * 等它排空：等待会让「点发送 → 气泡出现」白等一个队列周期（实测单轮可达
	 * 数十秒）。</p>
	 */
	const appendUserMsg = useCallback(
		(msg: Msg) => {
			transcriptQueueRef.current.flush(mergeTranscriptBatch);
			msgsRef.current = [...msgsRef.current, msg];
			setMsgsAndRef(msgsRef.current);
		},
		[setMsgsAndRef, mergeTranscriptBatch],
	);

	/**
	 * send 的主体：前置守卫（占用标记 / 竞态等待）通过后真正发起 run。
	 * 独立成函数是为了让 send 的同步拒收判定（sendInFlightRef）保持同步语义。
	 * 返回 true = 消息已被消费（已入转录或已发起 run）；false = 被拒收，
	 * 调用方（排队释放 / 立即发送）应把消息塞回队列，不再静默丢弃。
	 */
	const sendAfterGuard = useCallback(
		async (
			content: Array<ContentBlock | FileRef>,
			meta?: { skillInvocations?: Array<{ skill_id: string; name: string }> },
		): Promise<boolean> => {
			if (!agentId) return false;
			const textBlocks = content.filter((b) => b.type === 'text') as TextBlock[];
			const text = textBlocks.map((b) => b.text).join('\n').trim();
			// 会话附件（需求 1）：refs 以 @uploads/… 引用文本随消息发出，
			// 由框架 AtPathExpansion 展开 / 文件工具读取（文件字节不进历史）。
			const refs = content.filter((b): b is FileRef => b.type === 'file');
			const wireText = composeUserText(text, refs);
			if (!wireText.trim()) return false;

			// 等待历史恢复落地，避免新消息插到恢复出的历史之前
			if (restoreInFlightRef.current) {
				await restoreInFlightRef.current;
			}

			// 发送前置（转录同步 / HITL 中断对账 + cancel-resume）失败隔离：
			// 此前 cancelPending 的流被后端拒绝（如残留中断已不存在）会沿
			// 未捕获异常逃逸——phase 卡 'streaming'、消息丢失。现在显式收敛：
			// 报错 + 回 idle + 返回 false（调用方可重试/回队）。
			try {
				// 先同步后台续跑缺失段落（在追加用户消息之前合并，保证时序正确）
				try {
					await syncTranscript();
				} catch {
					// 同步失败不阻塞发送
				}

				// 若上一轮卡在 HITL 中断（表单/确认卡未处理完），后端线程仍持有 open
				// interrupts：AG-UI 契约要求续跑必须用 resume[] 覆盖全部中断，纯
				// messages run 会被拒（"Thread has unresolved interrupts; RunAgentInput
				// .resume must address all of them"，2026-09-05 双闸门表单实测）。
				// 用户此时主动发新消息 = 放弃旧中断 → 先 cancel-resume 解锁线程再走新 run。
				// M11 续：先与后端登记表对齐，本地 ref 可能因刷新丢失、但后端仍持有中断。
				await syncPendingInterruptsFromBackend();
				if (pendingInterruptsRef.current.size > 0) {
					await cancelPending();
				}
			} catch (err) {
				setError(err as Error);
				setPhase('idle');
				return false;
			}

			// 添加用户消息（本地转录与后端一致：附件以引用文本的形式保存）
			const userMsgObj = userMsg(wireText);
			appendUserMsg(userMsgObj);

			setPhase('streaming');
			setError(null);
		setStoppedNotice(false);
			runErrorRef.current = false;
			pendingInterruptsRef.current.clear();
			interruptRegisteredAtRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
		seenFormToolCallIdsRef.current.clear();
			clearFormState();
			setPhase('streaming');

			// 构造请求：每轮新对话生成全新 runId，避免与未结束的旧 run 冲突
			currentRunIdRef.current = crypto.randomUUID();
			const skillInvocations = meta?.skillInvocations ?? [];
			// 去重（同技能只发一次）；全空时不带字段
			const uniqueSkills = skillInvocations.filter((s, i, arr) =>
				arr.findIndex((x) => x.skill_id === s.skill_id) === i,
			);
			const request: AguiRunRequest = {
				threadId: sessionId,
				runId: currentRunIdRef.current,
				messages: [{
					id: uid(),
					role: 'user',
					content: [{ type: 'text', text: wireText }],
				}],
				...(uniqueSkills.length > 0
					? { forwardedProps: { skill_invocations: uniqueSkills } }
					: {}),
			};
			await streamRun(request);
			settlePhaseAfterStream();
			// 本轮结束后立即补一次转录同步：若期间又有后台段落，尽快呈现
			if (pendingInterruptsRef.current.size === 0) {
				void syncTranscript();
			}
			// 会话状态/摘要已落库 → 广播给左侧会话树做增量刷新（树内防抖）
			notifySessionsChanged(agentId);
			return true;
		},
		[agentId, sessionId, setMsgsAndRef, clearFormState, streamRun, syncTranscript, cancelPending, syncPendingInterruptsFromBackend, settlePhaseAfterStream, appendUserMsg],
	);

	/**
	 * 发送一条用户消息。
	 *
	 * @param content 文本块 + 附件引用块
	 * @param meta 可选发送元数据：`skillInvocations` 是「/ 调用 skill」面板选中的
	 *   技能清单，随本条 run 的 forwardedProps.skill_invocations 发送（消息级生效：
	 *   只对携带该字段的本次 run 注入技能指令；历史消息里的 /标记 不重复触发，
	 *   裸「/xxx」文本不构造该字段——防伪造）。
	 * @returns true = 消息已被消费；false = 拒收（并发占用或竞态等待后仍忙），
	 *   排队路径凭它把消息塞回队列（2026-10-01「立即发送」静默吞消息修复）。
	 */
	const send = useCallback(
		async (
			content: Array<ContentBlock | FileRef>,
			meta?: { skillInvocations?: Array<{ skill_id: string; name: string }> },
		): Promise<boolean> => {
			if (!agentId || sendInFlightRef.current) return false;
			if (remoteRunningRef.current) return false;
			if (runningRef.current) {
				// RUN_FINISHED 已处理但流收尾（finally 清 runningRef）尚未提交的
				// 竞态窗口：排队消息「立即发送」/轮次结束自动放行会撞进来被静默
				// 丢弃（消息已从队列移除 = 永久丢失）。等当前流真正收尾（上限 3s）
				// 后重查，仍忙才拒收——拒收经返回值回传，调用方把消息塞回队列。
				const done = activeStreamDoneRef.current;
				if (done) {
					await Promise.race([
						done,
						new Promise<void>((resolve) => window.setTimeout(resolve, 3_000)),
					]);
				}
				if (runningRef.current || sendInFlightRef.current || remoteRunningRef.current) {
					return false;
				}
			}
			sendInFlightRef.current = true;
			try {
				return await sendAfterGuard(content, meta);
			} finally {
				sendInFlightRef.current = false;
			}
		},
		[agentId, sendAfterGuard],
	);

	// ---------- HITL 确认 / 拒绝 ----------
	/**
	 * 用户对工具确认卡片作出决定。
	 * - 同步：把对应 ToolCallBlock 标为 `submitted`（UI 立即反馈）。
	 * - 异步：以 `resume[]` 形式重发到同一 `(threadId, runId)`。
	 */
	const onUserConfirm = useCallback(
		async (
			toolCall: ToolCallBlock,
			confirm: boolean,
			replyId: string,
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
		__rules?: ToolCallBlock['suggested_rules'],
		) => {
			if (!agentId) return;
			const interruptId = aguiInterruptKey(replyId, toolCall.id);
			const intr = pendingInterruptsRef.current.get(interruptId);
			if (!intr) {
				// 没有挂起的中断，可能是 stale 回调，直接忽略。
				return;
			}
			pendingInterruptsRef.current.delete(interruptId);
			// 登记已答复的闸门 id：在 tool_result 落进转录前，拦截转录同步 /
			// 旧流收尾事件把同一闸门重新弹出（弹窗「关闭后又复活」）。
			// 内存 Set 刷新即清，只覆盖本页存续期。
			submittedFormToolCallIdsRef.current.add(toolCall.id);
			// 同步注销后端登记表条目（对齐 submitForm 路径，2026-10-06）。
			// 批准/拒绝后 tool_result 都要等 run 收尾才落转录，此前这段窗口内
			// 刷新会让 form-interrupts 仍返回本闸门，前端据此按「待答」重建卡片
			// （用户报障：拒绝后刷新，闸门重新渲染，反复必现）。按 toolCallId
			// 精确删除，不能用全会话 DELETE（同会话可能还有别的待答闸门）。
			// 失败不阻断：run 已在推进，登记表残留只影响刷新后的重建。
			if (agentId) {
				void platformApi
					.removeFormInterrupt(agentId, sessionId, toolCall.id)
					.catch(() => {});
			}
			updateToolBlock(toolCall.id, (b) => ({
				...b,
				// 'cancelled' 不在 SDK 的 ToolCallState 联合类型中，此处沿用本文件既有
				// 写法做类型收窄；UI 仅以 state === 'asking' 判断是否展示确认卡片，
				// 故拒绝时置为非 asking 即可正确收敛。
				state: (confirm ? 'finished' : 'cancelled') as ToolCallBlock['state'],
			}));

			// 决定 payload：批准时给 editedArgs 以原参数为完整替换；拒绝时仅设 approved=false。
			const payload: AguiResumeItem['payload'] = confirm
				? (() => {
					let parsed: Record<string, unknown> = {};
					try { parsed = JSON.parse(toolCall.input) as Record<string, unknown>; } catch { /* ignore */ }
					return { approved: true, editedArgs: parsed };
				})()
				: { approved: false };

			const resume: AguiResumeItem[] = [{
				interruptId,
				status: 'resolved',
				payload,
			}];

			setPhase('streaming');
			runErrorRef.current = false;
			// RUN_FINISHED(interrupt) 可能先于 SSE 连接关闭到达；等待当前流
			// 完整收尾，避免 resume 与仍持有 thread lock 的旧 run 重叠。
			if (runningRef.current) {
				await activeStreamDoneRef.current;
			}
			await streamRun({
				threadId: sessionId,
				runId: currentRunIdRef.current,
				messages: [],
				resume,
			});
			settlePhaseAfterStream();
		},
		[agentId, sessionId, updateToolBlock, streamRun, settlePhaseAfterStream],
	);

	// ---------- 中断当前轮（后端 interrupt + 本地断流，2026-09-22 改版） ----------
	/**
	 * 停止按钮入口。此前只断本地 SSE——框架不因客户端断连取消 run，agent 会在
	 * 后台把 run 跑完（持续烧 token，线程锁持有到自然结束，期间再发消息撞
	 * "already has an active run"）。现在改为：
	 * 1. 调后端 `POST /agents/{id}/sessions/{sid}/interrupt` 真正停掉在跑 run
	 *    （幂等：HITL挂起等无在跑 run 的场景是静默 no-op；失败不阻塞断流，
	 *    残留 run 由 RunSilenceDetector / HitlTimeoutReaper 兜底收敛）；
	 * 2. 断开本地 SSE；
	 * 3. HITL 挂起态（phase='interrupting'，流已结束、等表单/闸门）没有可断的
	 *    流，必须显式回 idle——否则停止按钮「点了没反应」。挂起的 open
	 *    interrupts 由后续 send 的前置对账（sync + cancelPending）解除。
	 *
	 * <p><b>幂等（2026-10-09）</b>：整段包在 {@link stopInFlightRef} 闸门内。
	 * 此前无任何在途保护，而停止按钮在 {@code streaming} 态点击后 phase 仍是
	 * {@code streaming}、按钮不变灰 ⇒ 用户看到「没反应」会继续连点，每个点击
	 * 都发一个独立 interrupt 请求（后端每次都跑一遍 dispose+等待收敛）。
	 * 已在途时直接返回，让界面进入 {@code stopping} 态等待本次结果。</p>
	 *
	 * <p><b>phase 归位</b>：streaming 态不再原地不动——原实现只在
	 * {@code interrupting}（挂起）与 {@code remoteRunning} 两种情形收敛 phase，
	 * 本地 SSE 在跑的情形点停止后 {@code phase} 保持 {@code streaming}，
	 * 这正是「按钮不变、看不出点没点上」的来源。改为统一回 {@code idle}
	 * （真实 run 已由 interrupt 停掉，本地流也已断，无需等 SSE 收尾）。</p>
	 */
	const abort = useCallback(() => {
		// 连点闸门：同一次停止请求在途时，后续点击一律忽略。
		if (stopInFlightRef.current) return;
		stopInFlightRef.current = true;
		setStopping(true);
		// 主动停止标记：先于 interrupt 请求置位——后端掐停 run 后 SSE 流的
		// 各种收尾形态（本地 AbortError / 无 RUN_FINISHED 的正常流关闭 /
		// RUN_ERROR）都会被分流到「已停止」中性提示，不再误报「运行出错」。
		userStopRequestedRef.current = true;
		// 本地断流与后台跟随态复位：不依赖后端响应，点下去立刻生效。
		abortControllerRef.current?.abort();
		if (remoteRunningRef.current) {
			remoteRunningRef.current = false;
			setRemoteRunning(false);
		}
		// 立即回 idle：按钮从「停止」翻回「发送」，用户能直观看到点击已生效
		//（不必等后端往返，也避免在停止态上继续连点）。挂起的 open interrupts
		// 由后续 send 的前置对账解除。
		setPhase('idle');
		if (!agentId || !sessionId) {
			stopInFlightRef.current = false;
			setStopping(false);
			return;
		}
		sessionApi.interrupt(sessionId, agentId)
			.then((res) => {
				// interrupted=false = 后端本无在跑 run（幂等 no-op）。此处不必再复位
				// phase（上面已在点击瞬间回 idle），仅作诊断留痕：后端认为没有在跑
				// run，说明这次停止要么撞上残留 busy 态、要么 run 刚自然结束。
				if (res?.interrupted === false && !runningRef.current) {
					remoteRunningRef.current = false;
					setRemoteRunning(false);
				}
			})
			.catch(() => {
				// 后端中断失败仅影响后台残留，前端体验优先
			})
			.finally(() => {
				stopInFlightRef.current = false;
				setStopping(false);
			});
	}, [agentId, sessionId]);

	/**
	 * 强制结束当前轮次（排队消息「立即发送」用，2026-09-22）：
	 * 中断在途流并强制回 idle。HITL 挂起（phase='interrupting'）时 abort 对已结束
	 * 的流是空转、phase 永远不会自行回 idle，排队消息会永久卡住——abort 现已
	 * 内置挂起态回 idle；挂起的 open interrupts 由后续 send 的 pending-interrupt
	 * 对账解除（send 前置会 syncPendingInterruptsFromBackend + cancelPending）。
	 */
	const forceFinishTurn = useCallback(() => {
		abort();
		setPhase('idle');
	}, [abort]);

	// ---------- 表单提交（流内 / 欢迎） ----------

	// M11: 无有效中断时，把表单答案当 user message 触发新 run（agent 按字段名继续）。
	// 供 submitForm 两个场景复用：无中断记录 / resume 因后端重启失效。
	const submitFormAsUserMessage = useCallback(
		async (block: PlatformFormBlock, values: Record<string, unknown>) => {
			// 兜底消息路径同样要求线程无 open interrupts：若本地仍持有（目标表单没
			// 登记上、但别的闸门/确认还开着），纯 messages run 会被后端按
			// "unresolved interrupts" 契约拒绝——先整体 cancel 解锁线程再发消息。
			if (pendingInterruptsRef.current.size > 0) {
				await cancelPending();
			}
			const answerText = formatFormSubmissionMessage(block, values);
			const userMsgObj = formSubmissionMsg(block, values, answerText);
			appendUserMsg(userMsgObj);
			submittedFormToolCallIdsRef.current.add(block.id);
			updateToolBlock(block.id, (b) => ({
				...b,
				state: 'finished' as ToolCallBlock['state'],
			}));
			clearFormState();
			setSubmittingForm(true);
			setPhase('streaming');
			runErrorRef.current = false;
			runningRef.current = true;
			try {
				currentRunIdRef.current = crypto.randomUUID();
				await streamRun({
					threadId: sessionId,
					runId: currentRunIdRef.current,
					messages: [{
						id: uid(),
						role: 'user',
						content: [{ type: 'text', text: answerText }],
					}],
				});
				settlePhaseAfterStream();
			} catch (err) {
				setError(err as Error);
				setPhase('idle');
			} finally {
				setSubmittingForm(false);
				runningRef.current = false;
			}
		},
		[sessionId, clearFormState, setSubmittingForm, streamRun, updateToolBlock, cancelPending, settlePhaseAfterStream, appendUserMsg],
	);

	const submitForm = useCallback(
		async (values: Record<string, unknown>) => {
			const target = formRef.current;
			if (!target || !agentId || submittingForm) return;
			if (!target.id) {
				setError(new Error('formId missing on submit'));
				return;
			}

			// 即时反馈（2026-09-19）：进入 submitting 态必须发生在任何 await 之前。
			// 此前它排在「等旧流收尾 + 后端登记表对齐」两个 await 之后，旧 run 收尾慢
			// 时（如 agent_send 60s 超时转后台、SSE 延迟关闭）提交按钮几十秒无反应、
			// 弹窗迟迟不关，用户会以为没点上而重复提交。失败路径在下方各 return 前复位。
			setSubmittingForm(true);

			// 欢迎表单：作为一条用户消息触发新 run（无需 resume）。
			if (target.kind === 'welcome') {
				if (!target.block) {
					setError(new Error('welcome form block missing on submit'));
					setSubmittingForm(false);
					return;
				}
				const answerText = formatFormSubmissionMessage(target.block, values);
				const userMsgObj = formSubmissionMsg(target.block, values, answerText);
				appendUserMsg(userMsgObj);
				clearFormState();
				setSubmittingForm(true);
				setPhase('streaming');
				runErrorRef.current = false;
				runningRef.current = true;

				try {
					currentRunIdRef.current = crypto.randomUUID();
					const request: AguiRunRequest = {
						threadId: sessionId,
						runId: currentRunIdRef.current,
						messages: [{
							id: uid(),
							role: 'user',
							content: [{ type: 'text', text: answerText }],
						}],
					};
					await streamRun(request);
					settlePhaseAfterStream();
				} catch (err) {
					setError(err as Error);
					setPhase('idle');
				} finally {
					setSubmittingForm(false);
					runningRef.current = false;
				}
				return;
			}

			// 流内表单：通过 resume[] 把表单值作为 payload 回传。
		// interruptId 优先用记录的完整 id（M11 恢复场景），否则按
		// (replyId, toolCallId) 拼串（实时场景）。
		// ① 纯本地解析（零等待）：wakeup 闸门场景 activatePendingTranscriptForm 已把
		//    后端登记写入本地 ref，通常必命中；仅本地查不到时才花一次网络往返与
		//    后端登记表对齐。此前「等旧流收尾 + 无条件对齐」都排在弹窗关闭之前，
		//    旧 run 收尾慢时表现为「点了提交没反应、弹窗迟迟不关」（2026-09-19 实测）。
		const interruptId =
			target.interruptId ?? aguiInterruptKey(target.replyId ?? '', target.id);
		const lookupIntr = () =>
			pendingInterruptsRef.current.get(interruptId) ??
			// 兜底（2026-09-13 实测）：表单恢复/重渲染竞态下 target.interruptId 可能
			// 缺失或指向已被消费的旧中断（如 wakeup 闸门被 cancel-resume 消费后重
			// 渲染），而 ref（已与后端登记表对账）里持有同一 toolCallId 的活中断。
			// 按工具调用 ID 匹配，命中则用 ref 里登记的完整 interruptId 走标准
			// resume，避免误降级为「user-message 新 run」——后者会被 AG-UI 契约
			// 以 "unresolved interrupts" 拒绝（线程上仍有 open interrupt）。
			(target.id
				? [...pendingInterruptsRef.current.entries()].find(
						([, v]) => (v.toolCallId ?? v.id.split(':').pop() ?? '') === target.id,
					)?.[1]
				: undefined);
		let intr = lookupIntr();
		if (!intr) {
			await syncPendingInterruptsFromBackend();
			intr = lookupIntr();
		}
			if (!intr) {
				// M11: 无待回复中断记录（刷新后无登记表条目 / 后端重启清空）——
				// resume 路径不可用。降级为「把表单答案作为 user message 触发新
				// run」：与 welcome 路径同形，agent 端按 prompt 识别字段后推进
				// （后端已重启时 AG-UI 不再锁会话，此路径可成功）。
				if (!target.block) {
					setError(new Error('stream form block missing on submit'));
					setSubmittingForm(false);
					return;
				}
				await submitFormAsUserMessage(target.block, values);
				return;
			}
			// resume 一律用 ref 里登记的完整 interruptId：兜底命中时 target.interruptId
			// 可能是缺失/陈旧值，而 intr.id 是后端登记的活中断 id（与框架契约一致）。
			const resumeInterruptId = intr.id || interruptId;
			pendingInterruptsRef.current.delete(resumeInterruptId);
			// 登记已提交的表单 id：在 tool_result 落进转录前，拦截转录同步 / 旧流
			// 收尾事件把同一闸门重新弹出（弹窗「关闭后又复活」）。
submittedFormToolCallIdsRef.current.add(target.id);
		// 同步注销后端登记表条目（2026-10-06）。内存 Set 刷新即清，撑不住跨刷新：
		// 提交后 tool_result / 提交 user 消息都要等 run 收尾才落转录，此前这段
		// 窗口内刷新会让 form-interrupts 仍返回本闸门，前端据此按「待答」重建
		// FormCard（用户截图：刚答完的闸门又弹一遍）。这里按 toolCallId 精确删除，
		// 不能用全会话 DELETE（同会话可能还有别的待答闸门）。
		// 失败不阻断提交：登记表残留只影响刷新后的表单重建，run 已在推进。
		void platformApi
			.removeFormInterrupt(agentId, sessionId, target.id)
			.catch(() => {});
		updateToolBlock(target.id, (b) => ({ ...b, state: 'finished' as ToolCallBlock['state'] }));
			// 同一 reply 里 agent 可能并发/重复调用多个 ui_form_advanced（闸门实测：
			// 一条消息同时开 2 个同内容表单）→ AG-UI 线程同时挂多个 open interrupts，
			// resume[] 必须与 open 集合完全一致，否则后端拒绝
			// （"Thread has unresolved interrupts; RunAgentInput.resume must address
			// all of them"）。语义：一次「用户决定」= 同时答复所有同批打开的表单
			// （它们是同一闸门的多份拷贝），共享同一份 values。
			const siblingResumes: AguiResumeItem[] = [];
			if (target.block) {
				const targetSig = formSignature(target.block.pages);
				for (const [openId, openIntr] of [...pendingInterruptsRef.current.entries()]) {
					if (openId === interruptId) continue;
					const openToolCallId = openIntr.toolCallId
						?? (openIntr.id.split(':').pop() || '');
					const siblingBlock = msgsRef.current
						.flatMap((m) => (m.role === 'assistant' ? m.content : []))
						.find((b): b is ToolCallBlock =>
							b.type === 'tool_call' && b.id === openToolCallId);
					// 仅当与可见表单「内容同构」（同一闸门的多份拷贝）才共享本次
					// 决定，避免把答案误投给内容不同的另一张并发表单。
					if (!siblingBlock || !isStructuredFormTool(siblingBlock.name)) continue;
					let siblingSig: string;
					try {
						const parsed = JSON.parse(siblingBlock.input || '{}') as Record<string, unknown>;
						siblingSig = formSignature(parsed['pages']);
					} catch {
						continue;
					}
					if (siblingSig !== targetSig) continue;
					pendingInterruptsRef.current.delete(openId);
					submittedFormToolCallIdsRef.current.add(openToolCallId);
					updateToolBlock(openToolCallId, (b) => ({
						...b,
						state: 'finished' as ToolCallBlock['state'],
					}));
					siblingResumes.push({
						interruptId: openId,
						status: 'resolved',
						payload: { output: JSON.stringify(values) },
					});
				}
			}
			// ② UI 先行：到这里为止全是本地 state 操作（毫秒级）——表单卡立即关闭、
			//    按钮立即进入 submitting 态。旧流收尾等待与 resume 网络往返都挪到
			//    弹窗关闭之后进行，不再阻塞用户可见反馈（2026-09-19 实测优化）。
			clearFormState();
			setSubmittingForm(true);
			setPhase('streaming');
			runErrorRef.current = false;
			try {
				// RUN_FINISHED(interrupt) 可能先于 SSE 连接关闭到达；等待当前流
				// 完整收尾，避免 resume 与仍持有 thread lock 的旧 run 重叠。
				if (runningRef.current) {
					await activeStreamDoneRef.current;
				}
				runningRef.current = true;
				await streamRun({
					threadId: sessionId,
					runId: currentRunIdRef.current,
					messages: [],
					resume: [{
						interruptId: resumeInterruptId,
						status: 'resolved',
						payload: {
							// 外部执行（external_execution）类中断只传 output，
							// 不加 approved——approved 是权限确认（permission_confirm）语义，
							// 同时发送会让 AG-UI 框架误判为权限确认而忽略 output，
							// 导致表单数据无法回传给智能体。
							output: JSON.stringify(values),
						},
					}, ...siblingResumes],
				});
				// resume 成功（RUN_FINISHED success 会由 handler 清登记表）
				settlePhaseAfterStream();
			} catch (err) {
				// M11: 后端重启后框架 pending 清空，resume 报
				// "does not match any open interrupt"——降级 user-message 新 run。
				const msg = (err as Error | null)?.message ?? '';
				if (/does not match any open interrupt|unresolved interrupts/i.test(msg)) {
					if (target.block) {
						await submitFormAsUserMessage(target.block, values);
						return;
					}
				}
				setError(err as Error);
				setPhase('idle');
			} finally {
				setSubmittingForm(false);
				runningRef.current = false;
			}
		},
		[agentId, sessionId, clearFormState, submittingForm, streamRun, updateToolBlock, submitFormAsUserMessage, syncPendingInterruptsFromBackend, settlePhaseAfterStream, appendUserMsg],
	);

	// ---------- 其他辅助函数 ----------
	const newSession = useCallback(() => {
		// 先作废在飞的旧 run：abort 断流 + 递增代际让已入队事件被丢弃，
		// 否则旧会话的流会把内容写进刚创建的新会话。
		abortControllerRef.current?.abort();
		epochRef.current += 1;
		// 思考流归组表同 reset：旧会话的映射对新会话全是悬空引用。
		reasoningBlocksRef.current.clear();
		runningRef.current = false;
		remoteRunningRef.current = false;
		setRemoteRunning(false);
		setSessionId(createSessionId());
		currentRunIdRef.current = crypto.randomUUID();
		msgsRef.current = [];
		setMsgs([]);
		setPhase('idle');
		setError(null);
		setStoppedNotice(false);
		pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
		seenFormToolCallIdsRef.current.clear();
		clearFormState();
		void refreshSessions();
	}, [clearFormState, refreshSessions]);

	const switchSession = useCallback(
		(next: string) => {
		if (next === sessionId) return;
		// 同 newSession：切会话前先终止旧 run 并递增代际，避免旧流写脏
		// 目标会话（切换后 restoreTranscript 会拉取正确的历史）。
		abortControllerRef.current?.abort();
		epochRef.current += 1;
		// 思考流归组表同 reset：旧会话的映射对新会话全是悬空引用。
		reasoningBlocksRef.current.clear();
		runningRef.current = false;
		remoteRunningRef.current = false;
		setRemoteRunning(false);
		setSessionId(next);
		currentRunIdRef.current = crypto.randomUUID();
			msgsRef.current = [];
			setMsgs([]);
			setPhase('idle');
			setError(null);
		setStoppedNotice(false);
			pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
		seenFormToolCallIdsRef.current.clear();
			clearFormState();
			syncFailStreakRef.current = 0;
			nextSyncAtRef.current = 0;
		},
		[clearFormState, sessionId],
	);

	// URL 驱动的会话切换（删除当前会话后跳新会话、浏览器前进 / 后退）必须走
	// switchSession 而不是裸 setSessionId：只有它会上 abort + 递增代际 + 清空
	// 消息 / 表单，旧会话（含已删除会话）的在飞 AG-UI 流才不会把尾包事件写进
	// 切换后的会话；新会话历史由 restoreTranscript 在 sessionId 变化后拉取。
	// 首挂载时 sessionId 已按 initialSessionId 初始化，等值守卫直接跳过。
	useEffect(() => {
		if (initialSessionId) switchSession(initialSessionId);
	}, [initialSessionId, switchSession]);

	/**
	 * 用户点表单卡片上的「取消」——**纯本地关弹窗，不构成答复**。
	 *
	 * <p>⚠️ 与「提交」是两种不同行为，必须分开处理：提交会发 resume 让 agent 按
	 * 答案推进；取消只是用户不想现在答，agent 的挂起中断**原样保留**、等下次
	 * 再问。因此这里**不发 resume**（发了等于伪造答复），但**必须注销后端
	 * form-interrupts 登记表 + 登记本地已答复 id**——否则跨刷新必然重现：
	 * {@code submittedFormToolCallIdsRef} 是内存 Set 刷新即清，登记表条目还在，
	 * 刷新后 {@code activatePendingTranscriptForm} 查得该闸门 ⇒ 按「待答」重建
	 * FormCard（用户报障：主动取消闸门后刷新，闸门又渲染出来，反复必现）。</p>
	 *
	 * <p>与 {@code submitForm} / {@code onUserConfirm} 的差别仅在于「是否发
	 * resume」，注销与登记三件事完全一致，故抽成本函数复用，避免再漏。</p>
	 */
	const dismissForm = useCallback(() => {
		const cur = formRef.current;
		const toolCallId = cur?.id ?? formId;
		clearFormState();
		if (!toolCallId) return;
		// 登记表条目注销：按 toolCallId 精确删除，不用全会话 DELETE（同会话可能
		// 还有别的待答闸门）。失败不阻断：本地已关闭，残留只影响刷新后的重建。
		if (agentId) {
			void platformApi
				.removeFormInterrupt(agentId, sessionId, toolCallId)
				.catch(() => {});
		}
	}, [clearFormState, formId, agentId, sessionId]);

	const clearSession = useCallback(async () => {
		if (!agentId) return;
		try {
			await platformApi.clearSession(agentId, sessionId);
			currentRunIdRef.current = crypto.randomUUID();
			remoteRunningRef.current = false;
			setRemoteRunning(false);
			msgsRef.current = [];
			setMsgs([]);
			setPhase('idle');
			setError(null);
		setStoppedNotice(false);
			pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
		seenFormToolCallIdsRef.current.clear();
			void refreshSessions();
		} catch (err) {
			setError(err as Error);
		}
	}, [agentId, sessionId, refreshSessions]);

	const recoverSession = useCallback(async () => {
		if (!agentId || runningRef.current) return;
		try {
			abortControllerRef.current?.abort();
				epochRef.current += 1;
				// 思考流归组表同 reset：旧会话的映射对本会话重放全是悬空引用。
				reasoningBlocksRef.current.clear();
			remoteRunningRef.current = false;
			setRemoteRunning(false);
			await platformApi.recoverSession(agentId, sessionId);
			currentRunIdRef.current = crypto.randomUUID();
			setPhase('idle');
			setError(null);
		setStoppedNotice(false);
			setHitlStuck(false);
			pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
		seenFormToolCallIdsRef.current.clear();
			clearFormState();
			void refreshSessions();
		} catch (err) {
			setError(err as Error);
		}
	}, [agentId, sessionId, refreshSessions, clearFormState]);

	// hitlStuck 低频轮询：服务端检测「无法应答的权限确认残留」（后台子任务 ASK 卡死，
	// resume 送达不了，用户无入口）。仅空闲时拉，30s 一次；run 期间的中断可正常应答。
	useEffect(() => {
		if (!agentId || !sessionId) return;
		let cancelled = false;
		const tick = async () => {
			if (runningRef.current) return;
			// 会话存在性由后端会话列表确认：懒创建会话（首个 run 前无归属记录）
			// progress 必然 404，存在性未知（列表未加载完）时结果也不可信——都先跳过，
			// sessionExists 变 true 后本 effect 会重建并进入正常轮询。
			if (sessionExists !== true) return;
			try {
				const p = await platformApi.sessionProgress(agentId, sessionId);
				if (!cancelled) setHitlStuck(!!p?.hitlStuck);
			} catch {
				// progress 不可达不打断聊天主流程；下个周期重试
			}
		};
		void tick();
		const timer = setInterval(tick, 30_000);
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	}, [agentId, sessionId, sessionExists]);

	// ---------- busy 态对账看门狗：后端已无在跑 run 时强制收敛（2026-10-01） ----------
	// 停止按钮不恢复的系统性修复：phase 停留 busy（streaming/interrupting/后台
	// 跟随）但服务端 run 已消失的残留态（僵尸流、HITL 中断丢失、上报失败等），
	// 此前没有任何机制能把它拉回 idle——停止按钮永久卡死、输入框禁用，只能刷新。
	// 每 5s 探测 run-status，连续 2 次确认无 run 才动手（避免与 run 启动竞态）；
	// 探测失败不计入（网络抖动 ≠ run 已死）。
	useEffect(() => {
		if (!agentId || !sessionId) return;
		const busy = phase === 'streaming' || phase === 'interrupting' || remoteRunning;
		if (!busy) return;
		let cancelled = false;
		let idleStreak = 0;
		const tick = async () => {
			if (cancelled) return;
			try {
				const st = await platformApi.sessionRunStatus(agentId, sessionId);
				if (cancelled) return;
				if (st?.running) {
					idleStreak = 0;
					return;
				}
				idleStreak += 1;
				if (idleStreak < 2) return;
				// 后台跟随态：run 已结束 → 走与 watchRemoteRun 相同的收尾
				if (remoteRunningRef.current) {
					exitRemoteRun();
					await syncTranscript();
					if (cancelled) return;
					setPhase('idle');
					void refreshSessions();
					notifySessionsChanged(agentId);
					return;
				}
				if (phase === 'streaming') {
					// 本地流的服务端 run 已消失（僵尸流）：按主动停止语义收尾，
					// 流的 catch 分支凭 userStopRequestedRef 落中性提示不报错。
					userStopRequestedRef.current = true;
					abortControllerRef.current?.abort();
					if (cancelled) return;
					setPhase('idle');
					void syncTranscript();
					return;
				}
				// phase === 'interrupting'：HITL 挂起本来就没有在跑 run，只有
				// 本地已无挂起中断、无待提交表单时才是残留态。先与后端登记表
				// 对账（内含超 30s 陈旧条目修剪），再判定。
				await syncPendingInterruptsFromBackend();
				if (cancelled) return;
				if (pendingInterruptsRef.current.size === 0 && !formRef.current) {
					setPhase('idle');
				}
			} catch {
				// 探测失败（瞬时网络异常等）：不算「无 run」，下一 tick 重试
			}
		};
		void tick();
		const timer = window.setInterval(tick, 5_000);
		return () => {
			cancelled = true;
			window.clearInterval(timer);
		};
	}, [phase, remoteRunning, agentId, sessionId, exitRemoteRun, syncTranscript, refreshSessions, syncPendingInterruptsFromBackend]);

	useEffect(() => {
		return () => {
			abortControllerRef.current?.abort();
		};
	}, []);

	return {
		sessionId,
		sessions,
		sessionExists,
		msgs,
		loading,
		/** 导航条锚点：整个会话的用户轮次索引（与加载窗口解耦）。 */
		navAnchors,
		/** 服务端还有更早的未加载历史（向上翻页）。 */
		hasOlder,
		loadingOlder,
		/** 加载更早的历史（滚动到已加载区顶部时触发）。 */
		loadOlder,
		phase,
		/** 停止请求在途：停止按钮据此禁用并显示「停止中...」，防连点重复提交。 */
		stopping,
		error,
		/** 主动停止完成的中性提示（区别于 error 红色横幅）：「会话已停止」。 */
		stoppedNotice,
		hitlStuck,
		/** 后台跟随态：本地 SSE 已断但服务端 run 仍在跑（spinner/禁用输入由 phase='streaming' 承载）。 */
		remoteRunning,
		send,
		onUserConfirm,
		abort,
		interrupt: abort,
		forceFinishTurn,
		cancelPending,
		newSession,
		switchSession,
		clearSession,
		recoverSession,
		form,
		formKind,
		submittingForm,
		submitForm,
		showWelcomeForm,
		dismissForm,
	};
}
