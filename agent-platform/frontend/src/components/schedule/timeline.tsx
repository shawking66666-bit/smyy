import { StatusDot, type StatusState } from '@/components/ui/status-dot';
import { cn } from '@/lib/utils';

export type TimelineState = 'ok' | 'warn' | 'run' | 'idle';

export interface TimelineItem {
	time: string;
	title: string;
	desc: string;
	/** 头部状态徽标，如「摘要生成中」（圆点 + 文案） */
	badge?: { state: StatusState; label: string };
	state?: TimelineState;
}

const dotClass: Record<TimelineState, string> = {
	ok: 'bg-semantic-success shadow-1',
	warn: 'bg-semantic-warning shadow-1',
	run: 'bg-semantic-info shadow-1 animate-graphite-pulse',
	idle: 'bg-card shadow-1',
};

/**
 * ScheduleTimeline — 定时任务时间轴（对齐原型 II）。
 *
 * - 左侧竖向时间轴；圆点：完成=绿 / 失败=黄 / 运行=蓝呼吸 / 未来=空心
 * - 每条目给「这次跑了什么」的一句话结论，而非仅 cron
 * - 失败信息附「下一步动作」（调用方在 desc 内以链接呈现）
 * - 运行态呼吸点由 animate-graphite-pulse 驱动，prefers-reduced-motion 下降级静态
 */
export function ScheduleTimeline({
	items,
	className,
}: {
	items: TimelineItem[];
	className?: string;
}) {
	return (
		<div className={cn('relative pl-6', className)}>
			<span className="absolute top-2 bottom-2 left-[5px] w-0.5 bg-ink-200" />
			{items.map((item, i) => (
				<div key={i} className="relative pb-5 pl-4 last:pb-0">
					<span
						className={cn(
							'absolute -left-6 top-1.5 size-3 rounded-full',
							dotClass[item.state ?? 'idle'],
						)}
					/>
					<div className="font-mono text-[11px] text-muted-foreground">{item.time}</div>
					<div className="mt-0.5 flex items-center gap-2.5">
						<span className="text-[14px] font-semibold tracking-[-0.005em] text-ink-900">
							{item.title}
						</span>
						{item.badge && (
							<span className="inline-flex items-center gap-1.5 text-[12px] text-ink-500">
								<StatusDot state={item.badge.state} />
								{item.badge.label}
							</span>
						)}
					</div>
					<div className="mt-0.5 text-[13px] leading-relaxed text-ink-500">{item.desc}</div>
				</div>
			))}
		</div>
	);
}
