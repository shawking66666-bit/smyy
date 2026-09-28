import { cn } from '@/lib/utils';

/**
 * Skeleton — 石墨设计语言的骨架屏组件。
 *
 * - shimmer 动画 1.4s 循环（从 -100% 到 100% 的渐变位移）
 * - prefers-reduced-motion 下降级为静态灰块
 * - 通过 `variant` 控制行宽模拟真实结构：
 *   - "text"：标题行（80%/100%/60% 宽）
 *   - "avatar"：圆形头像（40px 方）
 *   - "card"：卡片矩形（100% 宽 + 指定高度）
 *   - "chip"：小圆角标签（60px 宽）
 */
function Skeleton({
	className,
	variant = 'text',
	...props
}: React.ComponentProps<'div'> & { variant?: 'text' | 'avatar' | 'card' | 'chip' }) {
	return (
		<div
			data-slot="skeleton"
			className={cn(
				'relative overflow-hidden rounded-md bg-ink-100',
				'motion-safe:before:absolute motion-safe:before:inset-0',
			'motion-safe:before:bg-gradient-to-r motion-safe:before:from-transparent',
			'motion-safe:before:via-white/70 motion-safe:before:to-transparent',
			'motion-safe:before:animate-[skeleton-shimmer_1.4s_ease-in-out_infinite]',
				variant === 'avatar' && 'size-10 rounded-full',
				variant === 'chip' && 'h-5 w-14 rounded-full',
				variant === 'card' && 'h-24 w-full',
				variant === 'text' && 'h-4 w-full',
				className,
			)}
			{...props}
		/>
	);
}

/**
 * 一组 Skeleton 行，模拟真实文本段落结构。
 * 行宽分布：80% / 100% / 60% / 92% / 72%，形成自然的不均匀段落。
 * 每行间距 12px，最后一行无间距。
 */
function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
	const widths = ['w-4/5', 'w-full', 'w-3/5', 'w-[92%]', 'w-[72%]'];
	return (
		<div className={cn('flex flex-col gap-3', className)}>
			{Array.from({ length: lines }, (_, i) => (
				<Skeleton key={i} className={widths[i % widths.length]} />
			))}
		</div>
	);
}

export { Skeleton, SkeletonText };