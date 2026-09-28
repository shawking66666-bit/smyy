import { ReplyFinishedReason } from '@agentscope-ai/agentscope/event';
import type {
	ContentBlock,
	DataBlock,
	Msg,
	TextBlock,
	ThinkingBlock,
	ToolCallBlock,
	ToolResultBlock,
} from '@agentscope-ai/agentscope/message';
import {
	ArrowDown,
	ArrowUp,
	Bot,
	ChevronDown,
	ChevronRight,
	CirclePlay,
	Clock,
	FileText,
	FileVideo2,
	Loader2,
} from 'lucide-react';
import * as mime from 'mime-types';
import { memo, useEffect, useRef, useState } from 'react';

import {
	formatBytes,
	hasAttachmentMarkup,
	normalizeAttachedFileBlocks,
	parseRefsFromText,
	stripRefsFromText,
	type FileRef,
} from '@/components/chat/attachments';
import { visibleAssistantText } from '@/components/chat/message-visibility';
import { asTodoList, TodoProgressList } from '@/components/chat/TodoProgressList';
import type { ToolCallWithResult } from '@/components/chat/tool-renderers/types';
import { CompletedToolGroup, ToolBullet } from '@/components/chat/ToolBullet';
import { Markdown } from '@/components/markdown';
import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import {
	Attachment,
	AttachmentContent,
	AttachmentDescription,
	AttachmentGroup,
	AttachmentMedia,
	AttachmentTitle,
} from '@/components/ui/attachment.tsx';
import { Bubble, BubbleContent } from '@/components/ui/bubble.tsx';
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible.tsx';
import { ErrorBanner } from '@/components/ui/error-banner';
import { Message, MessageContent, MessageHeader } from '@/components/ui/message';
import { useAudioBlock, useReplayController } from '@/context/AudioContext';
import { isAsyncNotifyMessage, isCompactionSummaryMessage, isPlatformTraceMessage } from '@/hooks/transcriptSync';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';
import { formatNumber, formatTime } from '@/utils/common';
import 'streamdown/styles.css';

/**
 * A run of *consecutive* tool calls (of any name) collapsed into a single
 * container, each call paired to its result. The one aggregated summary/fold
 * renders here; every call inside is dispatched to its dedicated per-tool
 * renderer via `renderToolCall`.
 */
interface ToolCallGroupBlock {
	type: 'tool_call_group';
	calls: ToolCallWithResult[];
	created_at?: string;
	finished_at?: string;
}

type ExtendedContentBlock = ContentBlock | ToolCallGroupBlock;

/**
 * Pair every tool_call with its tool_result (by id) and collect *consecutive*
 * tool calls into a single `tool_call_group`, regardless of tool name — so a
 * run like `[Read, Read, Edit, some_mcp_tool]` becomes one collapsible
 * container. Non-tool blocks (text, thinking, data, ...) break the run and
 * pass through unchanged at their original position.
 *
 * Results may arrive after their calls — concurrent tool use lays content out
 * as `[call_A, call_B, result_A, result_B]` — so calls are paired by id in a
 * first pass before the run is assembled.
 */
function groupToolCalls(content: ContentBlock[]): ExtendedContentBlock[] {
	// Pass 1: pair calls ↔ results by id; remember non-tool blocks in order.
	const callMap = new Map<string, ToolCallWithResult>();
	const orphanResults: ToolResultBlock[] = [];
	const ordering: Array<{ type: 'tool'; id: string } | { type: 'other'; block: ContentBlock }> =
		[];

	for (const block of content) {
		if (block.type === 'tool_call') {
			// 重复 id 的 tool_call 只保留首个：同 id 重复入组会让 ToolBullet 以
			// pair.call.id 作 key 渲染出重复 key（React same-key 告警），行也重复。
			if (callMap.has(block.id)) continue;
			callMap.set(block.id, { call: block });
			ordering.push({ type: 'tool', id: block.id });
		} else if (block.type === 'tool_result') {
			const matching = callMap.get(block.id);
			if (matching) matching.result = block;
			else orphanResults.push(block);
		} else {
			ordering.push({ type: 'other', block });
		}
	}

	// Pass 2: walk the ordering, accumulating consecutive calls into one group.
	const result: ExtendedContentBlock[] = [];
	let current: ToolCallWithResult[] = [];
	const flush = () => {
		if (current.length === 0) return;
		result.push({ type: 'tool_call_group', calls: current });
		current = [];
	};

	for (const item of ordering) {
		if (item.type === 'other') {
			flush();
			result.push(item.block);
		} else {
			const entry = callMap.get(item.id);
			if (entry) current.push(entry);
		}
	}
	flush();

	// Orphan results (no matching call) — surface each as its own group.
	for (const block of orphanResults) {
		result.push({
			type: 'tool_call_group',
			calls: [
				{
					call: {
						type: 'tool_call',
						id: block.id,
						name: block.name,
						input: '',
						state: 'finished' as const,
						created_at: block.created_at,
						finished_at: block.finished_at,
					},
					result: block,
				},
			],
		});
	}

	return result;
}

/**
 * 该工具组是否含可渲染的进度清单（`todo_write`）。
 *
 * 清单是「当前进度状态」而非一次性操作：完成之后也必须继续可见，否则 agent 推进到
 * 最后一步时整组工具行会连同清单一起消失（ASBlock 只留「已完成 N 项操作」）。
 */
function hasTodoProgress(calls: ToolCallWithResult[]): boolean {
	return calls.some((c) => asTodoList(c.call.name, c.call.input) !== null);
}

/**
 * AGUI 协议下每次 REPLY_START → REPLY_END = 一次独立 reply，对应一条 Msg；
 * agent 一次完整的「回复」可能被后端拆成多条 Msg（不同 reply_id）——
 * 典型场景：先发一段文本 reply → REPLY_END → 再调 ui_form 工具开启第二轮 reply。
 *
 * 当一条 assistant Msg 的 body 渲染出来是空（即所有 content 都会被 ASBlock
 * 滤掉）时，按 finished 状态决定要不要显示：
 * - finished 时：调用方直接 return null，让 ConfirmCard 接管用户可见部分
 * - running 时：保留 avatar + meta，让用户知道 agent 还在跑
 *
 * 判定基于 `ExtendedContentBlock[]`（已经过 groupToolCalls 合并），这样能
 * 正确识别「连续 ui_form 工具调用合并成一个 tool_call_group 后整体被滤」
 * 的边界情况。
 */
function isMessageBodyEmpty(
	message: Msg,
	blocks: ExtendedContentBlock[],
	showCompletedToolSummary = false,
): boolean {
	if (message.role !== 'assistant') return false;
	if (blocks.length === 0) return true;
	for (const block of blocks) {
		switch (block.type) {
			case 'text':
				if (visibleAssistantText(block.text)) return false;
				break;
			case 'thinking':
				// thinking 有内容时以折叠条呈现（2026-09-12），视为非空 body——
				// 否则纯思考消息整条被 bodyIsEmpty 过滤，历史里的推理轨迹消失。
				if (block.thinking?.trim()) return false;
				break;
			case 'hint':
				if (!['tool_output', 'system'].includes(readHintLabel(block.source))) return false;
				break;
			case 'data': {
				const t = block.source.media_type.split('/')[0];
				if (t !== 'audio') return false; // image/video/file 等都参与渲染
				break;
			}
			case 'tool_call_group': {
				// 只要这一组里有一个非 ui_form / ui_card / ui_form_advanced，
				// ASBlock 就会渲 ToolBullet —— body 不为空。
			// 任务清单（todo_write）例外：它是进度状态而非一次性操作，即使已完成
			// 也要保留可见（见 ASBlock 同名分支），否则推进到最后就整组消失了。
			// 内部工具（execute/agent_spawn/任务工具等）2026-09-12 起不再剔除：
			// 与可见工具同口径计数/展示，否则用户看不到子智能体与内部调用。
			if (hasTodoProgress(block.calls)) return false;
			const hasActiveCall = block.calls.some(
				(c) =>
					!['ui_form', 'ui_form_advanced', 'ui_gate', 'ui_card'].includes(c.call.name) &&
					(!c.result || c.result.state === 'running' || c.result.state === 'error'),
			);
			const completedVisibleCalls = block.calls.filter(
				(c) =>
					!['ui_form', 'ui_form_advanced', 'ui_gate', 'ui_card'].includes(c.call.name) &&
					c.result && c.result.state !== 'running' && c.result.state !== 'error',
			).length;
			if (hasActiveCall || (showCompletedToolSummary && completedVisibleCalls > 0)) return false;
			break;
			}
		}
	}
	return true;
}

const AUDIO_WAVE_LINES: Array<{ x: number; y1: number; y2: number }> = [
	{ x: 2, y1: 10, y2: 13 },
	{ x: 6, y1: 6, y2: 17 },
	{ x: 10, y1: 3, y2: 21 },
	{ x: 14, y1: 8, y2: 15 },
	{ x: 18, y1: 5, y2: 18 },
	{ x: 22, y1: 10, y2: 13 },
];

function AudioWave({ isPlaying = true, className }: { isPlaying?: boolean; className?: string }) {
	return (
		<>
			{isPlaying && (
				<style>{`
					@keyframes audioWave {
						0%, 100% { transform: scaleY(1); }
						50%      { transform: scaleY(0.3); }
					}
				`}</style>
			)}
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="24"
				height="24"
				viewBox="0 0 24 24"
				fill="none"
				stroke="currentColor"
				strokeWidth={2}
				strokeLinecap="round"
				strokeLinejoin="round"
				className={className}
			>
				{AUDIO_WAVE_LINES.map(({ x, y1, y2 }, i) => (
					<line
						key={x}
						x1={x}
						x2={x}
						y1={y1}
						y2={y2}
						style={{
							transformOrigin: `${x}px 12px`,
							animation: isPlaying
								? `audioWave 0.8s ease-in-out ${i * 0.12}s infinite`
								: 'none',
						}}
					/>
				))}
			</svg>
		</>
	);
}

/**
 * Inline audio control rendered *inside* the time/usage Badge so the play
 * icon visually merges into the same chip rather than floating as its own
 * pill.
 */
function AudioInlineControl({ block }: { block: DataBlock }) {
	const { t } = useTranslation();
	const audioState = useAudioBlock(block.id);
	const replayController = useReplayController();
	const audioRef = useRef<HTMLAudioElement | null>(null);
	const [isPlaying, setIsPlaying] = useState(false);

	const isStreaming = audioState?.status === 'streaming';

	// Don't build the giant base64 data URL while bytes are still streaming —
	// it would re-allocate on every DATA_BLOCK_DELTA. Live playback during
	// that window is handled by the manager's WavStreamPlayer; we only need
	// `src` for replay after the stream ends (or for historical messages).
	let src: string | null = null;
	if (!isStreaming) {
		if (audioState?.url) {
			src = audioState.url;
		} else if (block.source.type === 'url') {
			src = block.source.url;
		} else if (block.source.type === 'base64' && block.source.data) {
			src = `data:${block.source.media_type};base64,${block.source.data}`;
		}
	}

	// Reset the hidden <audio> when the source URL changes (e.g. streaming
	// just transitioned to a Blob URL). Without an explicit load() some
	// browsers keep the previous (or empty) source bound to the element.
	useEffect(() => {
		const el = audioRef.current;
		if (!el || !src) return;
		setIsPlaying(false);
		el.load();
	}, [src]);

	// Pause when a newer reply interrupts this block's playback.
	const interruptCount = audioState?.interruptCount ?? 0;
	useEffect(() => {
		if (interruptCount === 0) return;
		const el = audioRef.current;
		if (el && !el.paused) {
			el.pause();
		}
	}, [interruptCount]);

	if (isStreaming) {
		return <AudioWave isPlaying className="ml-1" />;
	}

	if (!src) return null;

	const toggle = async () => {
		const el = audioRef.current;
		if (!el) return;
		if (el.paused) {
			replayController?.play(el);
			try {
				await el.play();
			} catch (err) {
				console.error('Audio playback failed', err);
			}
		} else {
			el.pause();
			replayController?.stop();
		}
	};

	return (
		<>
			<button
				type="button"
				onClick={toggle}
				aria-label={
					isPlaying ? t('messageBubble.pauseAudio') : t('messageBubble.playAudio')
				}
				className="ml-1 inline-flex cursor-pointer items-center transition-opacity hover:opacity-70"
			>
				{isPlaying ? (
					<AudioWave isPlaying className="size-3" />
				) : (
					<CirclePlay className="size-3" />
				)}
			</button>
			<audio
				ref={audioRef}
				src={src}
				preload="auto"
				onPlay={() => setIsPlaying(true)}
				onPause={() => setIsPlaying(false)}
				onEnded={() => setIsPlaying(false)}
			/>
		</>
	);
}

interface MessageBubbleProps {
	message: Msg;
	/** Agent display name (kept for backwards compat but not rendered — 参考图无 agent name 短截). */
	agentName?: string;
	/**
	 * Whether to render the agent avatar for this assistant turn.
	 * Set to false when the previous message is from the same agent, so the
	 * timeline stays continuous but the avatar doesn't repeat.
	 */
	showAvatar?: boolean;
	/**
	 * Whether to render the turn-level meta 行（已处理 Xm Ys / 运行中…）。
	 * AGUI 协议下每次 reply = 一次独立 SSE 请求 = 一条 Msg，但同一对话回合的连续
	 * assistant reply 在视觉上应该只显示一个 meta 行（避免「meta 满天飞」）——
	 * ChatContent 在渲染连续 assistant Msg 时，只把第一条的 showTimeMeta 设为 true，
	 * 其余设为 false。
	 */
	showTimeMeta?: boolean;
	/**
	 * `finished_at` of the LAST Msg in this assistant run (turn). Defaults to
	 * `message.finished_at` when the Msg stands alone or when `ChatContent`
	 * didn't compute the folded end (e.g. development paths that bypass the
	 * fold logic).
	 *
	 * Why it matters: with the consecutive-assistant fold, the first Msg's
	 * own `finished_at` only covers its single reply — but the meta 行
	 * represents the *entire* turn. Computing elapsed against the first Msg
	 * alone under-reports (e.g. "已处理 0s" while the next tool call is still
	 * running) and visually contradicts the still-streaming reply below it.
	 *
	 * Type mirrors `Msg.finished_at` (`string | null | undefined`) — null
	 * means an explicit "no end time" marker, treated the same as undefined.
	 */
	turnEndFinishedAt?: string | null;
	/**
	 * Whether ANY Msg in this assistant run is still streaming. When true,
	 * meta 行 renders "运行中…" even when the first Msg itself has finished —
	 * the first reply ended quickly, but the run continues with subsequent
	 * replies (e.g. a follow-up tool call). Without this, the top meta 行
	 * flips to "已处理 0s" the instant the first Msg ends, while the tool
	 * call underneath is still running — visually contradicting.
	 */
	isTurnRunning?: boolean;
	/** Keep a compact completed-operation summary for tool-only turns. */
	showCompletedToolSummary?: boolean;
	onUserConfirm: (
		toolCallBlock: ToolCallBlock,
		confirm: boolean,
		replyId: string,
		rules?: ToolCallBlock['suggested_rules'],
	) => void;
}

/**
 * A message bubble component that displays a chat message.
 *
 * Running state is derived from `message.finished_at`: a missing or null
 * `finished_at` means the agent is still producing this reply. The top
 * MessageHeader shows:
 *   - State icon: spinning `Loader2` while running, static `Clock`
 *     once finished.
 *   - Duration is suppressed while running (参考图 running 只显示「运行中…」);
 *     `formatTime(finished_at - created_at)` once complete, using `Xm Ys`
 *     format to match the reference image.
 *   - Duration < 1s is suppressed entirely to avoid 「已处理 0s」 noise.
 *   - Token counts only appear once `usage` is populated with non-zero
 *     values — typically after the message finishes.
 */
function ASMessageBubbleComponent({
	message,
	showAvatar = true,
	showTimeMeta = true,
	turnEndFinishedAt,
	isTurnRunning,
	showCompletedToolSummary = false,
}: MessageBubbleProps) {
	const isUser = message.role === 'user';
	const isFormSubmission = message.metadata?.formSubmission === true;
	const { t } = useTranslation();

	// Fold-level running state takes precedence over per-Msg state. With the
	// consecutive-assistant fold, the first Msg can be done (finished_at set)
	// while the run is still ongoing (later reply still streaming) — using
	// just `!message.finished_at` here would flip meta to "已处理 0s" the
	// moment the first Msg ends, contradicting the running tool call below.
	const isRunning = isTurnRunning ?? !message.finished_at;
	const hasUsage =
		!!message.usage &&
		((message.usage.input_tokens ?? 0) > 0 || (message.usage.output_tokens ?? 0) > 0);

	// Tick once per second while running so the elapsed time updates live.
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!isRunning) return;
		const id = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(id);
	}, [isRunning]);

	// Audio data blocks are rendered in the footer;
	// For role="user" messages, the data blocks are rendered as attachments in the
	// footer, while for role="assistant" messages, the data is rendered in its
	// original position
	const audioBlocks = message.content.filter(
		(b): b is DataBlock => b.type === 'data' && b.source.media_type.split('/')[0] === 'audio',
	);

	const blocks = groupToolCalls(message.content);
	const visibleBlocks = blocks.filter((block) => {
		if (isUser) return block.type !== 'thinking';
		switch (block.type) {
			case 'text':
				return Boolean(visibleAssistantText(block.text));
			case 'thinking':
				// 思考与正文分离展示：折叠条（2026-09-12）。此前刻意省略，但转录
				// 解耦后历史恢复携带 thinking 块，折叠呈现比"平铺进正文"或"整体
				// 丢弃"都更符合"区分模型思考与最终回复"的诉求。
				return Boolean((block as ThinkingBlock).thinking?.trim());
			case 'hint':
				return !['tool_output', 'system'].includes(readHintLabel(block.source));
			case 'data':
				return block.source.media_type.split('/')[0] !== 'audio';
			case 'tool_call_group':
				return block.calls.some((c) => {
					if (['ui_form', 'ui_form_advanced', 'ui_gate', 'ui_card'].includes(c.call.name)) return false;
					if (asTodoList(c.call.name, c.call.input)) return true; // 进度清单常驻可见
					return !c.result || c.result.state === 'running' || c.result.state === 'error' || showCompletedToolSummary;
				});
		}
	});

	// AGUI 协议下每次 REPLY_START → REPLY_END = 一次独立 reply，对应一条 Msg；
	// agent 的 reply 可能拆成多条 Msg（例如：先发招呼文本，再调 ui_form 工具——
	// 两条 Msg、两个 reply_id，但语义上是同一次回复）。
	//
	// 当一条 assistant Msg 的 content 全部是被 ConfirmCard 处理的工具
	// （ui_form / ui_form_advanced / ui_card）且配对的 tool_result 时，
	// ASBlock 会把这些 tool_call_group 全滤掉、body 渲染结果是空——
	// 视觉上"凭空"多出一个 turn（avatar + meta）但没有任何 user-visible 内容。
	//
	// 处理规则：
	// - finished + body 空：整个 Msg 不渲染（ConfirmCard 已经接管了用户可见部分，
	//   再画一个 avatar + meta 只是视觉噪声）
	// - running  + body 空：保留 avatar + meta 行（agent 还在工作，ConfirmCard 还没
	//   出现之前用户需要知道 agent 在跑）
	const bodyIsEmpty = isMessageBodyEmpty(message, visibleBlocks, showCompletedToolSummary);

	// M12: 后台异步唤醒通知（role=user 的系统注入）不渲染为对话消息——transcript
	// 合并层已过滤，此处兜底处理其它数据路径（A 路等）遗留的同类本地 Msg，
	// 防止它冒充用户发言出现在右侧气泡（正文还是转义后的 markdown 原文）。
	// 会话压缩摘要（__compaction_summary__）同属系统注入，正文被 `<summary>` HTML
	// 包裹后 markdown 不渲染、整段明文回显，一并兜底隐藏。
	//
	// ⚠️ 这两个守卫**必须**放在所有 hooks 之后：React 要求 hook 调用次数/顺序在
	// 每次渲染间保持一致。早退若出现在 useState/useEffect 之前，compact 摘要
	// 走 1 个 hook、其它消息走 N 个，会触发 "Rendered fewer hooks than expected"。
	if (isUser) {
		const userText = message.content
			.filter((b) => b.type === 'text')
			.map((b) => (b as TextBlock).text)
			.join('\n');
		// 平台审计留痕（HITL 超时自动取消等）：渲染为轻量注脚行，不隐藏、
		// 也不冒充主编/智能体发言（区别于下方两个隐藏分支）。
		if (isPlatformTraceMessage(message.role, userText)) {
			return <PlatformTraceNote text={userText} createdAt={message.created_at} />;
		}
		if (
			isAsyncNotifyMessage(message.role, userText) ||
			isCompactionSummaryMessage(message.role, message.id, userText)
		) {
			return null;
		}
	}
	if (!isUser && bodyIsEmpty && (message.finished_at || !showAvatar)) {
		// finished + body 空：整个 Msg 不渲染（ConfirmCard 已接管用户可见部分）。
		// !showAvatar（turn 中间消息）+ body 空：也不渲染——它的运行状态已由 turn
		// 第一条消息的 meta 行（isTurnRunning）表达，本体渲染出来只有一个
		// invisible 头像 + 空附件容器的 25px 空壳，视觉上就是行间空白带
		// （实测：教材长会话连续出现 5 个空壳行）。
		return null;
	}

	// A fatal error terminated this reply. ``finished_reason`` / ``error`` are
	// reply-level fields set by ``appendEvent`` on a ``REPLY_END`` with
	// ``finished_reason === ReplyFinishedReason.ERROR`` — they are NOT content
	// blocks, so the body above is always genuine agent output. Rendered as a
	// separate alert below the body.
	const errorInfo = message.error;
	const isError = message.finished_reason === ReplyFinishedReason.ERROR || !!errorInfo;

	const startMs = new Date(message.created_at).getTime();
	// When folded into a multi-Msg turn, meta 行 covers the *entire* run —
	// not just the first reply — so elapsed spans from the first Msg's
	// created_at to either the last Msg's finished_at (run done) or `now`
	// (still streaming). Without this, a fast first reply (< 1s) shows
	// "已处理 0s" while later tool calls in the same run are still running.
	// `turnEndFinishedAt ?? message.finished_at` may still resolve to null,
	// which is fine — `!message.finished_at` already gated `isRunning` so
	// we only reach this branch when at least one side has a real value.
	const endSource = turnEndFinishedAt ?? message.finished_at;
	const endMs = isRunning || !endSource ? now : new Date(endSource).getTime();
	const elapsedSeconds = Math.max(0, (endMs - startMs) / 1000);
	const elapsedText = formatTime(elapsedSeconds);
	// running 始终显示；done 在 < 1s 时也不隐藏——保留 Clock + 极小数字让用户知道存在
	// 一个已完成回合，避免 showTimeMeta 整体 false 导致 meta 行整段消失（用户反馈
	// 「顶部的计时没有」就是因为这条线在短 done 回合上把整段 meta 吞了）。
	// showTimeMeta 由 ChatContent 在渲染连续 assistant Msg 时控制：连续 reply
	// 只有第一条的 showTimeMeta=true，其余 false——视觉上只显示一个 meta 行。

	return (
		<Message
			align={isUser ? 'end' : 'start'}
			className={isUser ? undefined : 'gap-3'}
			data-role={message.role}
		>
			{/* 设计稿 .msg-agent：26px 圆形头像（参考图无 timeline dot / agent name），
			    仅智能体侧显示。showAvatar=false 时整列 invisible 占位，保持多回合纵轴对齐。 */}
			{!isUser && (
				<div
					className={cn(
						'flex shrink-0 items-start pt-px',
						!showAvatar && 'invisible',
					)}
				>
					<div className="flex size-6 items-center justify-center rounded-full bg-ink-100 text-ink-500 dark:bg-ink-200 dark:text-ink-700">
						<Bot className="size-3.5" aria-hidden />
					</div>
				</div>
			)}
			<MessageContent>
				{/* Turn-level meta 行（参考图）：running → Loader2 + 「运行中…」；
				    done → Clock + 「已处理 Xm Ys」+ token 计数（若有）。
				    下划线 decoration-dotted 给「可点击折叠」的暗示，未来加 turn-level collapse 可用上。 */}
				{!isUser && showTimeMeta && (
					<MessageHeader className="items-center gap-2 px-0 text-[11px] font-normal tracking-tight text-ink-500">
						{isRunning ? (
							<span className="flex items-center gap-1.5 underline decoration-dotted decoration-ink-300 underline-offset-2">
								<Loader2 className="size-3 animate-spin text-ink-500" aria-hidden />
								<span>{t('messageBubble.running') ?? '运行中…'}</span>
								<span className="font-mono tabular-nums text-ink-400">
									· {elapsedText}
								</span>
							</span>
						) : (
							<span className="flex items-center gap-1.5 underline decoration-dotted decoration-ink-300 underline-offset-2">
								<Clock className="size-3 text-ink-400" aria-hidden />
								<span>
									{t('messageBubble.elapsed', { duration: elapsedText }) ??
										`已处理 ${elapsedText}`}
								</span>
							</span>
						)}
						{/* 右侧附加信息：优先显示 token 计数（信息密度更高），没有时把 audio
						    inline control 顶上，二者不会同时出现。ml-auto 保证它贴 meta 行右端。 */}
						{hasUsage && !isRunning ? (
							<span className="ml-auto flex items-center gap-1 font-mono text-[11px] tabular-nums text-ink-400">
								<ArrowUp className="size-2.5" aria-hidden />
								<span>{formatNumber(message.usage?.input_tokens ?? 0)}</span>
								<ArrowDown className="size-2.5" aria-hidden />
								<span>{formatNumber(message.usage?.output_tokens ?? 0)}</span>
							</span>
						) : audioBlocks.length > 0 ? (
							<span className="ml-auto flex items-center">
								{audioBlocks.map((block) => (
									<AudioInlineControl key={block.id} block={block} />
								))}
							</span>
						) : null}
					</MessageHeader>
				)}
				{isFormSubmission ? (
					<FormSubmissionEvent metadata={message.metadata ?? {}} />
				) : visibleBlocks
					.filter((block) => block.type !== 'data')
					.map((block, index) => (
						<Bubble
							key={index}
							variant={isUser ? 'user' : 'ghost'}
							// 显式传 `align`，让 Bubble 的 `data-[align=end]:self-end`
							// 直接落到自身，避免依赖 Message 父链 `group-data-[align=end]`
							// 的间接命中（v4 下 *:data-slot 这种子选择器偶尔落不到，
							// 表现就是 user 气泡没贴右）。
							align={isUser ? 'end' : 'start'}
							className={isUser ? 'max-w-[min(78%, 35rem)] self-end' : undefined}
						>
							<BubbleContent
								className={
									isUser
										? 'rounded-[14px_14px_4px_14px] px-3.5 py-2.5 leading-[1.6]'
										: undefined
								}
							>
{/* 用户消息里的会话附件（需求 1）：不直接回显 @uploads 引用文本，也不回显框架
							    注入的 <attached_file> 展开块（内含整份文件原文），统一还原成附件 chip，
							    正文剔除这些标记。历史/转录两种形态都在此收口。 */}
							{isUser && block.type === 'text' && hasAttachmentMarkup(block.text) ? (
								<UserTextWithRefs text={block.text} />
							) : (
							<ASBlock block={block} showCompletedToolSummary={showCompletedToolSummary} />
						)}
							</BubbleContent>
						</Bubble>
					))}
				{isError && (
					<ErrorBanner
						className="m-2 w-[calc(100%-1rem)]"
						title={t('messageBubble.error.title')}
						description={t(`messageBubble.error.${errorInfo?.type ?? 'unknown'}`, {
							defaultValue:
								errorInfo?.message ?? t('messageBubble.error.unknown'),
						})}
					/>
				)}
				{visibleBlocks.some((block) => block.type === 'data') && (
					<AttachmentGroup className="max-w-full">
						{visibleBlocks
							.filter((block) => block.type === 'data')
							.map((block, index) => (
								<ASBlock block={block} key={index} />
							))}
					</AttachmentGroup>
				)}
		</MessageContent>
	</Message>
	);
}

/**
 * 平台审计留痕注脚（role=user 但前缀为 [平台留痕] 的系统注入，如 HITL 闸门
 * 超时自动取消记录，HitlTimeoutReaper / StartupHitlReconciler 写入）。渲染为
 * 居中的轻量注脚行（两侧渐隐细线 + 时钟图标 + 时间）：事实记录必须对主编
 * 可见（超时不依赖模型复述留痕），但既不冒充主编发言、也不是一条重卡片——
 * 它是转录时间线里的一个事件注脚，不是对话内容。
 */
function PlatformTraceNote({ text, createdAt }: { text: string; createdAt?: string | null }) {
	const body = text.trimStart().replace(/^\[平台留痕\]\s*/, '');
	const time = formatTraceTimestamp(createdAt);
	return (
		<div
			/* 消息列表相邻消息间距是 gap-6（24px），注脚形态用负外边距收窄到
			 * 约 10px——紧跟其所属的输出块，不与其他消息拉开大空档。 */
			className="-my-3.5 flex w-full items-center gap-2.5"
			data-role="platform-trace"
			aria-label="平台留痕"
		>
			<div
				className="h-px w-8 shrink-0 bg-gradient-to-r from-transparent to-ink-200 dark:to-ink-700"
				aria-hidden
			/>
			<div className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] leading-[1.6] text-ink-400 dark:text-ink-500">
				<Clock className="size-3 shrink-0" aria-hidden />
				{time && <span className="shrink-0 font-mono tabular-nums">{time}</span>}
				<span className="min-w-0">{body}</span>
			</div>
			<div
				className="h-px w-8 shrink-0 bg-gradient-to-l from-transparent to-ink-200 dark:to-ink-700"
				aria-hidden
			/>
		</div>
	);
}

/** 留痕时间戳（后端 "yyyy-MM-dd HH:mm:ss.SSS" 或 ISO）→ 「MM-DD HH:mm」短形态。 */
function formatTraceTimestamp(value?: string | null): string {
	if (!value) return '';
	const normalized = value.includes(' ') && !value.includes('T') ? value.replace(' ', 'T') : value;
	const d = new Date(normalized);
	if (Number.isNaN(d.getTime())) return '';
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 用户消息里的会话附件：正文剔除 @uploads 引用令牌，引用渲染为附件 chip。
 * 历史/转录中附件以引用文本形式保存，本组件用于回显（需求 1）。
 */
function UserTextWithRefs({ text }: { text: string }) {
	// 展开块（<attached_file>…文件原文…</attached_file>）先还原成引用 token：
	// transcript 经 mergeTranscript 时已规范化，这里是其它注入路径的兜底。
	const normalized = normalizeAttachedFileBlocks(text);
	const refs = parseRefsFromText(normalized);
	const plain = stripRefsFromText(normalized);
	return (
		<div className="flex w-full flex-col gap-2">
			{plain ? <Markdown>{plain}</Markdown> : null}
			{refs.length > 0 && (
				<AttachmentGroup className="max-w-full">
					{refs.map((ref: FileRef) => (
						<Attachment key={ref.ref}>
							<AttachmentMedia variant={'icon'}>
								<FileText className="size-3" aria-hidden />
							</AttachmentMedia>
							<AttachmentContent>
								<AttachmentTitle>{ref.name}</AttachmentTitle>
								<AttachmentDescription>
									{formatBytes(ref.size) || '附件'}
								</AttachmentDescription>
							</AttachmentContent>
						</Attachment>
					))}
				</AttachmentGroup>
			)}
		</div>
	);
}

function FormSubmissionEvent({ metadata }: { metadata: Record<string, unknown> }) {
	const title = typeof metadata.formTitle === 'string' ? metadata.formTitle : '表单';
	const values = metadata.formValues && typeof metadata.formValues === 'object'
		? metadata.formValues as Record<string, unknown>
		: {};
	const pages = Array.isArray(metadata.formPages) ? metadata.formPages : [];
	const labels = new Map<string, string>();
	for (const page of pages) {
		if (!page || typeof page !== 'object') continue;
		const items = (page as { items?: unknown }).items;
		if (!Array.isArray(items)) continue;
		for (const item of items) {
			if (!item || typeof item !== 'object') continue;
			const key = (item as { key?: unknown }).key;
			const label = (item as { label?: unknown }).label;
			if (typeof key === 'string' && typeof label === 'string') labels.set(key, label);
		}
	}
	const formatValue = (value: unknown) => Array.isArray(value) ? value.join('、') : String(value ?? '');
	return (
		<div className="w-full max-w-[min(78%,35rem)] rounded-xl border border-ink-200/70 bg-ink-50/70 px-3.5 py-3 text-sm dark:border-ink-700/70 dark:bg-ink-900/30">
			<div className="flex items-center gap-2 text-ink-800 dark:text-ink-100">
				<span className="text-emerald-600" aria-hidden>✓</span>
				<span>已提交{title ? `：${title}` : ''}</span>
			</div>
			{Object.keys(values).length > 0 && (
				<details className="mt-2 text-xs text-ink-500 dark:text-ink-400">
					<summary className="cursor-pointer select-none hover:text-ink-700 dark:hover:text-ink-200">查看提交内容</summary>
					<div className="mt-2 space-y-1 border-l-2 border-ink-200 pl-3 dark:border-ink-700">
						{Object.entries(values).map(([key, value]) => (
							<div key={key}><span>{labels.get(key) ?? key}：</span>{formatValue(value)}</div>
						))}
					</div>
				</details>
			)}
		</div>
	);
}

interface ASBlockProps {
	block: ExtendedContentBlock;
	showCompletedToolSummary?: boolean;
}

function readHintLabel(source?: string | null): string {
	if (!source) return '';
	try {
		const parsed = JSON.parse(source) as { label?: unknown };
		return typeof parsed.label === 'string' ? parsed.label.toLowerCase() : '';
	} catch {
		return source.toLowerCase();
	}
}

export function ASBlock({ block, ...props }: ASBlockProps) {
	const { t } = useTranslation();

	switch (block.type) {
		case 'text':
			if (!visibleAssistantText(block.text)) return null;
			return (
				<ChatMarkdown animated isAnimating={!block.finished_at} {...props}>
					{visibleAssistantText(block.text)}
				</ChatMarkdown>
			);
		case 'data': {
			const dataType = block.source.media_type.split('/')[0];
			if (dataType === 'audio') return null;
			const data =
				block.source.type === 'url'
					? block.source.url
					: `data:${block.source.media_type};base64,${block.source.data}`;
			switch (dataType) {
				case 'image':
					return (
						<Attachment>
							<AttachmentMedia variant={'image'}>
								<img src={data} alt={block.name || 'Uploaded image'} />
							</AttachmentMedia>
							<AttachmentContent>
								<AttachmentTitle>{block.name}</AttachmentTitle>
								<AttachmentDescription>
									{(
										mime.extension(block.source.media_type) || 'bin'
									).toUpperCase()}
								</AttachmentDescription>
							</AttachmentContent>
						</Attachment>
					);
				case 'video':
					return (
						<Attachment>
							<AttachmentMedia variant={'icon'}>
								<FileVideo2 />
							</AttachmentMedia>
							<AttachmentContent>
								<AttachmentTitle>{block.name}</AttachmentTitle>
								<AttachmentDescription>
									{(
										mime.extension(block.source.media_type) || 'bin'
									).toUpperCase()}
								</AttachmentDescription>
							</AttachmentContent>
						</Attachment>
					);
				default:
					// Unknown files
					return (
						<Attachment>
							<AttachmentMedia variant={'icon'}>
								<FileText />
							</AttachmentMedia>
							<AttachmentContent>
								<AttachmentTitle>{block.name}</AttachmentTitle>
								<AttachmentDescription>
									{(
										mime.extension(block.source.media_type) || 'bin'
									).toUpperCase()}
								</AttachmentDescription>
							</AttachmentContent>
						</Attachment>
					);
			}
		}
		case 'thinking':
			// 思考折叠条：默认收起，只留一行「已思考」标记；展开看完整推理。
			// （此前刻意 return null——转录解耦后历史携带 thinking 块，整体丢弃
			// 会让"区分思考与回复"无从谈起。）
			return (
				<ThinkingCollapse
					text={(block as ThinkingBlock).thinking ?? ''}
					seconds={(block as ThinkingBlock & { durationSeconds?: number }).durationSeconds}
				/>
			);
		case 'hint': {
			// Tool output/system hints are transport diagnostics, not conversation
			// content. Team, schedule and channel hints remain user-visible.
			if (['tool_output', 'system'].includes(readHintLabel(block.source))) return null;
			// Parse source: try JSON, fall back to plain string, default to t('common.message').
			let hintLabel: string;
			let hintSublabel: string | null = null;

			if (block.source) {
				try {
					const parsed = JSON.parse(block.source) as {
						label?: string;
						sublabel?: string;
					};
					hintLabel = parsed.label
						? t(`messageBubble.hintSource.${parsed.label.toLowerCase()}`)
						: block.source;
					hintSublabel = parsed.sublabel ?? null;
				} catch {
					hintLabel = block.source;
				}
			} else {
				hintLabel = t('common.message');
			}
			const items: (TextBlock | DataBlock)[] =
				typeof block.hint === 'string'
					? [
							{
								type: 'text',
								id: `${block.id}-text`,
								text: block.hint,
								created_at: block.created_at,
							},
						]
					: block.hint;
			return (
				<Collapsible>
					<CollapsibleTrigger asChild>
						<div
							className={cn(
								'group w-full flex gap-2 items-center text-sm text-ink-500 cursor-pointer hover:text-ink-800',
								!block.finished_at && 'shimmer',
							)}
						>
							<span>{hintLabel + (hintSublabel ? ` - ${hintSublabel}` : '')}</span>
							<ChevronRight className="size-3 shrink-0 transition-transform text-transparent group-hover:text-ink-300 dark:group-hover:text-ink-500 group-data-[state=open]:rotate-90" />
						</div>
					</CollapsibleTrigger>
					<CollapsibleContent className="bg-ink-050 shadow-1-inset p-2 rounded-md text-sm">
						{items.map((item, index) => (
							<ASBlock block={item} key={index} />
						))}
					</CollapsibleContent>
				</Collapsible>
			);
		}
		case 'tool_call_group': {
			// 对齐 WorkBuddy 对话信息流：连续的工具调用不再合并成一个 chip，
			// 而是每条独立成一行 — 类型图标 + 自然语言描述。整组保留 shimmer
			// 表示「仍在运行中」即可，不做展开/收起的容器（点详情的需求交给
			// ConfirmCard 等其他渲染路径处理）。
			//
			// ui_form / ui_form_advanced / ui_gate / ui_card 由 ChatContent 顶部的
			// ConfirmCard 单独渲染（真实 SchemaForm / 结构化卡片），这里再
			// 渲染一条「填写表单：…」会让用户在同一 turn 看到重复信息——这一行
			// 直接滤掉，避免双发。
			const HANDLED_BY_CONFIRM_CARD = new Set([
				'ui_form',
				'ui_form_advanced',
				'ui_gate',
				'ui_card',
			]);
			// ui_* 由 ConfirmCard / formSlot 接管，气泡内不重复渲染；
			// 内部工具（execute/agent_spawn/skill/任务工具等）2026-09-12 起可见：
			// 完成的收进「已完成 N 项操作」可展开摘要，运行中的逐行展示。
			const visibleCalls = block.calls.filter(
				(c) => !HANDLED_BY_CONFIRM_CARD.has(c.call.name),
			);
			// 任务清单单独走列表渲染：同一回复里可能多次重写（每次是完整新状态），
			// 只渲染最后一份，避免堆叠出多张互相矛盾的清单；也不计入「已完成 N 项操作」
			// 这类操作计数（它是状态快照，不是一次操作）。
			const todoPairs = visibleCalls.filter((c) => asTodoList(c.call.name, c.call.input));
			const latestTodos = todoPairs.length > 0
				? asTodoList(
						todoPairs[todoPairs.length - 1].call.name,
						todoPairs[todoPairs.length - 1].call.input,
					)
				: null;
			const bullets = visibleCalls.filter((c) => !asTodoList(c.call.name, c.call.input));
			const activeCalls = bullets.filter(
				(c) =>
					// 实测转录恢复的历史消息里，部分工具只有 call 没有 result
					// （调用被中断/无输出落盘）。历史 turn 已结束，这样的调用不该
					// 永远转圈——call.state 为 finished（除当前 stream 流外）视为完成。
					(!c.result && c.call.state !== 'finished')
					|| c.result?.state === 'running'
					|| c.result?.state === 'error',
			);
			const todoNode = latestTodos ? (
				// 清单画在 shimmer 容器之外：它是常驻进度状态，不该跟着「运行中」扫光。
				<TodoProgressList key="todo-progress" todos={latestTodos} />
			) : null;
			if (activeCalls.length === 0) {
				if (!todoNode) {
					return props.showCompletedToolSummary ? (
						<CompletedToolGroup pairs={bullets.filter(
							(c) => c.result && c.result.state !== 'running' && c.result.state !== 'error',
						)} />
					) : null;
				}
				return (
					<>
						{todoNode}
						{props.showCompletedToolSummary && (
							<CompletedToolGroup pairs={bullets.filter(
								(c) => c.result && c.result.state !== 'running' && c.result.state !== 'error',
							)} />
						)}
					</>
				);
			}
			const running = activeCalls.some(
				(c) => !c.result || c.result.state === 'running',
			);
			const completedPairs = bullets.filter(
				(c) =>
					// 有成功结果，或历史消息里无结果但 call 已 finished（同上，视为完成）
					(c.result && c.result.state !== 'running' && c.result.state !== 'error')
					|| (!c.result && c.call.state === 'finished'),
			);
			return (
				<>
					{todoNode}
					<div className={cn('flex flex-col gap-0.5', running && 'shimmer')}>
						{activeCalls.map((pair) => (
							<ToolBullet key={pair.call.id} pair={pair} />
						))}
						{props.showCompletedToolSummary && (
							<CompletedToolGroup pairs={completedPairs} />
						)}
					</div>
				</>
			);
		}

		default:
			return null;
	}
}

/**
 * 思考折叠条：与正文在视觉上明确分层（灰色弱化 + 左侧细线），对齐"区分模型
 * 思考与最终回复"的信息层级。交互约定（2026-09-12）：文字在前、折叠图标在后；
 * 收起箭头向右、展开箭头朝下；带思考耗时（秒，近似=上一事件到本消息的间隔）。
 */
function ThinkingCollapse({
	text,
	seconds,
}: {
	text: string;
	seconds?: number;
}) {
	const { t } = useTranslation();
	const [open, setOpen] = useState(false);
	return (
		<div className="min-w-0">
			<button
				type="button"
				onClick={() => setOpen((v) => !v)}
				aria-expanded={open}
				className="flex items-center gap-1 py-[2px] text-[13px] text-ink-500 transition-colors hover:text-ink-700"
			>
				{seconds != null && seconds > 0
					? t('messageBubble.thinkingDuration', { seconds })
					: t('messageBubble.thinkingToggle')}
				{open ? (
					<ChevronDown className="size-3.5 shrink-0" aria-hidden />
				) : (
					<ChevronRight className="size-3.5 shrink-0" aria-hidden />
				)}
			</button>
			{open && (
				<div className="mt-1.5 max-h-72 overflow-y-auto whitespace-pre-wrap break-words border-l-2 border-border-subtle pl-3 text-[13px] leading-relaxed text-ink-500">
					{text}
				</div>
			)}
		</div>
	);
}

/**
 * React.memo 导出（2026-09-17）：长会话性能关键。
 *
 * <p>此前每次 msgs setState（每个流式 delta、每次转录合并）都会重渲染全部
 * 气泡——每条消息都要重跑 markdown 解析 + 块分组，几百条消息的长会话一次
 * 合并就能把主线程卡死数秒。memo 后未变更的消息对象直接跳过重渲染；配套
 * 地，所有写消息的路径（流式 delta / 工具块更新 / 转录合并）已统一改为
 * copy-on-write，保证「内容变了引用必变、内容没变引用不变」。</p>
 */
export const ASMessageBubble = memo(ASMessageBubbleComponent);
