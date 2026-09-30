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
	ThinkingBlock,
	ToolCallBlock,
	ToolResultBlock,
	ToolResultState,
} from '@agentscope-ai/agentscope/message';
import { useCallback, useEffect, useRef, useState } from 'react';

import { aguiApi, parseAguiStream, type AguiResumeItem, type AguiRunRequest } from '@/api/agui';
import type { ChatModelConfig } from '@/api';
import {
	type AguiInterrupt,
	type AguiRunFinishedOutcome,
	aguiInterruptKey,
	readInterruptToolInput,
} from '@/api/agui-types';
import { platformApi } from '@/api/platform';
import type { PlatformFormBlock, PlatformSession } from '@/api/platform';
import { composeUserText, type FileRef } from '@/components/chat/attachments';
import {
	mergeTranscript,
	NOTIFY_HEALTHY_SYNC_INTERVAL_MS,
	TRANSCRIPT_SYNC_INTERVAL_MS,
} from '@/hooks/transcriptSync';
import { isNotifyStreamConnected, subscribeSessionActivity } from '@/hooks/useNotifyStream';
import type { ReplyPhase } from '@/hooks/useMessages';
import { notifySessionsChanged } from '@/lib/chat-nav';
import { createSessionId } from '@/lib/session-id';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/**
 * ui_form 表单值共享存储：UiFormRenderer 写入，onUserConfirm 提交时读取。
 * 仍保留旧式 entrypoint 供 tool-renderer 复用。
 */
export const uiFormStore = new Map<string, Record<string, unknown>>();

const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();

function textBlock(text: string, id?: string, created_at?: string): TextBlock {
	return { type: 'text', text, id: id ?? uid(), created_at: created_at ?? now() };
}

function thinkingBlock(text: string): ThinkingBlock {
	return { type: 'thinking', thinking: text, id: uid(), created_at: now() };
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
	return {
		id: uid(),
		name: 'user',
		role: 'user',
		content: [textBlock(text)],
		metadata: {},
		created_at: now(),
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
 */
export interface PlatformChatOptions {
	getModelSelection?: () => ChatModelConfig | null;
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
	const [phase, setPhase] = useState<ReplyPhase>('idle');
	const [error, setError] = useState<Error | null>(null);
	/**
	 * 服务端检测的「无法应答的权限确认残留」（progress.hitlStuck）：后台子任务的
	 * ASKING 卡片浮到前端但 resume 送达不了，用户无任何入口解卡。轮询 progress
	 * 发现后显示"恢复会话"横幅（调 recover 端点清除残留）。
	 */
	const [hitlStuck, setHitlStuck] = useState(false);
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
	useEffect(() => {
		getModelSelectionRef.current = options?.getModelSelection;
	}, [options]);

	// 状态 refs
	const currentReplyRef = useRef<Msg | null>(null);
	const msgsRef = useRef<Msg[]>([]);
	const toolArgDeltasRef = useRef<Record<string, string>>({});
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
	 * 待回复的中断列表：来自 `RUN_FINISHED.outcome.interrupts[]`，
	 * 用 `interruptId`（= `${replyId}:${toolCallId}`）做 key。
	 * 用户逐个答复（批准 / 拒绝 / 取消），全部清理后由下一次
	 * `RUN_FINISHED(outcome:success)` 收尾。
	 */
	const pendingInterruptsRef = useRef<Map<string, AguiInterrupt>>(new Map());

	// 已提交表单的 toolCallId 登记（会话级）：提交成功发起后、其 tool_result 尚未
	// 落进转录的窗口期内，拦截转录同步 / 旧流收尾事件把同一张表单重新弹出
	// （2026-09-19 实测：提交后弹窗关闭又复活，用户以为要重复提交）。
	// 切会话 / 清空会话 / 恢复会话时随 pendingInterruptsRef 一并清空。
	const submittedFormToolCallIdsRef = useRef<Set<string>>(new Set());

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
		setSessionsLoaded(false);
		try {
			setSessions(await platformApi.sessions(agentId));
		} catch {
			// 会话列表失败不阻塞聊天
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
			try {
				const recorded = await platformApi.listFormInterrupts(agentId!, sessionId);
				const rec = recorded.find((r) => r.toolCallId === pendingForm.id);
				if (rec?.interruptId) {
					resolvedInterruptId = rec.interruptId;
					if (rec.toolInput) {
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
					pendingInterruptsRef.current.set(rec.interruptId, {
						id: rec.interruptId,
						reason: 'tool_call',
						toolCallId: rec.toolCallId,
						metadata: rec.replyId ? { replyId: rec.replyId } : undefined,
					});
				}
			} catch {
				// 登记表不可用（旧后端 / 网络失败）：仅影响 resume，不阻塞表单展示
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
				clearFormState();
			}
		},
		[clearFormState],
	);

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
		const task = (async () => {
			try {
				const t = await platformApi.transcript(agentId, sessionId);
				// 会话代际已推进（切走 / 新建 / 恢复）→ 本次恢复整体作废，避免
				// 旧会话的转录在恢复完成前发生切换时写进新会话（与 streamRun
				// 的事件丢弃同一契约）。仅本地为空时落地还不够：switchSession
				// 恰好清空了 msgsRef，旧快照会乘虚而入。
				if (requestEpoch !== epochRef.current) return;
				const next = t?.messages?.length
					? mergeTranscript([], t.messages, { restore: true }).msgs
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
	}, [agentId, sessionId, setMsgsAndRef, refreshSessions, activatePendingTranscriptForm]);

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
	const syncTranscript = useCallback(async () => {
		if (!agentId || syncInFlightRef.current) return;
		// 空会话（欢迎表单场景等）不拉取，避免无谓请求
		if (msgsRef.current.length === 0) return;
		syncInFlightRef.current = true;
		try {
			const t = await platformApi.transcript(agentId, sessionId);
			if (!t?.messages?.length) return;
			const { msgs: next, changed } = mergeTranscript(msgsRef.current, t.messages);
			if (changed) {
				setMsgsAndRef(next);
				void refreshSessions();
				// 后端可能已把打开中的表单消费掉（超时取消/别处提交），同步关卡片
				closeFormIfConsumed(next);
				// 后台续跑可能在 idle 期间推进到 HITL 闸门（ui_form_advanced）——
				// 只追加文本/工具行还不够，要把 FormCard 弹出（或命中 form-interrupts
				// 登记表恢复可 resume 的表单），否则主编无法放行。
				void activatePendingTranscriptForm(next);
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
	}, [agentId, sessionId, setMsgsAndRef, refreshSessions, activatePendingTranscriptForm, closeFormIfConsumed]);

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
			if (pendingInterruptsRef.current.size > 0) return;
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
			void syncTranscript();
		}, TRANSCRIPT_SYNC_INTERVAL_MS);
		return () => window.clearInterval(timer);
	}, [agentId, syncTranscript]);

	// 实时通知（主路径）：服务端自发 run（wakeup 续跑 / 定时汇报 / 后台闸门挂起）
	// 结束时，后端经 user 级通知流推送游标信号——立即同步一次，替代「等下一个
	// 轮询窗口」。信号不带内容，数据仍由 transcript 拉取 + mergeTranscript 去重。
	// 守卫与轮询完全一致：run 活跃（自己的 SSE 在直播）、有未决中断、会话代际
	// 已推进时不同步。
	const syncOnNotifyRef = useRef<() => void>(() => {});
	useEffect(() => {
		syncOnNotifyRef.current = () => {
			if (runningRef.current) return;
			if (pendingInterruptsRef.current.size > 0) return;
			if (Date.now() < nextSyncAtRef.current) return;
			void syncTranscript();
		};
	}, [syncTranscript]);
	useEffect(() => {
		if (!agentId) return;
		return subscribeSessionActivity(() => {
			if (document.visibilityState !== 'visible') return;
			syncOnNotifyRef.current();
		});
	}, [agentId]);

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
			copy.push({
				id: currentReplyRef.current?.id || uid(),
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

	// ---------- HITL 中断处理 ----------
	/**
	 * 把 AG-UI v2 `outcome.interrupts[]` 落到本地状态：
	 *   - `toolName === 'ui_form_advanced'` 或 `ui_gate` 的中断进入 FormCard；
	 *   - 其余进入 ConfirmCard（`state: 'asking'`）。
	 */
	const applyInterrupts = useCallback((interrupts: AguiInterrupt[]) => {
		for (const intr of interrupts) {
			pendingInterruptsRef.current.set(intr.id, intr);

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

	// ---------- 核心事件处理器（AG-UI v2 标准事件） ----------
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const handleAgentEvent = useCallback((event: any) => {
		const type = event.type;

		// ---------- 文本消息 ----------
		if (type === 'TEXT_MESSAGE_START') {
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
			const msg = msgsRef.current.find((m) => m.id === messageId);
			if (msg) msg.finished_at = now();
			// 不在这里清 phase —— 后续的 TOOL_CALL_* / RUN_FINISHED 还会再切换。
			setMsgsAndRef(msgsRef.current);
			return;
		}

		// ---------- 思考块（可选） ----------
		if (type === 'REASONING_MESSAGE_START' || type === 'THINKING_BLOCK_START') {
			appendBlock(thinkingBlock(''));
			return;
		}
		if (type === 'REASONING_MESSAGE_CONTENT' || type === 'THINKING_BLOCK_DELTA') {
			// 简化：最后一条块若是 thinking，就 append；否则新开一个。
			// 不可变更新（2026-09-17）：配合 ASMessageBubble 的 React.memo。
			const copy = [...msgsRef.current];
			const lastMsg = copy[copy.length - 1];
			if (lastMsg?.role === 'assistant') {
				const last = lastMsg.content[lastMsg.content.length - 1];
				const delta = event.delta ?? '';
				const nextContent =
					last?.type === 'thinking'
						? [
								...lastMsg.content.slice(0, -1),
								{ ...(last as ThinkingBlock), thinking: (last as ThinkingBlock).thinking + delta },
							]
						: [...lastMsg.content, thinkingBlock(delta)];
				copy[copy.length - 1] = { ...lastMsg, content: nextContent };
				setMsgsAndRef(copy);
			}
			return;
		}
		if (type === 'REASONING_MESSAGE_END' || type === 'THINKING_BLOCK_END') {
			// 收尾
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
			if (toolCallId && toolCallName) {
				appendBlock(toolResultBlock(
					toolCallId,
					toolCallName,
					resultText,
					state === 'ERROR' ? 'error' : 'success',
				));
				// AgentScope 2.0.2 may expose external UI tools as a RUNNING
				// tool result without emitting RUN_FINISHED(interrupt). Build the
				// form directly so ui_gate is still actionable in the chat.
				if (
					state === 'RUNNING' &&
					isStructuredFormTool(toolCallName) &&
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
				applyInterrupts(outcome.interrupts);
				return;
			}

			// 成功 / 缺省 outcome：收尾当前未结束的回复。
			const lastMsg = msgsRef.current[msgsRef.current.length - 1];
			if (lastMsg?.role === 'assistant' && !lastMsg.finished_at) {
				lastMsg.finished_at = now();
				setMsgsAndRef(msgsRef.current);
			}
			// 若本轮出现过 RUN_ERROR（agent 暂停但未携带 interrupts），
			// RUN_FINISHED(success) 不应清 pendingInterruptsRef——
			// 否则 ConfirmCard 会被悄悄移除。
			if (!runErrorRef.current) {
				pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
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
			// 优先检查是否携带 outcome.interrupts[]（HITL 中断）。
			// 某些 starter 在 agent 暂停时先发 RUN_ERROR 再发 RUN_FINISHED，
			// 若直接清 pendingInterruptsRef 会导致后续 RUN_FINISHED 的
			// applyInterrupts 失效，ConfirmCard 消失。
			const outcome: AguiRunFinishedOutcome | undefined = event.outcome;
			if (outcome?.type === 'interrupt' && Array.isArray(outcome.interrupts)) {
				applyInterrupts(outcome.interrupts);
				return;
			}
			// 真正的错误（无 interrupts）：标记 runErrorRef，防止后续
			// RUN_FINISHED(success) 误清 pendingInterruptsRef。
			runErrorRef.current = true;
			setError(new Error(event.message ?? 'Agent run error'));
			setPhase('idle');
			return;
		}
	}, [appendBlock, appendTextDelta, updateToolBlock, refreshSessions, setMsgsAndRef, applyInterrupts, agentId, sessionId, setSubmittingForm]);

	// ---------- 发送后驱动 SSE 解析（普通 send + HITL resume 共用） ----------
	/**
	 * 对单条 `(threadId, runId)` 发起一个 run（messages 或 resume 二选一），
	 * 把 SSE 事件流喂给 `handleAgentEvent`。
	 */
	const streamRun = useCallback(async (request: AguiRunRequest) => {
		// 把所有入口（普通消息、确认、表单 resume、cancel resume）串成一条
		// promise 链。每个调用都先等待前一个请求真正结束，再占用 thread。
		const requestEpoch = epochRef.current;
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
		try {
			// 对话选模型：发起时刻的最新选择随 forwardedProps 发给后端；
			// 未选择（null）= 智能体默认模型，不带 forwardedProps。
			const selection = getModelSelectionRef.current?.() ?? null;
			const payload: AguiRunRequest = selection
				? {
						...request,
						forwardedProps: {
							credential_id: selection.credential_id,
							model: selection.model,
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
			// 流结束却未收到它 = 服务端异常中断（后端报错/重启导致连接被掐），
			// 此时前端会「安静地停住」——用户看到对话停止却无任何错误提示。
			// 显式抛错让 catch 落 setError，配合恢复入口（hitlStuck 轮询 / 恢复按钮）。
			//
			// ⚠ 文案是与 PlatformReferenceChat 的 staleHitlError 正则耦合的（2026-09-29）：
			// 旧文案「对话流意外中断…可点击恢复会话」会命中该正则，从而把这条**连接层**
			// 故障显示成「会话状态已失效，请恢复后继续」——而实测后端此刻往往是好的：
			// 平台有 Recovered stuck session 自救，run 会继续跑（当天实测：前端 16:59:35
			// 断流报错，后端 17:00:18 自救，17:01:47 子智能体仍在正常调用工具）。
			// 谎报「会话已失效」会把用户引向「恢复会话」，那对连接故障毫无用处。
			// 故改成如实描述 + 给正确动作，且**故意不命中**那条正则，走通用错误横幅。
			if (!sawRunFinished && epoch === epochRef.current) {
				throw new Error(
					'连接中断：服务端未返回运行结束事件（后端可能报错或刚重启）。' +
					'后台的 run 通常仍在继续——刷新页面（F5）即可拉回最新进度；' +
					'若刷新后内容不再增长，再发一条消息续跑。',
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
			}
		} finally {
			runningRef.current = false;
			abortControllerRef.current = null;
			resolveStreamDone();
			releaseQueue();
		}
	}, [agentId, handleAgentEvent]);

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
		runErrorRef.current = false;
		setPhase('streaming');
		await streamRun({
			threadId: sessionId,
			runId: currentRunIdRef.current,
			messages: [],
			resume,
		});
		setPhase('idle');
	}, [agentId, sessionId, streamRun]);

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
			const recorded = await platformApi.listFormInterrupts(agentId, sessionId);
			for (const rec of recorded) {
				if (!rec.interruptId) continue;
				if (pendingInterruptsRef.current.has(rec.interruptId)) continue;
				pendingInterruptsRef.current.set(rec.interruptId, {
					id: rec.interruptId,
					reason: 'tool_call',
					toolCallId: rec.toolCallId,
					metadata: rec.replyId ? { replyId: rec.replyId } : undefined,
				});
			}
		} catch {
			// 登记表不可用（旧后端 / 网络失败）：不阻塞，维持本地 ref
		}
	}, [agentId, sessionId]);

	// ---------- 发送用户消息（普通文本 + 会话附件引用） ----------
	const send = useCallback(
		async (content: Array<ContentBlock | FileRef>) => {
			if (!agentId || runningRef.current) return;
			const textBlocks = content.filter((b) => b.type === 'text') as TextBlock[];
			const text = textBlocks.map((b) => b.text).join('\n').trim();
			// 会话附件（需求 1）：refs 以 @uploads/… 引用文本随消息发出，
			// 由框架 AtPathExpansion 展开 / 文件工具读取（文件字节不进历史）。
			const refs = content.filter((b): b is FileRef => b.type === 'file');
			const wireText = composeUserText(text, refs);
			if (!wireText.trim()) return;

			// 等待历史恢复落地，避免新消息插到恢复出的历史之前
			if (restoreInFlightRef.current) {
				await restoreInFlightRef.current;
			}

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

			// 添加用户消息（本地转录与后端一致：附件以引用文本的形式保存）
			const userMsgObj = userMsg(wireText);
			msgsRef.current = [...msgsRef.current, userMsgObj];
			setMsgsAndRef(msgsRef.current);

			setPhase('streaming');
			setError(null);
			runErrorRef.current = false;
			pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
			clearFormState();
			setPhase('streaming');

			// 构造请求：每轮新对话生成全新 runId，避免与未结束的旧 run 冲突
			currentRunIdRef.current = crypto.randomUUID();
			const request: AguiRunRequest = {
				threadId: sessionId,
				runId: currentRunIdRef.current,
				messages: [{
					id: uid(),
					role: 'user',
					content: [{ type: 'text', text: wireText }],
				}],
			};
			await streamRun(request);
			setPhase((p) => (p === 'interrupting' ? p : 'idle'));
			// 本轮结束后立即补一次转录同步：若期间又有后台段落，尽快呈现
			if (pendingInterruptsRef.current.size === 0) {
				void syncTranscript();
			}
			// 会话状态/摘要已落库 → 广播给左侧会话树做增量刷新（树内防抖）
			notifySessionsChanged(agentId);
		},
		[agentId, sessionId, setMsgsAndRef, clearFormState, streamRun, syncTranscript, cancelPending, syncPendingInterruptsFromBackend],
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
			setPhase((p) => (p === 'interrupting' ? p : 'idle'));
		},
		[agentId, sessionId, updateToolBlock, streamRun],
	);

	// ---------- 中断当前流（直接断 SSE，依赖后端 interrupt-on-disconnect） ----------
	const abort = useCallback(() => {
		abortControllerRef.current?.abort();
	}, []);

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
			msgsRef.current = [...msgsRef.current, userMsgObj];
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
				setPhase('idle');
			} catch (err) {
				setError(err as Error);
				setPhase('idle');
			} finally {
				setSubmittingForm(false);
				runningRef.current = false;
			}
		},
		[sessionId, clearFormState, setSubmittingForm, streamRun, updateToolBlock, cancelPending],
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
				msgsRef.current = [...msgsRef.current, userMsgObj];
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
					setPhase('idle');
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
				setPhase((p) => (p === 'interrupting' ? p : 'idle'));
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
		[agentId, sessionId, clearFormState, submittingForm, streamRun, updateToolBlock, submitFormAsUserMessage, syncPendingInterruptsFromBackend],
	);

	// ---------- 其他辅助函数 ----------
	const newSession = useCallback(() => {
		// 先作废在飞的旧 run：abort 断流 + 递增代际让已入队事件被丢弃，
		// 否则旧会话的流会把内容写进刚创建的新会话。
		abortControllerRef.current?.abort();
		epochRef.current += 1;
		runningRef.current = false;
		setSessionId(createSessionId());
		currentRunIdRef.current = crypto.randomUUID();
		msgsRef.current = [];
		setMsgs([]);
		setPhase('idle');
		setError(null);
		pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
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
			runningRef.current = false;
			setSessionId(next);
			currentRunIdRef.current = crypto.randomUUID();
			msgsRef.current = [];
			setMsgs([]);
			setPhase('idle');
			setError(null);
			pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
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

	const dismissForm = useCallback(() => {
		clearFormState();
	}, [clearFormState]);

	const clearSession = useCallback(async () => {
		if (!agentId) return;
		try {
			await platformApi.clearSession(agentId, sessionId);
			currentRunIdRef.current = crypto.randomUUID();
			msgsRef.current = [];
			setMsgs([]);
			setPhase('idle');
			setError(null);
			pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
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
			await platformApi.recoverSession(agentId, sessionId);
			currentRunIdRef.current = crypto.randomUUID();
			setPhase('idle');
			setError(null);
			setHitlStuck(false);
			pendingInterruptsRef.current.clear();
		submittedFormToolCallIdsRef.current.clear();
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
		phase,
		error,
		hitlStuck,
		send,
		onUserConfirm,
		abort,
		interrupt: abort,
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
