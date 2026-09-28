/**
 * 会话转录增量同步。
 *
 * 背景：AG-UI 的 POST /agui/run SSE 只推送前端自己发起的 run；「子智能体完成 →
 * 后端唤醒父会话续跑」产生的段落（后端执行，Studio 可见）前端收不到，导致
 * 「前端停在等待子任务、后端已推进到下一阶段」的状态不一致。
 *
 * 本模块把后端持久化上下文（AgentScope Msg 列表）合并进前端本地 AG-UI Msg[]：
 * 顺序扫描后端消息，跳过本地已渲染的部分（按内容签名去重），从第一个「后端有、
 * 本地没有」的连续片段开始追加转换；转换时按 AG-UI 实时渲染的形态拆分
 * 文本气泡 / 工具气泡，保证与直播事件流的展示结构一致。
 */

import type {
	Msg,
	TextBlock,
	ToolCallBlock,
	ToolResultBlock,
} from '@agentscope-ai/agentscope/message';

import type { PlatformTranscriptMessage } from '@/api/platform';
import {
	normalizeAttachedFileBlocks,
	parseRefsFromText,
	stripRefsFromText,
} from '@/components/chat/attachments';
import { visibleAssistantText } from '@/components/chat/message-visibility';

/**
 * 转录同步兜底轮询间隔。
 *
 * 主感知路径是 user 级实时通知流（useNotifyStream：服务端 run 结束 / wakeup /
 * interrupt 时推送游标信号，前端收到即触发一次同步）；本间隔仅在通知流
 * 断开/漏发时兜底，故从 5s 放宽到 30s。
 */
export const TRANSCRIPT_SYNC_INTERVAL_MS = 30_000;

/**
 * 通知流健康时的兜底轮询间隔（2026-09-14）。
 *
 * 通知流物理连接存活期间，信号主路径可用，兜底定时器降频到 2 分钟——
 * 只作为「漏发信号」的最终保险；连接断开/重连中则回到 30s 常规兜底周期。
 * 兼带省流收益：transcript 每次全量拉取（长会话可达数百 KB），降频直接
 * 砍掉健康状态下的绝大部分轮询流量。
 */
export const NOTIFY_HEALTHY_SYNC_INTERVAL_MS = 120_000;

/**
 * 识别「后台子智能体完成 → 唤醒父会话」的注入消息。
 *
 * 后端 AguiWakeupTarget.buildInboxSeedMessage 把 inbox hint 拼成一条
 * UserMessage 注入模型（role=user），并随之持久化到会话转录。这条消息
 * 是 *系统内部唤醒输入*，不是用户发言——若按 user 渲染会冒充用户出现在
 * 右侧气泡，且正文是子智能体 reply 的转义 JSON（`\n` 为字面量、markdown
 * 表格/标题不在行首），整段原文刷屏且无法渲染。
 *
 * transcript 合并（restore 与增量同步）时识别并以「已处理」跳过；
 * ASMessageBubble 对遗留的同类本地 Msg 兜底隐藏。
 */
// 平台内部注入的 user 消息前缀（不渲染为主编发言）：
// - 「[异步任务完成通知]」：后台子智能体完成 → 唤醒父会话的种子（AguiWakeupTarget）
// - 「[停滞自检]」：L3 停滞看护注入的自查提示（SessionProgressService）
// - 「[HITL_RECOVERY]」：闸门未决时恢复守卫注入的纠正指示（HitlRecoveryGuardMiddleware）
//   后端新增此类注入时，必须同步登记在这里——否则会以气泡形式冒充主编发言（2026-09-11 实测）。
const INTERNAL_USER_PREFIXES = ['[异步任务完成通知]', '[停滞自检]', '[HITL_RECOVERY]'] as const;

// 「[平台留痕]」：平台审计留痕消息（HitlTimeoutReaper 闸门超时自动取消等）。
// 刻意不在隐藏集合里：它就是要给主编看的事实记录，ASMessageBubble 渲染为
// 居中的独立系统条（不冒充主编/智能体发言）。
export const PLATFORM_TRACE_PREFIX = '[平台留痕]' as const;

export function isPlatformTraceMessage(role: string | undefined, text: string): boolean {
	const trimmed = (text ?? '').trimStart();
	return role === 'user' && trimmed.startsWith(PLATFORM_TRACE_PREFIX);
}

export function isAsyncNotifyMessage(role: string | undefined, text: string): boolean {
	const trimmed = (text ?? '').trimStart();
	return role === 'user' && INTERNAL_USER_PREFIXES.some((p) => trimmed.startsWith(p));
}

/**
 * 识别「会话压缩摘要」注入消息（role=user 的系统内部消息）。
 *
 * 当对话上下文过长时，LLM harness 会把历史压缩成一条摘要（见 message id
 * `__compaction_summary__:…`）注入会话，并随之持久化到转录。它标注为
 * role=user，但不是用户发言——前端若按 user 渲染，会在右侧（深色气泡）刷出
 * 一整段技术性摘要，且正文用 `<summary>…</summary>` HTML 包裹：CommonMark
 * 把 `<summary>` 当作 HTML 块，紧随其后的 `## SESSION INTENT` 及首段会被当作
 * 原始 HTML 逐字回显（markdown 不渲染），表现为「markdown 按明文输出」。
 *
 * 与 {@link isAsyncNotifyMessage} 同属「系统注入、冒充用户消息」一类，transcript
 * 合并（恢复与增量同步）时识别并跳过；ASMessageBubble 作为兜底隐藏。
 */
export function isCompactionSummaryMessage(
	role: string | undefined,
	id: string | undefined | null,
	text: string,
): boolean {
	if (role !== 'user') return false;
	if (id?.startsWith('__compaction_summary__')) return true;
	const t = text.trimStart();
	return (
		t.startsWith('You are in the middle of a conversation that has been summarized.') ||
		t.includes('A condensed summary follows:')
	);
}

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

/** 后端时间戳为 "yyyy-MM-dd HH:mm:ss.SSS"，规范为 JS Date 可解析的 ISO 形态。 */
function normalizeTs(value?: string | null): string {
	if (!value) return now();
	return value.includes(' ') ? value.replace(' ', 'T') : value;
}

function textBlock(text: string, id: string, createdAt: string): TextBlock {
	return { type: 'text', text, id, created_at: createdAt, finished_at: createdAt };
}

function toolCallBlock(
	id: string,
	name: string,
	input: string,
	state: ToolCallBlock['state'],
	createdAt: string,
	restore = false,
): ToolCallBlock {
	// 初始恢复模式：刷新页面后原 runId 已丢失，旧 HITL 中断无法 resume，
	// 把 asking / submitted 降级为 pending，避免渲染出点了没反应的确认卡片。
	const normalized =
		restore && (state === 'asking' || state === 'submitted') ? 'pending' : state;
	return { type: 'tool_call', id, name, input, state: normalized, created_at: createdAt };
}

function toolResultBlock(
	id: string,
	name: string,
	output: string,
	state: ToolResultBlock['state'],
	createdAt: string,
): ToolResultBlock {
	return { type: 'tool_result', id, name, output, state, created_at: createdAt };
}

function transcriptText(bm: PlatformTranscriptMessage): string {
	return bm.content
		.filter((b) => b.type === 'text')
		.map((b) => b.text ?? '')
		.join('\n');
}

function formSubmissionMetadata(text: string): Record<string, string | boolean | Record<string, string>> | null {
	const isGenericSubmission = text.startsWith('（用户通过表单提交以下信息）');
	const isEmptySubmission = text.startsWith('（用户提交了表单，但未填写字段）');
	if (!isGenericSubmission && !isEmptySubmission) return null;
	const values: Record<string, string> = {};
	for (const line of text.split('\n').slice(1)) {
		const match = line.match(/^[-•]\s*(.+?)：\s*(.*)$/);
		if (match) values[match[1]] = match[2];
	}
	return {
		formSubmission: true,
		formTitle: '表单',
		formValues: values,
	};
}

function localMsgText(m: Msg): string {
	return m.content
		.filter((b): b is TextBlock => b.type === 'text')
		.map((b) => b.text)
		.join('\n');
}

/**
 * 本地消息索引：mergeTranscript 的 present 判定查找表。
 *
 * <p>性能关键（2026-09-17）：旧实现对每条后端转录消息调用
 * hasLocalUserText / hasLocalToolCall 等函数，每个都对全部本地消息做 O(N)
 * 线性扫描——present 预扫描整体是 O(转录数 × 本地消息数)，长会话（几百条
 * 消息）每次同步都要在主线程跑数秒，页面直接卡死。改为合并开始时一次性
 * 构建索引（O(N)），此后所有判定 O(1)，整体 O(N+M)。追加阶段每写入一条
 * 消息就同步登记进索引，保证语义与线性扫描一致。</p>
 */
interface TranscriptIndex {
	/** 用户消息比对键（userTextKey 归一化后） */
	userKeys: Set<string>;
	/** assistant 消息全文（localMsgText 拼接结果） */
	assistantTexts: Set<string>;
	toolCallIds: Set<string>;
	toolResultIds: Set<string>;
	thinkingIds: Set<string>;
}

function emptyTranscriptIndex(): TranscriptIndex {
	return {
		userKeys: new Set(),
		assistantTexts: new Set(),
		toolCallIds: new Set(),
		toolResultIds: new Set(),
		thinkingIds: new Set(),
	};
}

/** 把一条本地消息登记进索引（构建与追加阶段共用，幂等）。 */
function indexLocalMsg(idx: TranscriptIndex, m: Msg): void {
	if (m.role === 'user') {
		const key = userTextKey(localMsgText(m));
		if (key.length > 1) idx.userKeys.add(key);
	} else if (m.role === 'assistant') {
		const text = localMsgText(m);
		if (text.length > 0) idx.assistantTexts.add(text);
	}
	for (const b of m.content) {
		if (b.type === 'tool_call') {
			if (b.id) idx.toolCallIds.add(b.id);
		} else if (b.type === 'tool_result') {
			if (b.id) idx.toolResultIds.add(b.id);
		} else if (b.type === 'thinking') {
			if (b.id) idx.thinkingIds.add(b.id);
		}
	}
}

function buildTranscriptIndex(msgs: Msg[]): TranscriptIndex {
	const idx = emptyTranscriptIndex();
	for (const m of msgs) indexLocalMsg(idx, m);
	return idx;
}

function hasLocalUserText(idx: TranscriptIndex, text: string): boolean {
	const key = userTextKey(text);
	return key.length > 1 && idx.userKeys.has(key);
}

/**
 * 用户消息比对键：忽略附件标记的形态差异。
 *
 * <p>同一条用户消息在两侧的文本形态可能不同——本地回显是「正文 + @uploads 引用」，
 * 而 transcript 里可能是「正文 + 无 @ 的降级引用 + 内联提示」或「正文 + &lt;attached_file&gt;
 * 展开块」。用严格相等去重会判定成两条消息、刷新后重复一个气泡，故先归一化
 * （展开块还原、引用令牌剥离）再比对正文与附件名集合。</p>
 */
function userTextKey(text: string): string {
	const normalized = normalizeAttachedFileBlocks(text ?? '');
	const refs = parseRefsFromText(normalized)
		.map((r) => r.name)
		.sort()
		.join(',');
	const plain = stripRefsFromText(normalized).replace(/\s+/g, ' ').trim();
	return `${plain}|${refs}`;
}

function hasLocalToolCall(idx: TranscriptIndex, id?: string): boolean {
	if (!id) return true;
	return idx.toolCallIds.has(id);
}

function hasLocalThinkingBlock(idx: TranscriptIndex, id?: string): boolean {
	if (!id) return true;
	return idx.thinkingIds.has(id);
}

function hasLocalToolResult(idx: TranscriptIndex, id?: string): boolean {
	if (!id) return true;
	return idx.toolResultIds.has(id);
}

/**
 * 判断后端消息是否已在本地渲染（基于索引，每块 O(1)）。
 *
 * tool_result 用宽松规则：只要对应的 tool_call 已渲染（例如表单类工具通过
 * FormCard 呈现、结果未落到 tool_result 块），就视为已处理，避免把已渲染内容
 * 当作「缺失段落」重新追加。
 */
function isTranscriptMessagePresent(idx: TranscriptIndex, bm: PlatformTranscriptMessage): boolean {
	if (bm.role === 'system') return true;
	const text = transcriptText(bm);
	// M12: 异步唤醒通知是系统内部注入，前端一律不渲染——即使本地没有也要视为
	// 「已处理」，避免增量同步把它当作缺失段落反复追加（present=false → 每轮
	// 合并都 changed=true → setState 抖动）。
	// 会话压缩摘要同属系统注入（详见 isCompactionSummaryMessage），同样跳过。
	if (isAsyncNotifyMessage(bm.role, text) || isCompactionSummaryMessage(bm.role, bm.id, text))
		return true;
	if (bm.role === 'user') return hasLocalUserText(idx, text);
	if (bm.role === 'assistant') {
		const toolCalls = bm.content.filter((b) => b.type === 'tool_call');
		if (text.length > 0 && !idx.assistantTexts.has(text)) return false;
		return toolCalls.every((c) => hasLocalToolCall(idx, c.id));
	}
	if (bm.role === 'tool') {
		const results = bm.content.filter((b) => b.type === 'tool_result');
		return results.every((r) => hasLocalToolResult(idx, r.id) || hasLocalToolCall(idx, r.id));
	}
	return false;
}

interface OpenToolMsg {
	index: number;
}

/**
 * 把一个块追加进当前「工具气泡」（不可变更新并同步索引）。
 *
 * <p>2026-09-17 起消息气泡经 React.memo 优化：原地 push 会保住旧对象引用、
 * 被 memo 跳过导致 UI 不更新，因此这里必须替换消息对象（copy-on-write）。</p>
 */
function appendToOpenToolMsg(
	copy: Msg[],
	open: OpenToolMsg,
	block: Msg['content'][number],
	idx: TranscriptIndex,
	createdAt: string,
): void {
	let index = open.index;
	if (!(index >= 0 && copy[index]?.role === 'assistant')) {
		const msg: Msg = {
			id: uid(),
			name: 'assistant',
			role: 'assistant',
			content: [],
			metadata: {},
			created_at: createdAt,
		};
		copy.push(msg);
		index = copy.length - 1;
		open.index = index;
	}
	const src = copy[index];
	copy[index] = { ...src, content: [...src.content, block] };
	const id = (block as { id?: string }).id;
	if (id) {
		if (block.type === 'tool_call') idx.toolCallIds.add(id);
		else if (block.type === 'tool_result') idx.toolResultIds.add(id);
		else if (block.type === 'thinking') idx.thinkingIds.add(id);
	}
}

export interface TranscriptMergeOptions {
	/**
	 * 初始恢复模式（进入已有会话时还原历史）：把 `asking` / `submitted`
	 * 工具调用状态降级为 `pending`。刷新页面后原 runId 已丢失，旧 HITL
	 * 中断无法用 resume[] 续跑，降级避免渲染无法响应的确认卡片。
	 */
	restore?: boolean;
}

export interface TranscriptMergeResult {
	msgs: Msg[];
	changed: boolean;
}

/**
 * 把后端转录合并进本地 Msg[]。
 *
 * 返回是否发生变更；未变更时原样返回入参引用，避免无谓的 setState 重渲染。
 */
export function mergeTranscript(
	msgs: Msg[],
	transcript: PlatformTranscriptMessage[],
	options?: TranscriptMergeOptions,
): TranscriptMergeResult {
	const copy: Msg[] = [...msgs];
	const restore = options?.restore === true;
	// present 判定索引：一次性构建，追加阶段随写随登记（见 TranscriptIndex 注释）
	const idx = buildTranscriptIndex(copy);
	// 消息 id 唯一性守卫：同一条后端 assistant 转录消息可能含多个 text block，
	// 下方循环会为每个 text block push 一条独立 Msg 且都使用 bm.id —— 不去重的
	// 话消息列表出现重复 key（React "Encountered two children with the same key"
	// 刷屏，2026-09-15 实测）。id 撞车时追加序号后缀保证唯一。
	const usedMsgIds = new Set(copy.map((m) => m.id));
	const uniqueMsgId = (base: string | null | undefined): string => {
		if (!base) return uid();
		if (!usedMsgIds.has(base)) {
			usedMsgIds.add(base);
			return base;
		}
		let n = 2;
		while (usedMsgIds.has(`${base}-${n}`)) n += 1;
		const id = `${base}-${n}`;
		usedMsgIds.add(id);
		return id;
	};
	let start = 0;
	for (let i = 0; i < transcript.length; i++) {
		if (isTranscriptMessagePresent(idx, transcript[i])) {
			start = i + 1;
		} else {
			break;
		}
	}
	if (start >= transcript.length) {
		return { msgs, changed: false };
	}

	const open: OpenToolMsg = { index: -1 };
	let changed = false;

	for (let i = start; i < transcript.length; i++) {
		const bm = transcript[i];
		if (bm.role === 'system') continue;
		const createdAt = normalizeTs(bm.createdAt);

		if (bm.role === 'user') {
			// 框架 AtPathExpansion 会把 @uploads 引用展开成 <attached_file>全文</attached_file>
			// 写进会话记忆：transcript 里的用户消息可能带着整份文件原文（实测 16KB 日志 →
			// 用户消息 12 万字符）。先还原成引用 token 再落地，避免文件内容撑爆用户气泡；
			// 渲染层再把 token 转成附件 chip。
			const text = normalizeAttachedFileBlocks(transcriptText(bm));
			// M12: 异步唤醒通知跳过——不 push 也不重置 open（后续 assistant 段落
			// 会自然与前一条 assistant 相接、折叠进同一 turn，视觉连续）。
			// 会话压缩摘要（__compaction_summary__）同为系统注入，同样跳过，
			// 避免它在右侧气泡刷出整段无法渲染的 `<summary>` 原文。
			// synthetic 标记（transcript metadata.synthetic）为平台/系统注入消息
			// （任务投递/HITL 恢复/运维补发），一律静默渲染——不显示为真人气泡。
			if (
				!text ||
				hasLocalUserText(idx, text) ||
				isAsyncNotifyMessage(bm.role, text) ||
				isCompactionSummaryMessage(bm.role, bm.id, text) ||
				bm.metadata?.synthetic === true
			) {
				continue;
			}
			const userMsg: Msg = {
				id: bm.id || uid(),
				name: 'user',
				role: 'user',
				content: [textBlock(text, bm.id || uid(), createdAt)],
				metadata: formSubmissionMetadata(text) ?? {},
				created_at: createdAt,
				finished_at: createdAt,
			};
			copy.push(userMsg);
			indexLocalMsg(idx, userMsg);
			open.index = -1;
			changed = true;
			continue;
		}

		if (bm.role === 'assistant') {
			for (const block of bm.content) {
				if (block.type === 'text') {
					const text = visibleAssistantText(block.text);
					if (!text || idx.assistantTexts.has(text)) continue;
					const textMsgId = uniqueMsgId(bm.id);
					const textMsg: Msg = {
						id: textMsgId,
						name: 'assistant',
						role: 'assistant',
						content: [textBlock(text, textMsgId, createdAt)],
						metadata: {},
						created_at: createdAt,
						finished_at: createdAt,
					};
					copy.push(textMsg);
					indexLocalMsg(idx, textMsg);
					open.index = -1;
					changed = true;
				} else if (block.type === 'tool_call') {
					if (!block.id || hasLocalToolCall(idx, block.id)) continue;
					appendToOpenToolMsg(
						copy,
						open,
						toolCallBlock(
							block.id,
							block.name ?? 'tool',
							block.input ?? '{}',
							(block.state as ToolCallBlock['state']) ?? 'pending',
							createdAt,
							restore,
						),
						idx,
						createdAt,
					);
					changed = true;
				} else if (block.type === 'thinking') {
					// thinking 与正文分离展示（折叠，2026-09-12）：此前「暂不渲染」
					// 导致 jsonl 重建的历史把思考内容当正文平铺。保留块，渲染层折叠。
					if (!block.id || hasLocalThinkingBlock(idx, block.id)) continue;
					appendToOpenToolMsg(
						copy,
						open,
						{
							type: 'thinking',
							id: block.id,
							thinking: block.thinking ?? '',
							created_at: createdAt,
							// 后端计算的思考时长（秒）透传，漏掉则折叠条永远不显示秒数
							...(typeof block.durationSeconds === 'number'
								? { durationSeconds: block.durationSeconds }
								: {}),
						},
						idx,
						createdAt,
					);
					changed = true;
				} else if (block.type === 'tool_result') {
					// 后端 transcript 已把 tool_result 折叠进 assistant 消息
					// （与实时流一致，2026-09-12）；此处必须照单收进同一消息，
					// 否则本地工具行缺 result → deriveState 判 running →
					// 已完成的工具永远转 spinner（页面实测 101 处）。
					if (!block.id || hasLocalToolResult(idx, block.id)) continue;
					appendToOpenToolMsg(
						copy,
						open,
						{
							type: 'tool_result',
							id: block.id,
							name: block.name ?? 'tool',
							output: block.output ?? '',
							state: (block.state as ToolResultBlock['state']) ?? 'success',
							created_at: createdAt,
						},
						idx,
						createdAt,
					);
					changed = true;
				}
			}
			continue;
		}

		if (bm.role === 'tool') {
			for (const block of bm.content) {
				if (block.type !== 'tool_result') continue;
				if (!block.id || hasLocalToolResult(idx, block.id)) continue;
				if (hasLocalToolCall(idx, block.id)) {
					// 本地已有同 id tool_call 但无 result：HITL 工具（ui_gate /
					// ui_form_advanced）已被消费——后端 tool 消息被宽松 present 规则
					// （本地有 tool_call 即视为已处理）跳过，tool_result 永不落本地，
					// 本地状态只能在这里回填。不回填的话 restorePendingForm 会把
					// 已提交的表单/闸门当未决重新弹出。
					// COW（2026-09-17）：替换包含该 tool_call 的消息对象，避免原地
					// 改 state 被 React.memo 跳过。
					for (let mi = 0; mi < copy.length; mi++) {
						const m = copy[mi];
						if (m.role !== 'assistant') continue;
						if (!m.content.some((b) => b.type === 'tool_call' && b.id === block.id)) continue;
						let touched = false;
						const nextContent = m.content.map((b) => {
							if (
								b.type === 'tool_call' &&
								b.id === block.id &&
								(b.state === 'asking' || b.state === 'submitted' || b.state === 'pending')
							) {
								touched = true;
								return { ...b, state: 'finished' as const };
							}
							return b;
						});
						if (!touched) continue;
						copy[mi] = { ...m, content: nextContent };
						changed = true;
					}
					continue;
				}
				appendToOpenToolMsg(
					copy,
					open,
					toolResultBlock(
						block.id,
						block.name ?? 'tool',
						block.output ?? '',
						(block.state as ToolResultBlock['state']) ?? 'success',
						createdAt,
					),
					idx,
					createdAt,
				);
				changed = true;
			}
			continue;
		}
	}

	// 收尾：转录均为已完成段落，所有未结束的 assistant 都补 finished_at——
	// 只补全局最后一条会让 turn 内中间消息的 isTurnRunning 恒为 true，
	// meta 行永远显示「Running…」+ spinner（turn 早已结束，2026-09-12 实测）。
	// COW：替换对象而非原地写 finished_at（React.memo 依赖对象引用变更）。
	for (let i = 0; i < copy.length; i++) {
		const m = copy[i];
		if (m.role === 'assistant' && !m.finished_at) {
			copy[i] = { ...m, finished_at: now() };
		}
	}

	return changed ? { msgs: copy, changed: true } : { msgs, changed: false };
}
