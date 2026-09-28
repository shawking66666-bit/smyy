import type { ReactNode } from 'react';

import { StatusDot, type StatusState } from '@/components/ui/status-dot';
import { cn } from '@/lib/utils';

export interface AgentCardData {
	/** 单字标记，如「析」「文」 */
	mark: string;
	/** alt 风格：浅底墨字（用于官方/次重要）；默认墨底白字 */
	markAlt?: boolean;
	name: string;
	/** 版本 + 来源，如 "v2.1 · 官方" */
	version: string;
	description: string;
	tags?: string[];
	/** 状态点 + 文案；不传且无标签时不展示状态（底部区域让位给标签） */
	status?: { state: StatusState; label: string };
	/** 草稿占位：无标签、无状态时在底部显示「草稿」文本 */
	draft?: boolean;
	/** 右侧统计，如 ["1.2k 会话", "★ 4.8"] */
	stats?: string[];
	onClick?: () => void;
}

/**
 * AgentCard — 智能体 Hub 卡片（对齐原型 II）。
 *
 * - ac-mark：墨底白字 / alt 浅底墨字（shadow-1）
 * - 悬停浮起 -2px 并升级 shadow-2 → shadow-3（与卡片层级一致）
 * - 底部区域（分隔线下）展示标签数据，优先级：标签 > 状态 > 草稿；
 *   四者皆无时不渲染底部行（不留空分隔线）
 * - 信息密度刻意压低：名字 / 一句话 / 底部标签
 */
export function AgentCard({
	mark,
	markAlt,
	name,
	version,
	description,
	tags,
	status,
	draft,
	stats,
	onClick,
}: AgentCardData) {
	const hasTags = !!tags && tags.length > 0;
	const hasStats = !!stats && stats.length > 0;
	const hasFooter = hasTags || !!status || !!draft || hasStats;
	return (
		<div
			role="button"
			tabIndex={0}
			onClick={onClick}
			className="group flex h-full cursor-pointer flex-col rounded-[12px] bg-card p-5 shadow-2 transition-[box-shadow,transform] duration-150 ease-out-quart hover:-translate-y-0.5 hover:shadow-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
		>
			{/* 头部区 — 固定高度：ac-mark 40px + 标题/版本单行截断 */}
			<div className="flex items-center gap-3">
				<div
					className={cn(
						'grid size-10 shrink-0 place-items-center rounded-[8px] text-[16px] font-semibold tracking-[-0.04em]',
						markAlt ? 'bg-ink-100 text-ink-800 shadow-1' : 'bg-ink-800 text-white dark:bg-ink-200 dark:text-white',
					)}
				>
					{mark}
				</div>
				<div className="min-w-0 flex-1">
					<div className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink-900">
						{name}
					</div>
					<div className="truncate font-mono text-[11px] text-muted-foreground">{version}</div>
				</div>
			</div>

			{/* 描述区 — 固定两行高度（13px × 1.625 ≈ 42px），超长截断 */}
			<p className="mt-3 line-clamp-2 min-h-[42px] text-[13px] leading-relaxed text-ink-500">
				{description}
			</p>

			{/* 底部区 — mt-auto 推到底部对齐，固定高度；展示标签数据（> 状态 > 草稿） */}
			{hasFooter && (
				<div className="mt-auto flex items-center gap-2 border-t border-ink-100 pt-3">
					{hasTags ? (
						<div className="flex min-w-0 flex-wrap items-center gap-1.5 overflow-hidden">
							{tags!.map((t) => (
								<span
									key={t}
									className="rounded-full bg-ink-100 px-2 py-0.5 font-mono text-[10px] tracking-[0.05em] text-ink-500"
								>
									{t}
								</span>
							))}
						</div>
					) : status ? (
						<span className="inline-flex items-center gap-1.5 text-[12px] text-ink-500">
							<StatusDot state={status.state} />
							{status.label}
						</span>
					) : (
						draft && <span className="text-[12px] text-muted-foreground">草稿</span>
					)}
					{hasStats && (
						<div className="ml-auto flex items-center gap-2">
							{stats!.map((s) => (
								<span key={s} className="truncate font-mono text-[11px] text-muted-foreground">
									{s}
								</span>
							))}
						</div>
					)}
				</div>
			)}
		</div>
	);
}

/**
 * HubGrid — 智能体网格容器（对齐原型 II：auto-fill minmax(300px,1fr)，gap 16px）。
 */
export function HubGrid({ children, className }: { children: ReactNode; className?: string }) {
	return (
		<div
			className={cn(
				'grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4',
				className,
			)}
		>
			{children}
		</div>
	);
}
