import {
	Archive,
	ArchiveRestore,
	ChevronRight,
	Folder,
	Plus,
	Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import type { PlatformSession } from '@/api/platform';
import { Button } from '@/components/ui/button.tsx';
import { Skeleton } from '@/components/ui/skeleton.tsx';
import { Spinner } from '@/components/ui/spinner.tsx';
import type { TreeGroup } from '@/hooks/useConversationTree';
import { useTranslation } from '@/i18n/useI18n';
import { SESSION_RUN_STATE_EVENT } from '@/lib/chat-nav';
import { cn } from '@/lib/utils';

/** 默认折叠态展示的最近会话数；超出折叠进「查看全部」。 */
const PREVIEW = 3;
/** 展开态一次列出的上限，防止单个 agent 上百条会话撑爆侧栏。 */
const MAX_ALL = 50;
const LS_PREFIX = 'wb:sess-tree:';

function readFlag(agentId: string, kind: 'open' | 'all'): boolean {
	try {
		return localStorage.getItem(`${LS_PREFIX}${agentId}:${kind}`) === '1';
	} catch {
		return false;
	}
}

function writeFlag(agentId: string, kind: 'open' | 'all', value: boolean): void {
	try {
		localStorage.setItem(`${LS_PREFIX}${agentId}:${kind}`, value ? '1' : '0');
	} catch {
		// 隐私模式等场景下 localStorage 不可写，忽略即可
	}
}

export interface SessionTreeProps {
	groups: TreeGroup[];
	loading: boolean;
	/** 当前打开的智能体 / 会话（来自路由），用于高亮与自动展开。 */
	activeAgentId?: string;
	activeSessionId?: string;
	/** 正在归档 / 删除的会话 id（禁用该行操作按钮，防连点）。 */
	busyId?: string | null;
	onOpenSession: (agentId: string, sessionId: string) => void;
	onNewSession: (agentId: string) => void;
	onToggleArchive: (group: TreeGroup, session: PlatformSession) => void;
	onRequestDelete: (group: TreeGroup, session: PlatformSession) => void;
}

/**
 * 左侧「对话」区 —— 按智能体分组的会话树。
 *
 * 结构（对齐 2026-09-06 原型）：
 * - 一级 = 智能体：折叠箭头 + Folder + 名称 + 会话数；hover 浮出 ＋ 开新会话
 * - 二级 = 会话行：无前导圆点，按最近活跃降序，默认最新 5 条；
 *   超出折叠进「查看全部 N 条」（展开上限 MAX_ALL，状态记忆在 localStorage）
 * - 折叠 / 展开、5 条 / 全部 两组开关都持久化（带 agentId 前缀）
 * - 底部「已归档 · n」聚合行：跨智能体列出已归档会话，可恢复 / 删除
 */
export function SessionTree({
	groups,
	loading,
	activeAgentId,
	activeSessionId,
	busyId,
	onOpenSession,
	onNewSession,
	onToggleArchive,
	onRequestDelete,
}: SessionTreeProps) {
	const { t } = useTranslation();

	// open / all 两组 UI 开关，initializer 从 localStorage 读
	const [openMap, setOpenMap] = useState<Record<string, boolean>>(() => {
		const acc: Record<string, boolean> = {};
		for (const g of groups) acc[g.agent.id] = readFlag(g.agent.id, 'open');
		return acc;
	});
	const [allMap, setAllMap] = useState<Record<string, boolean>>(() => {
		const acc: Record<string, boolean> = {};
		for (const g of groups) acc[g.agent.id] = readFlag(g.agent.id, 'all');
		return acc;
	});
	const [showArchived, setShowArchived] = useState(false);
	const [runningSessionId, setRunningSessionId] = useState<string | null>(null);
	const scrollRef = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const onRunState = (event: Event) => {
			const detail = (event as CustomEvent<{ sessionId?: string; running?: boolean }>).detail;
			if (!detail?.sessionId) return;
			setRunningSessionId((current) =>
				detail.running ? detail.sessionId! : current === detail.sessionId ? null : current,
			);
		};
		window.addEventListener(SESSION_RUN_STATE_EVENT, onRunState);
		return () => window.removeEventListener(SESSION_RUN_STATE_EVENT, onRunState);
	}, []);

	// 当前会话滚入视野：切换会话、或树刚拉到这条记录时，高亮行可能落在滚动区外。
	// block:'nearest' 只在必要时滚动，不会把已在视野内的行顶来顶去。
	useEffect(() => {
		if (!activeSessionId) return;
		const el = scrollRef.current?.querySelector<HTMLElement>('[data-session-active="true"]');
		el?.scrollIntoView({ block: 'nearest' });
	}, [activeSessionId, activeAgentId, groups]);

	const setOpen = (agentId: string, v: boolean) => {
		setOpenMap((m) => ({ ...m, [agentId]: v }));
		writeFlag(agentId, 'open', v);
	};
	const setAll = (agentId: string, v: boolean) => {
		setAllMap((m) => ({ ...m, [agentId]: v }));
		writeFlag(agentId, 'all', v);
	};

	// 进入某智能体的会话时自动展开它（只在 agent 变化时顶开一次，
	// 之后用户在树上手动折叠不会被当前路由反复顶开）
	const prevActive = useRef<string | undefined>(activeAgentId);
	useEffect(() => {
		if (activeAgentId && activeAgentId !== prevActive.current) {
			setOpen(activeAgentId, true);
			// 未持久化的组（初次挂载后新拉到的）也要展开
			setOpenMap((m) => (m[activeAgentId] ? m : { ...m, [activeAgentId]: true }));
		}
		prevActive.current = activeAgentId;
	}, [activeAgentId]);

	const archivedTotal = groups.reduce((sum, g) => sum + g.archived.length, 0);
	const visibleGroups = groups.filter((g) => g.active.length > 0);

	return (
		<div className="flex min-h-0 flex-1 flex-col">
			<div ref={scrollRef} className="wb-scroll flex-1 overflow-y-auto px-2 pb-2">
				{loading ? (
					<div className="space-y-1 px-2 pt-1">
						<Skeleton className="h-8 w-full" />
						<Skeleton className="h-8 w-full" />
						<Skeleton className="h-8 w-[85%]" />
					</div>
				) : visibleGroups.length === 0 ? (
					<div className="px-3 py-6 text-center text-xs leading-relaxed text-ink-500">
						<p>{t('sessionTree.empty_title')}</p>
						<p className="mt-1 text-ink-500/80">{t('sessionTree.empty_hint')}</p>
					</div>
				) : (
					<div className="space-y-0.5">
						{visibleGroups.map((group) => {
							const agentId = group.agent.id;
							const open = openMap[agentId] ?? false;
							// 当前会话若落在预览区之外，强制展开该组，避免「选中了却看不见高亮」
							const activeIndex =
								agentId === activeAgentId && activeSessionId
									? group.active.findIndex((s) => s.sessionId === activeSessionId)
									: -1;
							const showAll = (allMap[agentId] ?? false) || activeIndex >= PREVIEW;
							const sessionCount = group.active.length;
							const visible = showAll
								? group.active.slice(0, MAX_ALL)
								: group.active.slice(0, PREVIEW);
							const hasMore = sessionCount > PREVIEW;
							const truncated = showAll && sessionCount > MAX_ALL;

							return (
								<div key={agentId}>
									{/* 一级行 */}
									<div
										role="button"
										tabIndex={0}
										onClick={() => setOpen(agentId, !open)}
										onKeyDown={(e) => {
											if (e.key === 'Enter' || e.key === ' ') {
												e.preventDefault();
												setOpen(agentId, !open);
											}
										}}
										aria-expanded={open}
										className="group flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-ink-900 outline-none transition-colors hover:bg-ink-100/70 focus-visible:ring-2 focus-visible:ring-ring/50"
									>
										<ChevronRight
											className={cn(
												'size-3.5 shrink-0 text-ink-400 transition-transform duration-150 ease-out-quart',
												open && 'rotate-90',
											)}
										/>
										<Folder className="size-4 shrink-0 text-ink-500" />
										<span className="min-w-0 flex-1 truncate">{group.agent.name}</span>
										<span className="text-[11px] tabular-nums text-ink-400">{sessionCount}</span>
										<Button
											variant="ghost"
											size="icon-sm"
											tabIndex={-1}
											aria-label={t('sessionTree.new_aria', { name: group.agent.name })}
											onClick={(e) => {
												e.stopPropagation();
												onNewSession(agentId);
											}}
											className="invisible size-6 shrink-0 opacity-0 transition-[opacity,background-color] group-hover:visible group-hover:opacity-100 focus-visible:visible focus-visible:opacity-100"
										>
											<Plus className="size-3.5" />
										</Button>
									</div>

									{/* 二级会话：不做内层限高滚动（2026-09-19 去掉
									    max-h + overflow-y-auto）——内层与外层树区各出一条
									    滚动条形成双层滚动；统一交给外层滚动，「查看全部/
									    收起」按钮跟随列表尾部，长列表一路滚到底即可。 */}
									{open && (
										<div>
											{visible.map((s) => (
												<SessionRow
													key={s.sessionId}
															label={s.title?.trim() || s.summary?.trim() || t('sessionTree.untitled')}
													active={
														agentId === activeAgentId && s.sessionId === activeSessionId
													}
																	busy={busyId === s.sessionId}
																	running={runningSessionId === s.sessionId}
													onOpen={() => onOpenSession(agentId, s.sessionId)}
													onArchive={() => onToggleArchive(group, s)}
													onDelete={() => onRequestDelete(group, s)}
												/>
											))}

{/* 新会话占位：main-uuid 还没落库（首条消息发出前树里查不到），
												    但用户确实「在这个会话里」——给一行高亮占位，避免
												    「树里没有任何选中态」的错觉。落库后占位行自然消失。 */}
											{agentId === activeAgentId && activeSessionId && activeIndex === -1 && (
												<div
													data-session-active="true"
													className="relative flex h-8 items-center rounded-md bg-ink-100 text-ink-900 dark:bg-ink-300 dark:text-white"
												>
													<span className="min-w-0 flex-1 truncate py-0 pl-8 pr-1 text-left text-[13px] font-medium text-ink-900 dark:text-white">
														{t('chat.new_session')}
													</span>
												</div>
											)}
										</div>
									)}
									{open && hasMore && !showAll && (
										<button
											type="button"
											onClick={() => setAll(agentId, true)}
											className="h-7 w-full truncate pl-8 pr-2 text-left text-xs text-ink-500 transition-colors hover:bg-ink-100/70 hover:text-ink-900"
										>
											<span className="tracking-[0.15em] text-ink-300">···</span>{' '}
											{t('sessionTree.expand_all', { n: sessionCount - PREVIEW })}
										</button>
									)}
									{open && hasMore && showAll && (
										<button
											type="button"
											onClick={() => setAll(agentId, false)}
											className="h-7 w-full truncate pl-8 pr-2 text-left text-xs text-ink-500 transition-colors hover:bg-ink-100/70 hover:text-ink-900"
										>
											{t('sessionTree.collapse')}
										</button>
									)}
									{open && truncated && (
										<div className="pl-8 pr-2 py-0.5 text-[11px] text-ink-400">
											{t('sessionTree.only_50')}
										</div>
									)}
								</div>
							);
						})}
					</div>
				)}
			</div>

			{/* 已归档聚合行 */}
			{archivedTotal > 0 && (
				<div className="shrink-0 border-t border-ink-200/70 px-2 py-1.5">
					<button
						type="button"
						onClick={() => setShowArchived((v) => !v)}
						aria-expanded={showArchived}
						className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-xs text-ink-500 transition-colors hover:bg-ink-100/70 hover:text-ink-900"
					>
						<Archive className="size-3.5 shrink-0" />
						<span className="flex-1 truncate text-left">{t('sessionTree.archived')}</span>
						<span className="tabular-nums text-ink-400">{archivedTotal}</span>
					</button>
					{showArchived &&
						groups.map((group) =>
							group.archived.slice(0, MAX_ALL).map((s) => (
								<SessionRow
									key={s.sessionId}
									label={`${group.agent.name} · ${s.title?.trim() || s.summary?.trim() || t('sessionTree.untitled')}`}
									archived
																	busy={busyId === s.sessionId}
																	running={runningSessionId === s.sessionId}
									onOpen={() => onOpenSession(group.agent.id, s.sessionId)}
									onArchive={() => onToggleArchive(group, s)}
									onDelete={() => onRequestDelete(group, s)}
								/>
							)),
						)}
				</div>
			)}
		</div>
	);
}

function SessionRow({
	label,
	active = false,
	archived = false,
	busy = false,
	running = false,
	onOpen,
	onArchive,
	onDelete,
}: {
	label: string;
	active?: boolean;
	archived?: boolean;
	busy?: boolean;
	running?: boolean;
	onOpen: () => void;
	onArchive: () => void;
	onDelete: () => void;
}) {
	const { t } = useTranslation();
	const labelViewportRef = useRef<HTMLSpanElement>(null);
	const labelTextRef = useRef<HTMLSpanElement>(null);
	const [marquee, setMarquee] = useState(false);
	useEffect(() => {
		const update = () => {
			const viewport = labelViewportRef.current;
			const text = labelTextRef.current;
			setMarquee(Boolean(viewport && text && text.scrollWidth > viewport.clientWidth + 2));
		};
		update();
		const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
		if (observer) {
			if (labelViewportRef.current) observer.observe(labelViewportRef.current);
			if (labelTextRef.current) observer.observe(labelTextRef.current);
		}
		return () => observer?.disconnect();
	}, [label]);
	return (
		<div
			data-session-active={active ? 'true' : undefined}
			className={cn(
				// relative 供选中态的左侧强调竖条定位
				'group relative flex h-8 items-center rounded-md transition-colors',
				'focus-within:bg-ink-100/70 hover:bg-ink-100/70',
				// 选中态：背景实色比 hover 的 70% 透明再深一档（用户口径「比悬浮
				// 稍微深一点」），配左侧 3px 竖条 + ink-900 文字够醒目，无需 shadow。
				active && 'bg-ink-100 text-ink-900 dark:bg-ink-300 dark:text-white',
			)}
		>
			<button
				type="button"
				onClick={onOpen}
				aria-label={t('sessionTree.open_aria', { label })}
				aria-current={active ? 'true' : undefined}
				className={cn(
					'min-w-0 flex-1 truncate rounded-md py-0 pl-8 pr-1 text-left text-[13px] outline-none transition-colors flex items-center',
					active
						? 'font-medium text-ink-900 dark:text-white'
						: 'text-ink-700 hover:text-ink-900',
					archived && !active && 'text-ink-400 hover:text-ink-700',
				)}
			>
				<span ref={labelViewportRef} className="wb-session-label-viewport min-w-0 flex-1">
					<span ref={labelTextRef} className={cn('wb-session-label', marquee && 'wb-session-label-marquee')}>
						<span>{label}</span>
						{marquee && <span aria-hidden="true">{label}</span>}
					</span>
				</span>
				{running && <Spinner className="ml-1 size-3 shrink-0 text-primary" aria-label="运行中" />}
			</button>
			<span className="flex shrink-0 items-center gap-0.5 pr-1">
				<Button
					variant="ghost"
					size="icon-sm"
					disabled={busy}
					onClick={onArchive}
					aria-label={
						archived
							? t('sessionTree.restore_aria', { label })
							: t('sessionTree.archive_aria', { label })
					}
					className="invisible size-6 text-ink-500 opacity-0 transition-[opacity] hover:bg-ink-200/50 hover:text-ink-900 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 max-sm:visible max-sm:opacity-100"
				>
					{archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
				</Button>
				<Button
					variant="ghost"
					size="icon-sm"
					disabled={busy}
					onClick={onDelete}
					aria-label={t('sessionTree.delete_aria', { label })}
					className="invisible size-6 text-ink-500 opacity-0 transition-[opacity] hover:bg-ink-200/50 hover:text-semantic-error group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 max-sm:visible max-sm:opacity-100"
				>
					<Trash2 className="size-3.5" />
				</Button>
			</span>
		</div>
	);
}
