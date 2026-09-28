import {
	type ContentBlock,
	getContentBlocks,
	type Msg,
	type TextBlock,
	type ToolCallBlock,
} from '@agentscope-ai/agentscope/message';
import {
	ArrowUp,
	GripVertical,
	GitBranch,
	Pencil,
	Trash2,
} from 'lucide-react';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { Button } from '../ui/button';
import { DiffStats } from './tool-renderers/_shared';
import type { GitStatus } from '@/api';
import { ASMessageBubble } from '@/components/chat/ASMessageBubble.tsx';
import type { FileRef } from '@/components/chat/attachments';
import { ConfirmCard } from '@/components/chat/ConfirmCard.tsx';
import { FlipCard } from '@/components/chat/FlipCard.tsx';
import { visibleAssistantText } from '@/components/chat/message-visibility';
import { MessageNavigator } from '@/components/chat/MessageNavigator';
import type { SendContentBlock } from '@/components/chat/TextInput.tsx';
import { TextInput, type TextInputRef } from '@/components/chat/TextInput.tsx';
import { WorkingDirectoryDialog } from '@/components/dialog/WorkingDirectoryDialog';
import {
	MessageScroller,
	MessageScrollerButton,
	MessageScrollerContent,
	MessageScrollerItem,
	MessageScrollerProvider,
	MessageScrollerViewport,
} from '@/components/ui/message-scroller.tsx';
import { Spinner } from '@/components/ui/spinner';
import type { ReplyPhase } from '@/hooks/useMessages';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

/** How long a load may run before it is worth showing a spinner. */
const SPINNER_DELAY_MS = 150;

function hasUserFacingAssistantContent(message: Msg): boolean {
	if (message.metadata?.formSubmission === true || message.error) return true;
	return message.content.some((block) => {
		if (block.type === 'text') return Boolean(visibleAssistantText(block.text));
		if (block.type === 'thinking') return Boolean(block.thinking?.trim());
		if (block.type === 'data') return block.source.media_type.split('/')[0] !== 'audio';
		if (block.type === 'hint') {
			try {
				const parsed = JSON.parse(block.source ?? '') as { label?: unknown };
				return !['tool_output', 'system'].includes(
					typeof parsed.label === 'string' ? parsed.label.toLowerCase() : '',
				);
			} catch {
				return Boolean(block.source);
			}
		}
		if (block.type === 'tool_call') {
			// ui_* 由 ConfirmCard/formSlot 接管；内部工具（execute/agent_spawn 等）
			// 2026-09-12 起可见（完成的收进可展开摘要），不再视为无用户可见内容。
			return !['ui_form', 'ui_form_advanced', 'ui_gate', 'ui_card'].includes(block.name);
		}
		return false;
	});
}

interface ChatContentProps {
	msgs: Msg[];
	/**
	 * Whether the history for the currently selected session is still on
	 * the wire. Takes precedence over {@link msgs}, which still holds the
	 * *previous* session's messages until the fetch effect clears them.
	 */
	loading?: boolean;
	/**
	 * Reply lifecycle phase from ``useMessages`` — forwarded to
	 * ``TextInput`` so the single send / stop button can pick its
	 * icon, tooltip, disabled state and click handler from one source.
	 */
	phase: ReplyPhase;
	disabled: boolean;
	onSend: (content: SendContentBlock[]) => void;
	onUserConfirm: (
		toolCall: ToolCallBlock,
		confirm: boolean,
		replyId: string,
		rules?: ToolCallBlock['suggested_rules'],
	) => Promise<void>;
	autoComplete?: (input: string) => string | null;
	className?: string;
	/** Called when the user clicks the stop button. */
	onInterrupt?: () => void;
	/**
	 * Optional content pinned at the bottom of the chat — between the
	 * message scroll area and the text input (e.g. pending subagent HITL
	 * cards on a team leader's view). Rendered below the conversation so
	 * a pending confirmation sits next to the input, where the user is
	 * looking, rather than scrolled off the top.
	 */
	footerSlot?: React.ReactNode;
	/**
	 * Empty-session hero — replaces the default greeting when a session
	 * has no messages yet (platform launch tasks / templates live here).
	 * Takes precedence over {@link ChatContentProps#formSlot formSlot}? No —
	 * formSlot wins, since a welcome form claims the first screen.
	 */
	emptySlot?: React.ReactNode;
	/**
	 * Pending form (产品级表单) — takes precedence over `footerSlot`
	 * but yields to a `tool_call` in `asking` state so the most pressing
	 * user decision always claims the footer space.
	 */
	formSlot?: React.ReactNode;
	recoverySlot?: React.ReactNode;
	/** @see TextInputProps.allowedInputTypes */
	allowedInputTypes: string[];
	/** @see TextInputProps.fileProcessor */
	fileProcessor: (file: File) => Promise<ContentBlock | FileRef | null>;
	/** 知识库 chip 点击（会话知识库选择面板）。 */
	onKnowledgeBaseClick?: () => void;
	/** 已关联知识库数量角标。 */
	kbAttachedCount?: number;
	/** 额外 footer 控件（透传 TextInput，如「告警推送」面板入口）。 */
	footerExtra?: React.ReactNode;
	/** 渲染在发送键左侧的额外控件（透传 TextInput.sendExtra，如「选择模型」）。 */
	sendExtra?: React.ReactNode;
	/** Agent owning the open session — drives the directory picker. */
	agentId: string | null;
	/** Agent display name — shown as the name row above agent replies. */
	agentName?: string;
	/** The open session, whose working directory the picker edits. */
	sessionId: string | null;
	/** Current working directory, relative to the workspace root. */
	cwd: string | null;
	/** Persists a new working directory. */
	onCwdChange: (cwd: string | null) => void | Promise<void>;
	/** Git state of {@link cwd}; `null` hides the branch badge entirely. */
	git?: GitStatus | null;
	/** Re-reads the git state, since nothing polls for it. */
	onRefreshGit?: () => void | Promise<void>;
	/**
	 * Whether the working-directory header is rendered above the composer.
	 * Off for platform-runtime chats (no local sandbox to browse).
	 */
	showWorkdir?: boolean;
}

const ChatContentComponent: React.FC<ChatContentProps> = ({
	msgs,
	loading = false,
	phase,
	disabled,
	onSend,
	onUserConfirm,
	autoComplete,
	className,
	onInterrupt,
	footerSlot,
	formSlot,
	recoverySlot,
	emptySlot,
	allowedInputTypes,
	fileProcessor,
	onKnowledgeBaseClick,
	kbAttachedCount,
	footerExtra,
	sendExtra,
	agentId,
	agentName,
	sessionId,
	cwd,
	onCwdChange,
	git,
	onRefreshGit,
	showWorkdir = true,
}) => {
	const { t } = useTranslation();
	// Only a session that finished loading with nothing in it is empty.
	// Treating "no messages yet" as empty would flash the greeting over
	// every session that does have history.
	// M10：有待渲染的欢迎表单（welcome form）时，不应视为空会话——否则
	// formSlot 在空状态分支里不会被渲染，欢迎表单就显示不出来。
	const isEmpty = !loading && msgs.length === 0 && !formSlot;

	// A spinner that appears and vanishes inside a couple of frames reads
	// as a flicker, not as feedback — so hold it back until the load has
	// gone on long enough to be worth reporting. The gap renders blank,
	// which is invisible at this duration.
	const [showSpinner, setShowSpinner] = useState(false);
	useEffect(() => {
		if (!loading) {
			setShowSpinner(false);
			return;
		}
		const timer = setTimeout(() => setShowSpinner(true), SPINNER_DELAY_MS);
		return () => clearTimeout(timer);
	}, [loading]);

	// ---------- 消息排队（对齐参考设计：运行中输入 → 入队 → 轮次结束自动发送） ----------
	// 运行中（streaming/interrupting）时 usePlatformMessages.send 会因 runningRef
	// 直接丢弃消息，因此发送拦截必须在前端完成：忙时入队，占位符切换为
	// 「继续输入以排队后续修改」，当前 run 结束（phase 转回 idle）后按顺序放行。
	interface QueuedMessage {
		id: string;
		blocks: SendContentBlock[];
	}
	const [queued, setQueued] = useState<QueuedMessage[]>([]);
	const queuedRef = useRef<QueuedMessage[]>([]);
	const prevPhaseRef = useRef<ReplyPhase>(phase);
	const inputRef = useRef<TextInputRef | null>(null);

	const setQueuedBoth = (next: QueuedMessage[]) => {
		queuedRef.current = next;
		setQueued(next);
	};

	// 排队消息只属于当前会话：切换会话即清空，避免把 A 会话的修改发进 B 会话。
	useEffect(() => {
		setQueuedBoth([]);
	}, [sessionId]);

	const isBusy = phase === 'streaming' || phase === 'interrupting';

	const handleComposerSend = (blocks: SendContentBlock[]) => {
		if (!isBusy) {
			onSend(blocks);
			return;
		}
		setQueuedBoth([...queuedRef.current, { id: crypto.randomUUID(), blocks }]);
	};

	// 每个 run 结束只放行队首一条：该条发出后进入新一轮 streaming，再次转
	// idle 时由这里放行下一条（transition 触发，不依赖 onSend 引用稳定性）。
	// setTimeout(0)：RUN_FINISHED 里 setPhase('idle') 先于 streamRun finally 的
	// runningRef=false 提交渲染，直接 send 可能撞上 runningRef 仍为 true 被
	// 丢弃——延后一个宏任务确保 send 被接受。
	useEffect(() => {
		const prev = prevPhaseRef.current;
		prevPhaseRef.current = phase;
		if (prev === phase || prev === 'idle' || phase !== 'idle') return;
		const [first, ...rest] = queuedRef.current;
		if (!first) return;
		setQueuedBoth(rest);
		const timer = window.setTimeout(() => onSend(first.blocks), 0);
		return () => window.clearTimeout(timer);
	}, [phase, onSend]);

	/** 「立即」：中断当前 run 并把该消息提到队首（run 结束后自动发出）；空闲时直接发送。 */
	const sendQueuedNow = (id: string) => {
		const item = queuedRef.current.find((m) => m.id === id);
		if (!item) return;
		const rest = queuedRef.current.filter((m) => m.id !== id);
		if (isBusy) {
			setQueuedBoth([item, ...rest]);
			onInterrupt?.();
		} else {
			setQueuedBoth(rest);
			onSend(item.blocks);
		}
	};

	/** 「编辑」：把排队消息的文本回填输入框并从队列移除（附件不回填，需重新添加）。 */
	const editQueued = (id: string) => {
		const item = queuedRef.current.find((m) => m.id === id);
		if (!item) return;
		const text = item.blocks
			.filter((b): b is TextBlock => b.type === 'text')
			.map((b) => b.text)
			.join('\n');
		setQueuedBoth(queuedRef.current.filter((m) => m.id !== id));
		inputRef.current?.setValue(text);
		inputRef.current?.focus();
	};

	const removeQueued = (id: string) => {
		setQueuedBoth(queuedRef.current.filter((m) => m.id !== id));
	};

	/** 排队卡片标题：首个文本块的首行；纯附件消息回退为附件名。 */
	const queuedTitle = (item: QueuedMessage) => {
		const text = item.blocks
			.filter((b): b is TextBlock => b.type === 'text')
			.map((b) => b.text)
			.join('\n')
			.trim();
		if (text) return text.split('\n')[0];
		const fileNames = item.blocks
			.filter((b): b is FileRef => b.type === 'file')
			.map((b) => b.name);
		return fileNames.length > 0 ? fileNames.join(', ') : t('chat.queuedMessage');
	};

	const queueSlot =
		queued.length > 0 ? (
			<div className="flex w-full flex-col gap-1.5 px-1 pt-1.5">
				{queued.map((item) => (
					<div
						key={item.id}
						className="flex items-center gap-2 rounded-[10px] border border-border/60 bg-canvas px-2 py-1.5"
					>
						<GripVertical className="size-3.5 shrink-0 text-ink-300" />
						<span className="min-w-0 flex-1 truncate text-[13px] text-ink-800" title={queuedTitle(item)}>
							{queuedTitle(item)}
						</span>
						<button
							type="button"
							onClick={() => sendQueuedNow(item.id)}
							title={t('chat.queueSendNowTitle')}
							className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2 text-xs text-ink-600 transition-[background-color,color] duration-150 ease-out-quart hover:bg-ink-100 hover:text-ink-900"
						>
							<ArrowUp className="size-3" />
							{t('chat.queueSendNow')}
						</button>
						<button
							type="button"
							onClick={() => editQueued(item.id)}
							title={t('common.edit')}
							className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-ink-500 transition-[background-color,color] duration-150 ease-out-quart hover:bg-ink-100 hover:text-ink-900"
						>
							<Pencil className="size-3.5" />
						</button>
						<button
							type="button"
							onClick={() => removeQueued(item.id)}
							title={t('common.delete')}
							className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-ink-500 transition-[background-color,color] duration-150 ease-out-quart hover:bg-ink-100 hover:text-ink-900"
						>
							<Trash2 className="size-3.5" />
						</button>
					</div>
				))}
			</div>
		) : null;

	const toConfirmedToolCalls = useMemo(() => {
		if (msgs.length === 0) return [];

		const lastMsg = msgs[msgs.length - 1];
		return getContentBlocks(lastMsg, 'tool_call')
			// 结构化表单/审批闸门由 formSlot 渲染；不能再落入通用
			// ConfirmCard，否则同一个 ui_gate 会同时出现两张卡片。
			.filter((tc) => tc.state === 'asking')
			.filter((tc) => !['ui_form', 'ui_form_advanced', 'ui_gate', 'ui_card'].includes(tc.name))
			.map((tc) => ({ replyId: lastMsg.id, toolCall: tc }));
	}, [msgs]);

	// On an empty session the prompt and the input centre together, so every box
	// down to the message list shrinks to its content instead of filling.
	return (
		<div
			className={cn(
				'flex flex-col flex-1 min-h-0 w-full items-center gap-4',
				isEmpty && 'justify-center',
				className,
			)}
		>
			{loading ? (
				<div className="flex flex-1 w-full items-center justify-center">
					{showSpinner ? <Spinner className="size-5 text-muted-foreground" /> : null}
				</div>
			) : isEmpty ? (
				emptySlot ? (
					<div className="flex w-full max-w-[min(78%,35rem)] flex-col items-center gap-6 py-8">
						{emptySlot}
					</div>
				) : (
					<span className="text-center text-4xl font-light tracking-[-0.035em] text-ink-900 mb-2">
						{t('chat.greeting')}
					</span>
				)
			) : (
				<MessageScrollArea
					msgs={msgs}
					agentName={agentName}
					onUserConfirm={onUserConfirm}
					formSlot={formSlot}
				/>
			)}

		{loading ? null : (
		<div className="relative shrink-0 w-full px-4 sm:px-6 lg:px-8 pb-4 sm:pb-6 lg:pb-8">
			{recoverySlot ? <div className="mb-2">{recoverySlot}</div> : null}
			<FlipCard
				visible={toConfirmedToolCalls.length > 0 || footerSlot !== null}
				className="absolute bottom-full left-0 right-0 ml-4 sm:ml-6 lg:ml-8 mb-2 max-w-[45rem] z-50"
			>
				{toConfirmedToolCalls.length > 0 ? (
					<ConfirmCard
						key={`${toConfirmedToolCalls[0].replyId}:${toConfirmedToolCalls[0].toolCall.id}`}
						toolCall={toConfirmedToolCalls[0].toolCall}
						onUserConfirm={(confirm, rules) =>
							onUserConfirm(
								toConfirmedToolCalls[0].toolCall,
								confirm,
								toConfirmedToolCalls[0].replyId,
								rules,
							)
						}
					/>
				) : (
					footerSlot
				)}
			</FlipCard>
				{/* Concentric radii: the pill stays rounded-[12px] on all four
				    corners and floats on this surface, whose own radius is
				    12 + the 4px padding. Matching them is what keeps the two
				    edges parallel — a plain rectangle here would show the
				    pill's corners cutting into it. */}
<TextInput
					ref={inputRef}
					className="min-w-full max-w-full w-full rounded-[16px] bg-card shadow-2 p-1 transition-shadow duration-150 ease-out-quart focus-within:ring-3 focus-within:ring-ring/40"
					onSend={handleComposerSend}
					disabled={disabled}
					autoComplete={autoComplete}
					placeholder={isBusy ? t('chat.queuePlaceholder') : undefined}
					allowedInputTypes={allowedInputTypes}
					fileProcessor={fileProcessor}
					phase={phase}
					onInterrupt={onInterrupt}
					topSlot={queueSlot}
					onKnowledgeBaseClick={onKnowledgeBaseClick}
						kbAttachedCount={kbAttachedCount}
					footerExtra={footerExtra}
					sendExtra={sendExtra}
					headerSlot={
						showWorkdir || git ? (
							<div className="flex w-full items-center justify-between px-2 py-1 text-sm text-ink-500">
								<WorkingDirectoryDialog
									agentId={agentId}
									sessionId={sessionId}
									value={cwd}
									onChange={onCwdChange}
								/>
								{git && (
									<Button
										className="font-mono"
										variant="secondary"
										size="sm"
										onClick={() => void onRefreshGit?.()}
										title={t('workdir.gitTooltip', {
											staged: git.staged,
											unstaged: git.unstaged,
											untracked: git.untracked,
										})}
									>
										<GitBranch />
										{/* A detached HEAD has no branch to name, so
										    fall back to the commit it sits on. The
										    server sends no git at all when it has
										    neither. */}
										{git.branch ?? git.head?.slice(0, 7)}
										{git.ahead !== null && git.ahead > 0 && (
											<span className="text-xs">↑{git.ahead}</span>
										)}
										{git.behind !== null && git.behind > 0 && (
											<span className="text-xs">↓{git.behind}</span>
										)}
										{/* Renders nothing when both are zero, so a
										    clean tree shows just the branch. */}
										<DiffStats
											className="text-xs font-mono"
											insertions={git.insertions}
											deletions={git.deletions}
										/>
									</Button>
								)}
							</div>
						) : undefined
					}
				/>
			</div>
		)}
		</div>
	);
};

export const ChatContent = React.memo(ChatContentComponent);

/**
 * The conversation message list. Owns its own scrolling so we can keep
 * the scroller pinned to the bottom across streaming updates without
 * leaning on MessageScroller's anchor/mode machinery.
 *
 * Why a dedicated inner component instead of inlining the JSX in
 * ChatContent: the auto-scroll effect has to live inside
 * ``MessageScrollerProvider`` (the viewport ref only resolves once
 * that provider has mounted), but the data driving it — ``msgs`` —
 * comes from the outer ChatContent. Splitting the two lets the effect
 * see the latest ``msgs`` reference on every render and run on each
 * commit, so every new message / streamed block triggers a relayout
 * and the viewport is forced back to the bottom.
 *
 * The fallback anchor (`scrollAnchor={true}` on the trailing item)
 * keeps MessageScroller happy for users who do scroll up: without it
 * the lib treats the new tail as an unanchored append and the
 * scroll-to-bottom button stays dimmed.
 */
const MessageScrollAreaComponent: React.FC<{
	msgs: Msg[];
	agentName?: string;
	onUserConfirm: ChatContentProps['onUserConfirm'];
	formSlot?: React.ReactNode;
}> = ({ msgs, agentName, onUserConfirm, formSlot }) => {
	const viewportRef = useRef<HTMLDivElement | null>(null);

	// 布局塌缩自愈：超长会话（数小时流式更新、上百条消息）下 MessageScroller
	// 原语的高度缓存可能失准——实测特征是 scrollHeight 塌缩到一屏（≈clientHeight、
	// 完全无法滚动），而消息行仍按旧坐标定位（第一行 top 达 -3700px 量级），
	// 视口内因此出现大段空白。低频检测该特征，命中则递增 key 强制重建列表
	// （重置原语的高度缓存），并回到底部。正常状态不会误判：内容正常时可滚
	// （scrollHeight > clientHeight），内容不足一屏时首行 top ≈ 0。
	const [layoutEpoch, setLayoutEpoch] = React.useState(0);
	React.useEffect(() => {
		const timer = window.setInterval(() => {
			const el = viewportRef.current;
			if (!el) return;
			const rows = el.querySelectorAll("[class*='group/message']");
			const first = rows[0] as HTMLElement | undefined;
			if (!first) return;
			const canScroll = el.scrollHeight > el.clientHeight + 4;
			if (canScroll) return;
			const firstTopInViewport =
				first.getBoundingClientRect().top - el.getBoundingClientRect().top;
			if (firstTopInViewport < -400) {
				setLayoutEpoch((e) => e + 1);
			}
		}, 5000);
		return () => window.clearInterval(timer);
	}, []);

	// 塌缩重建后把视口钉回底部（deps 里只有 layoutEpoch：此时 msgs 未变，
	// 上面的钉底 effect 不会自行触发）。
	React.useEffect(() => {
		if (layoutEpoch === 0) return;
		const el = viewportRef.current;
		if (el) el.scrollTop = el.scrollHeight;
	}, [layoutEpoch]);

	// Pin to the bottom whenever the message list changes. ``msgs`` is the
	// sole dep on purpose: ``useMessages`` always calls ``setMsgs`` with a
	// fresh array (``[...msgsRef.current]``) on every streamed block, so the
	// reference flips on every meaningful update and the effect re-runs.
	// Depending on more props (formSlot, agentName, …) would also fire on
	// ChatContent re-renders that don't touch the conversation, dragging
	// the viewport back to the bottom while the user is reading history.
	useLayoutEffect(() => {
		const el = viewportRef.current;
		if (!el) return;
		// First sync write, then again on the next frame — streaming blocks
		// (markdown animation, markdown length growth) can repaint with a
		// taller content height a tick after the parent commit, and the
		// second pass catches that without us having to wire up a
		// ResizeObserver.
		el.scrollTop = el.scrollHeight;
		const raf = requestAnimationFrame(() => {
			el.scrollTop = el.scrollHeight;
		});
		return () => cancelAnimationFrame(raf);
	}, [msgs]);

	// 宽度变化（拖拽分栏 / 窗口缩放）时保住阅读位置。
	//
	// 只改宽度会让正文重排（列变窄 → 换行变多 → 内容变高），而 scrollTop 不变：
	// 同一行字就会在视口里上下漂移。Chrome 的原生滚动锚定多数情况能兜住（2026-09-17
	// 浏览器实测：900px 处横拖 80px，锚点行位置不变），但它不覆盖两种情形——
	// ① Safari 没有对标实现，Firefox 行为也不同；② 「原本贴底」时重排会把最新一条
	// 推出视口，拖完还得自己滚回去。所以这里显式校正一次：
	//   · 贴底（距底 ≤ 24px）：继续贴底；
	//   · 在读历史：把视口顶部那条消息放回原处。
	// 高度变化不归这里管（流式增删消息由上面的钉底 effect 负责），因此只比较
	// clientWidth。
	React.useEffect(() => {
		const el = viewportRef.current;
		if (!el || typeof ResizeObserver === 'undefined') return;
		const BOTTOM_EPS = 24;
		let width = el.clientWidth;
		let pinned = true;
		let anchor: { id: string; top: number } | null = null;
		let frame: number | null = null;

		/** 记下视口顶部那条消息，以及它相对视口顶端的偏移。 */
		const captureAnchor = () => {
			const viewportTop = el.getBoundingClientRect().top;
			for (const row of el.querySelectorAll<HTMLElement>('[data-message-id]')) {
				const rect = row.getBoundingClientRect();
				if (rect.bottom > viewportTop) {
					anchor = { id: row.dataset.messageId ?? '', top: rect.top - viewportTop };
					return;
				}
			}
			anchor = null;
		};

		// 滚动时同步「是否贴底」；只有不贴底（正在读历史）才需要抓锚点，且用
		// rAF 合并，避免每个滚动事件都去量一遍行位置。
		const remember = () => {
			pinned = el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_EPS;
			if (pinned) {
				anchor = null;
				return;
			}
			if (frame !== null) return;
			frame = window.requestAnimationFrame(() => {
				frame = null;
				captureAnchor();
			});
		};
		remember();
		el.addEventListener('scroll', remember, { passive: true });

		const observer = new ResizeObserver(() => {
			const nextWidth = el.clientWidth;
			if (nextWidth === width) return;
			width = nextWidth;
			if (pinned) {
				el.scrollTop = el.scrollHeight;
				return;
			}
			if (!anchor?.id) return;
			const row = el.querySelector<HTMLElement>(
				`[data-message-id="${CSS.escape(anchor.id)}"]`,
			);
			if (!row) return;
			const delta =
				row.getBoundingClientRect().top - el.getBoundingClientRect().top - anchor.top;
			if (Math.abs(delta) > 1) el.scrollTop += delta;
		});
		observer.observe(el);

		return () => {
			if (frame !== null) window.cancelAnimationFrame(frame);
			el.removeEventListener('scroll', remember);
			observer.disconnect();
		};
	}, []);

	const { renderableMsgs, summaryMessageIds } = useMemo(() => {
		const renderable: Msg[] = [];
		const summaryIds = new Set<string>();
		let i = 0;
		while (i < msgs.length) {
			const message = msgs[i];
			if (message.role !== 'assistant') {
				renderable.push(message);
				i += 1;
				continue;
			}
			let end = i;
			while (end + 1 < msgs.length && msgs[end + 1].role === 'assistant') end += 1;
			const run = msgs.slice(i, end + 1);
			for (const item of run) {
				if (!item.finished_at || hasUserFacingAssistantContent(item)) renderable.push(item);
			}
			// 所有 turn 的最后一条 assistant 都标记 summary：纯工具 turn 需要
			// 「已完成 N 项操作」来呈现活动；有正文的 turn 同样需要——否则完成的
			// 内部工具（execute/agent_spawn 等）在 turn 有正文时彻底消失，用户
			// 看不到任何工作痕迹（2026-09-12 页面实测 completed groups=0）。
			if (run.length > 0) {
				const last = run[run.length - 1];
				if (!renderable.some((item) => item.id === last.id)) renderable.push(last);
				summaryIds.add(last.id);
			}
			i = end + 1;
		}
		// 兜底去重：任何上游（转录合并 / 实时流）产生的重复 id 消息只保留首条，
		// 否则 MessageScrollerItem key={message.id} 触发 React same-key 告警刷屏。
		const seenIds = new Set<string>();
		const deduped = renderable.filter((m) => {
			if (seenIds.has(m.id)) return false;
			seenIds.add(m.id);
			return true;
		});
		return { renderableMsgs: deduped, summaryMessageIds: summaryIds };
	}, [msgs]);

	return (
		<MessageScrollerProvider defaultScrollPosition={'end'}>
			{/* w-full 必须显式给：ChatContent 根节点是 items-center 的 flex-col，
			    MessageScroller 没有宽度类时会收缩到内容宽度——表现就是「第一条
			    短消息时信息流容器很窄、回复变长后随最宽内容向两端撑开」。
			    钉满父级宽度后，列宽恒等于 min(--chat-content-w, 可用宽度)，
			    与底部输入框对齐。 */}
			<MessageScroller className="w-full">
				<MessageScrollerViewport ref={viewportRef}>
					<MessageScrollerContent
					key={layoutEpoch}
					className="w-full px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 lg:pt-8"
				>
						{renderableMsgs.map((message, index) => {
							// 同一 agent 的连续 assistant 消息只第一个显示头像/名字
							// 和 meta 行（视觉上只一个 turn）；timeline 节奏由
							// MessageScrollerContent 自带的 `gap-6` 维持。
							// AGUI 协议下每次 reply = 一次独立 SSE 请求 = 一条 Msg，
							// 同一次 agent 完整操作可能被后端拆成多条 reply（不同 reply_id），
							// 这里把连续 reply 在视觉上折叠成一个 turn，避免 meta 满天飞。
							const prev = index > 0 ? renderableMsgs[index - 1] : undefined;
							const isSameAgentRun =
								message.role === 'assistant' && prev?.role === 'assistant';
							// Fold-level state is computed only for the first Msg in a
							// run (isSameAgentRun=false). The turn = consecutive
							// assistant Msgs from this Msg until the next user Msg
							// (or end of msgs). Meta 行's running flag and elapsed
							// range are then driven by this Msg alone, so the meta 行
							// reflects the *entire* run — not just the first reply
							// (which can finish quickly while a later tool call in
							// the same run is still streaming).
							let turnEndFinishedAt: string | null | undefined;
							let isTurnRunning = false;
							let showCompletedToolSummary = false;
							let lastIndex = index;
							if (!isSameAgentRun && message.role === 'assistant') {
								for (let i = index + 1; i < renderableMsgs.length; i++) {
									if (renderableMsgs[i].role !== 'assistant') break;
									lastIndex = i;
								}
								const lastMsg = renderableMsgs[lastIndex];
								isTurnRunning = !lastMsg.finished_at;
								if (!isTurnRunning) {
									turnEndFinishedAt = lastMsg.finished_at;
								}
							}
							// 完成工具摘要对整个 turn 生效：每条消息渲染自己的
							// 「已完成 N 项操作」组。此前只在 turn 首条计算、且要求
							// 单条消息 turn（index===lastIndex），多消息 turn 里完成
							// 工具彻底不可见（2026-09-12 页面实测 completed groups=0）。
							if (message.role === 'assistant') {
								let j = index;
								while (
									j + 1 < renderableMsgs.length
									&& renderableMsgs[j + 1].role === 'assistant'
								) {
									j++;
								}
								showCompletedToolSummary =
									summaryMessageIds.has(renderableMsgs[j].id);
							}
							return (
								<MessageScrollerItem key={message.id} messageId={message.id}>
									<ASMessageBubble
										key={message.id}
										message={message}
										agentName={agentName}
										showAvatar={!isSameAgentRun}
										showTimeMeta={!isSameAgentRun}
										turnEndFinishedAt={turnEndFinishedAt}
										isTurnRunning={isTurnRunning}
										showCompletedToolSummary={showCompletedToolSummary}
										onUserConfirm={onUserConfirm}
									/>
								</MessageScrollerItem>
							);
						})}
						{/* FormCard 是对话流的一部分：放在 messages 末尾，享受
						    MessageScrollerContent 自带的 `gap-6` 给相邻消息的节奏性间距，
						    让它在视觉上明显位于用户当轮气泡下方，而不是 absolute 贴在
						    composer 上方（这会让 margin-top 失控、overflow 出视口）。
						    ConfirmCard / footerSlot 仍走下方的 absolute footer（历史路径不动）。 */}
						{formSlot !== null && formSlot !== undefined && (
							<MessageScrollerItem messageId="__form_pending__" scrollAnchor>
								<div className="w-full max-w-[min(78%,35rem)]">
									<FlipCard visible>{formSlot}</FlipCard>
								</div>
							</MessageScrollerItem>
						)}
					</MessageScrollerContent>
				</MessageScrollerViewport>
				<MessageScrollerButton className="rounded-full" />
				{/* 对话轮次导航条（minimap）：绝对定位在滚动区左上，悬停看摘要、点击跳转 */}
				<MessageNavigator msgs={renderableMsgs} />
			</MessageScroller>
		</MessageScrollerProvider>
	);
};

const MessageScrollArea = React.memo(MessageScrollAreaComponent);
