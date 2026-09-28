import { cn } from '@/lib/utils';

/**
 * StatusDot — 石墨设计语言的状态圆点系统。
 *
 * 对齐高保真原型「状态只用圆点」：语义色仅以圆点形式出现，不做大面积填充。
 * - running：唯一彩色（链接蓝）+ 呼吸光晕（animate-ping），对应 Motion 规范的「运行态呼吸点」
 * - success / warning / error：平实实心圆点（无光晕，区别于运行态）
 * - idle / neutral：墨灰点，用于「未开始 / 草稿 / 中断」等中性状态
 *
 * 颜色全部引用语义令牌（semantic-*），与浅色 / 深色主题自动反转。
 */
export type StatusState = 'running' | 'success' | 'warning' | 'error' | 'idle' | 'neutral';

const colorByState: Record<StatusState, string> = {
	running: 'bg-semantic-info',
	success: 'bg-semantic-success',
	warning: 'bg-semantic-warning',
	error: 'bg-semantic-error',
	idle: 'bg-ink-300',
	neutral: 'bg-ink-300',
};

function StatusDot({
	state = 'idle',
	className,
}: {
	state?: StatusState;
	className?: string;
}) {
	/** 运行态呼吸点：原型 `box-shadow: 0 0 0 3px rgba(0,153,255,.15)` */
	if (state === 'running') return <span className={cn('inline-flex size-1.5 shrink-0 rounded-full', colorByState[state], 'shadow-[0_0_0_3px_rgba(0,153,255,0.15)]', className)} />;

	return (
		<span
			className={cn('inline-flex size-1.5 shrink-0 rounded-full', colorByState[state], className)}
		/>
	);
}

export { StatusDot };
