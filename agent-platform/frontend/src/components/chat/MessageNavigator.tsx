import type { Msg, TextBlock } from '@agentscope-ai/agentscope/message';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';


import { normalizeAttachedFileBlocks, stripRefsFromText } from '@/components/chat/attachments';
import { visibleAssistantText } from '@/components/chat/message-visibility';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * 对话消息导航条（minimap，2026-09-12）。
 *
 * <p>对话区左侧边缘一列短横线：每个用户轮次一条，悬停显示该轮摘要，
 * 点击滚动跳转到对应消息；当前视口内的轮次高亮。长会话（本平台实测
 * 160+ 条消息）靠它快速定位与回溯，而不必反复滚动。</p>
 *
 * <p>定位基础：MessageScrollerItem 输出 {@code data-message-id}，滚动容器为
 * {@code [data-slot='message-scroller-viewport']}。</p>
 *
 * <p>悬停用容器级命中（取最近刻度）+ 250ms 防抖：沿刻度快速滑动只走波浪、
 * 不弹提示；停留 250ms 才展开 tooltip。波浪与 tooltip 共用同一 hoveredIndex，
 * 避免「刻度已拉长但提示不显示」的边界不一致。</p>
 */
export function MessageNavigator({
	msgs,
	className,
}: {
	msgs: Msg[];
	className?: string;
}) {
	const [activeId, setActiveId] = useState<string | null>(null);
	// 滑动波浪：悬停刻度最长，上下各 2 条依次递减（详见 tickWidth）
	const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
	// 防抖后真正展开 tooltip 的刻度；与 hoveredIndex 分离，
	// 快速滑过时只走波浪、不弹提示
	const [openIndex, setOpenIndex] = useState<number | null>(null);
	const navRef = useRef<HTMLDivElement | null>(null);
	const openTimerRef = useRef<number | null>(null);

	// 每个用户轮次一条锚点：id + 摘要（用户提问 + 助手首条可见回复）
	const turns = useMemo(() => {
		const out: Array<{ id: string; userText: string; replyText: string }> = [];
		for (let i = 0; i < msgs.length; i++) {
			const m = msgs[i];
			if (m.role !== 'user') continue;
			// 轮次导航的 label / tooltip 只展示正文：附件引用（@uploads/…）与框架展开块
			// （<attached_file>…）都不该出现在这里——否则刻度 tooltip 会显示一长串路径
			// 甚至整份文件内容（2026-09-12 实测：导轨按钮文案里出现 @uploads/<uuid>）。
			const userText = stripRefsFromText(
				normalizeAttachedFileBlocks(
					m.content
						.filter((b): b is TextBlock => b.type === 'text')
						.map((b) => b.text ?? '')
						.join(' ')
						.trim(),
				),
			);
			// 跳过系统注入（异步通知/停滞自检/压缩摘要），它们不是用户轮次
			if (!userText || userText.startsWith('[') || userText.startsWith('（用户')) continue;
			let replyText = '';
			for (let j = i + 1; j < msgs.length && msgs[j].role !== 'user'; j++) {
				const text = msgs[j].content
					.filter((b): b is TextBlock => b.type === 'text')
					.map((b) => visibleAssistantText(b.text) ?? '')
					.join(' ')
					.trim();
				if (text) {
					replyText = text;
					break;
				}
			}
			out.push({ id: m.id, userText, replyText });
		}
		return out;
	}, [msgs]);

	/**
	 * 滑动波浪宽度：悬停刻度最长，向上/下每条依次递减两档后回到基础长度。
	 * 距离 0 → 28px，±1 → 22px，±2 → 16px，其余 → 12px。
	 */
	const tickWidth = (index: number): number => {
		if (hoveredIndex === null) return 12;
		const d = Math.abs(index - hoveredIndex);
		if (d === 0) return 28;
		if (d === 1) return 22;
		if (d === 2) return 16;
		return 12;
	};

	const clearOpenTimer = useCallback(() => {
		if (openTimerRef.current !== null) {
			window.clearTimeout(openTimerRef.current);
			openTimerRef.current = null;
		}
	}, []);

	/**
	 * 容器级命中判定：按鼠标 y 取最近刻度。
	 *
	 * <p>此前逐刻度 mouseenter 判定，而刻度热区仅 2px 高——鼠标轻微抖动即
	 * 离开热区，波浪已拉长但 Radix 的 250ms 防抖尚未到点就被关闭，表现为
	 * 「刻度拉长了 tooltip 却不显示」。改为整条导航条范围内命中最近刻度，
	 * 波浪与 tooltip 用同一份 hoveredIndex，边界行为一致。</p>
	 */
	const handlePointerMove = useCallback(
		(e: React.PointerEvent<HTMLDivElement>) => {
			const nav = navRef.current;
			if (!nav) return;
			const ticks = [...nav.querySelectorAll('button')];
			if (ticks.length === 0) return;
			const y = e.clientY;
			let best = 0;
			let bestDist = Number.POSITIVE_INFINITY;
			ticks.forEach((tick, i) => {
				const r = tick.getBoundingClientRect();
				const d = Math.abs(y - (r.top + r.height / 2));
				if (d < bestDist) {
					bestDist = d;
					best = i;
				}
			});
			if (best === hoveredIndex) return;
			setHoveredIndex(best);
			setOpenIndex(null);
			clearOpenTimer();
			openTimerRef.current = window.setTimeout(() => setOpenIndex(best), 250);
		},
		[hoveredIndex, clearOpenTimer],
	);

	const handlePointerLeave = useCallback(() => {
		clearOpenTimer();
		setHoveredIndex(null);
		setOpenIndex(null);
	}, [clearOpenTimer]);

	useEffect(() => clearOpenTimer, [clearOpenTimer]);

	const scrollTo = useCallback((id: string) => {
		const el = document.querySelector(`[data-message-id="${id}"]`);
		el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}, []);

	// 当前激活轮次：滚动时取视口内最靠上的锚点
	useEffect(() => {
		const viewport = document.querySelector("[data-slot='message-scroller-viewport']");
		if (!viewport || turns.length === 0) return;
		const compute = () => {
			const vpTop = viewport.getBoundingClientRect().top;
			let current: string | null = null;
			for (const turn of turns) {
				const el = document.querySelector(`[data-message-id="${turn.id}"]`);
				if (!el) continue;
				if (el.getBoundingClientRect().top - vpTop <= 24) {
					current = turn.id;
				} else {
					break;
				}
			}
			setActiveId(current ?? turns[0].id);
		};
		compute();
		viewport.addEventListener('scroll', compute, { passive: true });
		return () => viewport.removeEventListener('scroll', compute);
	}, [turns]);

	if (turns.length < 2) return null;

	return (
		<div
			ref={navRef}
			className={cn(
				'absolute left-1.5 top-1/2 z-20 flex -translate-y-1/2 flex-col items-start gap-[7px] py-1',
				className,
			)}
			data-slot="message-navigator"
			role="navigation"
			aria-label="对话轮次导航"
			onPointerMove={handlePointerMove}
			onPointerLeave={handlePointerLeave}
		>
			{turns.map((turn, index) => {
				const active = turn.id === activeId;
				return (
					<Tooltip key={turn.id} open={openIndex === index}>
						<TooltipTrigger asChild>
							<button
								type="button"
								onClick={() => scrollTo(turn.id)}
								aria-label={turn.userText.slice(0, 40)}
								aria-current={active ? 'true' : undefined}
								// 热区宽度固定（= 最长刻度 28px）：Radix 以锚点宽度定位 tooltip，
								// 若锚点随波浪变宽，打开时记录的宽度会失效 → tooltip 与刻度贴住
								// 甚至重叠（实测 gap=-1px）。宽度变化只交给内层线条。
								className="flex h-[2px] w-7 items-center justify-start"
							>
								<span
									style={{ width: tickWidth(index) }}
									className={cn(
										'h-[2px] rounded-full transition-[width,background-color] duration-150 ease-out',
										// 长度是滑动波浪（变长、不变粗）；颜色仅区分当前视口轮次
										active
											? 'bg-ink-500'
											: hoveredIndex === index
												? 'bg-ink-900'
												: 'bg-ink-200',
									)}
								/>
							</button>
						</TooltipTrigger>
						<TooltipContent
							side="right"
							sideOffset={10}
							showArrow={false}
							className="max-w-[22rem]"
						>
							{/* 深色 tooltip 底：正文跟随默认 text-background（浅色），
							    副文本用同色降透明度——此前写死 text-ink-400 在深底上不可读 */}
							<div className="space-y-1 text-left">
								<div className="line-clamp-2 font-medium">
									{turn.userText.slice(0, 120)}
								</div>
								{turn.replyText ? (
									<div className="line-clamp-3 opacity-70">
										{turn.replyText.slice(0, 200)}
									</div>
								) : null}
							</div>
						</TooltipContent>
					</Tooltip>
				);
			})}
		</div>
	);
}
