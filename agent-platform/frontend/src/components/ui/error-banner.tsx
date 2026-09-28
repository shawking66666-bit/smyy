import type { ReactNode } from 'react';
import { TriangleAlertIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

/**
 * ErrorBanner — 石墨「错误条」组件（对齐原型 III）。
 *
 * 原则：错误永远附「下一步动作」(actions)，不遮挡、不弹窗、不满色红底。
 * - 浅红底（4% 透明度）+ 1px 红描边（15% 透明度）——比 shadcn alert 更克制
 * - 左侧语义红图标，标题用墨色阶 900，描述用次级灰
 *
 * 颜色引用语义令牌：浅色 #dc2626 / 深色 #f87171 自动反转。
 */
export function ErrorBanner({
	title,
	description,
	icon,
	actions,
	className,
}: {
	title: string;
	description?: string;
	icon?: ReactNode;
	actions?: ReactNode;
	className?: string;
}) {
	return (
		<div
			role="alert"
			className={cn(
				'flex items-start gap-3 rounded-[8px] bg-semantic-error/[0.04] p-3 ring-1 ring-semantic-error/15',
				className,
			)}
		>
			<div className="mt-px size-[18px] shrink-0 text-semantic-error [&_svg]:size-[18px] [&_svg]:stroke-[1.8] [&_svg]:fill-none">
				{icon ?? <TriangleAlertIcon />}
			</div>
			<div className="min-w-0 flex-1">
				<div className="text-[13px] font-semibold text-ink-900">{title}</div>
				{description && (
					<div className="mt-0.5 text-[12px] leading-relaxed text-ink-500">{description}</div>
				)}
				{actions && <div className="mt-2 flex items-center gap-2">{actions}</div>}
			</div>
		</div>
	);
}
