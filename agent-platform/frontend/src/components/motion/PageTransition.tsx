import type { ReactNode } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/**
 * 页面进场过渡：路由切换时内容淡入 + 轻微上移（8px / 240ms，ease-out-quart）。
 *
 * 仅在挂载时触发——`routeKey` 变化会驱动 React 重挂该组件，从而重放进场动画；
 * 不拦截退出态，避免与 React Router 的路由切换产生竞态/闪烁。
 * 尊重 `prefers-reduced-motion`：开启时直接渲染，不做任何位移动画。
 */
export function PageTransition({
	children,
	routeKey,
}: {
	children: ReactNode;
	routeKey: string;
}) {
	const reduce = useReducedMotion();
	if (reduce) return <div key={routeKey} className="h-full">{children}</div>;
	// `h-full` 让 motion.div 在父级（layout 的 flex-1 wrapper）拿到确定高度，
	// 否则它内部的 `<Page h-full>` 父链断了，h-full 解析为 auto，聊天/输入
	// 区域高度失锚，「消息飘到中间、下面一片空白」就是这么来的。详见
	// AdminLayout / SpaceLayout 的内容 wrapper 设计。
	return (
		<motion.div
			key={routeKey}
			className="h-full"
			initial={{ opacity: 0, y: 8 }}
			animate={{ opacity: 1, y: 0 }}
			transition={{ duration: 0.24, ease: [0.25, 1, 0.55, 1] }}
		>
			{children}
		</motion.div>
	);
}
