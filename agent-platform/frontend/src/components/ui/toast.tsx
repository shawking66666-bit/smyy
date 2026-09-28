import type { ReactNode } from 'react';
import { XIcon } from 'lucide-react';

import { cn } from '@/lib/utils';

export type ToastVariant = 'success' | 'error' | 'info';

const dotByVariant: Record<ToastVariant, string> = {
	success: 'bg-semantic-success',
	error: 'bg-semantic-error',
	info: 'bg-semantic-info',
};

/**
 * Toast — 石墨「通知」组件（对齐原型 III）。
 *
 * 原则：白底（深色为卡片底）+ shadow-3 浮起；状态靠「左圆点」而非彩色整块；
 * 右下角堆叠（由 ToastStack 承载定位）。error 类通常需手动关闭。
 *
 * 颜色引用语义令牌，浅色/深色自动反转。
 */
export function Toast({
	variant = 'info',
	message,
	onClose,
	className,
}: {
	variant?: ToastVariant;
	message: ReactNode;
	onClose?: () => void;
	className?: string;
}) {
	return (
		<div
			className={cn(
				'flex min-w-[320px] items-center gap-2.5 rounded-[8px] bg-card px-4 py-3 text-[13px] shadow-3',
				className,
			)}
			role="status"
		>
			<span className={cn('size-2 shrink-0 rounded-full', dotByVariant[variant])} />
			<span className="font-medium text-ink-800">{message}</span>
			{onClose && (
				<button
					type="button"
					onClick={onClose}
					aria-label="关闭"
					className="ml-auto cursor-pointer text-base leading-none text-ink-300 transition-colors hover:text-ink-600 dark:text-ink-500"
				>
					<XIcon className="size-4" />
				</button>
			)}
		</div>
	);
}

/**
 * ToastStack — 石墨 Toast 堆叠容器（对齐原型 III：右下角，列向 gap-8px）。
 * 具体定位（fixed bottom-right）由调用方包裹控制。
 */
export function ToastStack({ children, className }: { children: ReactNode; className?: string }) {
	return <div className={cn('flex flex-col gap-2', className)}>{children}</div>;
}
