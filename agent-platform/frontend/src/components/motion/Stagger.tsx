import type { ReactNode } from 'react';
import { motion, useReducedMotion, type Variants } from 'framer-motion';

const container: Variants = {
	hidden: {},
	show: { transition: { staggerChildren: 0.04, delayChildren: 0.02 } },
};

const item: Variants = {
	hidden: { opacity: 0, y: 8 },
	show: {
		opacity: 1,
		y: 0,
		transition: { duration: 0.24, ease: [0.25, 1, 0.55, 1] },
	},
};

/**
 * 列表/卡片错落入场容器：子元素需用 `<StaggerItem>` 包裹以承接 `staggerChildren`。
 * 仅在挂载时触发一次（不随数据 refetch 重放），避免列表刷新时反复闪烁。
 * 尊重 `prefers-reduced-motion`：开启时退化为静态渲染。
 */
export function Stagger({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	const reduce = useReducedMotion();
	if (reduce) return <div className={className}>{children}</div>;
	return (
		<motion.div className={className} variants={container} initial="hidden" animate="show">
			{children}
		</motion.div>
	);
}

export function StaggerItem({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	const reduce = useReducedMotion();
	if (reduce) return <div className={className}>{children}</div>;
	return (
		<motion.div className={className} variants={item}>
			{children}
		</motion.div>
	);
}
