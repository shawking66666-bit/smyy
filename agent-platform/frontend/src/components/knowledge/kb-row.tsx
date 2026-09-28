import type { ReactNode } from 'react';

import { StatusDot, type StatusState } from '@/components/ui/status-dot';
import { cn } from '@/lib/utils';

export interface KbRowData {
	/** 文档类型标记，如 "PDF" / "CSV" / "MD" / "WEB" */
	kind: string;
	title: string;
	/** 元信息，如 "2.4 MB · 318 切片 · 更新于 8 分钟前" */
	meta: string;
	/** 状态列圆点 + 文案；不传则不显示状态列（失败行也仅红点 + 文案，不标红底） */
	status?: { state: StatusState; label: string };
	/** 行尾操作（如「···」菜单） */
	action?: ReactNode;
	onClick?: () => void;
}

/**
 * KbRow — 知识库行式列表项（对齐原型 II）。
 *
 * - 行式（档案柜而非画廊）：图标 + 标题 + 元信息 + 状态列 + 操作
 * - 悬停仅上浮 1px 并加深阴影（与卡片的 -2px 形成层级差：可进入的重，可点击的轻）
 * - 失败行保留白底，仅状态列红点 + 说明文案
 */
export function KbRow({ kind, title, meta, status, action, onClick }: KbRowData) {
	return (
		<div
			role="button"
			tabIndex={0}
			onClick={onClick}
			className={cn(
				'grid cursor-pointer items-center gap-3.5 rounded-[8px] bg-card px-4 py-3 shadow-1 transition-[box-shadow,transform] duration-150 ease-out-quart hover:-translate-y-px hover:shadow-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
				status ? 'grid-cols-[36px_1fr_auto_auto]' : 'grid-cols-[36px_1fr_auto]',
			)}
		>
			<div className="grid size-[34px] shrink-0 place-items-center rounded-[6px] bg-ink-100 font-mono text-[10px] font-semibold text-ink-500">
				{kind}
			</div>
			<div className="min-w-0">
				<div className="truncate text-[14px] font-medium tracking-[-0.005em] text-ink-900">
					{title}
				</div>
				<div className="mt-0.5 font-mono text-[11px] text-muted-foreground">{meta}</div>
			</div>
			{status && (
				<div className="flex items-center gap-2 text-[12px] text-ink-500">
					<StatusDot state={status.state} />
					{status.label}
				</div>
			)}
			{action && <div className="ml-1">{action}</div>}
		</div>
	);
}

/**
 * KbList — 知识库行式列表容器（对齐原型 II：列向 gap 8px）。
 */
export function KbList({ children, className }: { children: ReactNode; className?: string }) {
	return (
		<div className={cn('flex flex-col gap-2', className)}>{children}</div>
	);
}
