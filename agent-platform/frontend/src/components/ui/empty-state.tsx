import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * EmptyState — 石墨「空状态」组件（对齐原型 III）。
 *
 * 原则：每个空都有「下一步动作」(action)，而不是只说「暂无数据」。
 * - 虚线描边图标卡（dashed border），不填充、不插画
 * - 标题用墨色阶 900，描述用次级灰
 * - 下方 CTA 由调用方注入（通常为 Button）
 *
 * 半径用原型刻度 12px（r-lg），颜色全部引用墨色阶令牌。
 */
export function EmptyState({
	icon,
	title,
	description,
	action,
	className,
}: {
	icon?: ReactNode;
	title: string;
	description?: string;
	action?: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn('flex flex-col items-center px-6 py-12 text-center', className)}>
			{icon !== undefined && (
				<div className="mb-4 grid size-14 place-items-center rounded-[12px] border-2 border-dashed border-ink-200 text-ink-300 dark:border-ink-500 dark:text-ink-500 [&_svg]:size-6 [&_svg]:stroke-[1.5] [&_svg]:fill-none">
					{icon}
				</div>
			)}
			<div className="font-heading text-[15px] font-semibold tracking-tight text-ink-900">
				{title}
			</div>
			{description && (
				<p className="mt-1 max-w-[36ch] text-[13px] leading-relaxed text-muted-foreground">
					{description}
				</p>
			)}
			{action && <div className="mt-4">{action}</div>}
		</div>
	);
}
