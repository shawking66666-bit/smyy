import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

export type StepState = 'done' | 'active' | 'todo';

export interface OnboardingStep {
	label: string;
	state: StepState;
}

/**
 * OnboardingSteps — 四步引导进度条（对齐原型 III）。
 *
 * - 步骤间连接线（ink-200）；末步无连接线
 * - done / active 用墨底白字数字；active 额外 4px 墨环（ring）
 * - 标签：active 加粗墨字，done 次级灰，todo 灰
 */
export function OnboardingSteps({ steps, className }: { steps: OnboardingStep[]; className?: string }) {
	return (
		<div className={cn('mb-6 flex', className)}>
			{steps.map((s, i) => (
				<div key={i} className="relative flex flex-1 items-center gap-2.5 py-3">
					{i < steps.length - 1 && (
						<span className="absolute right-0 top-1/2 h-px w-6 -translate-y-1/2 bg-ink-200" />
					)}
					<span
						className={cn(
							'grid size-6 shrink-0 place-items-center rounded-full text-[12px] font-semibold',
							s.state === 'todo' ? 'bg-ink-100 text-muted-foreground' : 'bg-ink-800 text-white dark:bg-ink-200 dark:text-white',
							s.state === 'active' && 'ring-4 ring-ink-800/10',
						)}
					>
						{i + 1}
					</span>
					<span
						className={cn(
							'whitespace-nowrap text-[12px]',
							s.state === 'active'
								? 'font-semibold text-ink-800'
								: s.state === 'done'
									? 'font-medium text-ink-500'
									: 'font-medium text-muted-foreground',
						)}
					>
						{s.label}
					</span>
				</div>
			))}
		</div>
	);
}

export interface Provider {
	id: string;
	name: string;
	/** 单/双字标记，如 "OA" / "DS" */
	mark: string;
}

/**
 * ProviderGrid — 模型提供商选择网格（对齐原型 III）。
 *
 * - 选中态 = 1.5px 蓝环（与工作流运行节点一致）
 * - 悬停 -1px + shadow-2
 */
export function ProviderGrid({
	providers,
	selectedId,
	onSelect,
	className,
}: {
	providers: Provider[];
	selectedId?: string;
	onSelect?: (id: string) => void;
	className?: string;
}) {
	return (
		<div
			className={cn('grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-2', className)}
		>
			{providers.map((p) => {
				const selected = p.id === selectedId;
				return (
					<button
						key={p.id}
						type="button"
						onClick={() => onSelect?.(p.id)}
						className={cn(
							'flex cursor-pointer flex-col items-center gap-2 rounded-[8px] bg-card p-4 shadow-1 transition-[box-shadow,transform] duration-150 ease-out-quart hover:-translate-y-px hover:shadow-2',
							selected &&
								'shadow-[0_0_0_1.5px_var(--semantic-info),0_4px_8px_rgba(34,42,53,0.05)]',
						)}
					>
						<span className="grid size-8 place-items-center rounded-[6px] bg-ink-100 text-[13px] font-semibold text-ink-600">
							{p.mark}
						</span>
						<span className="text-[12px] font-medium text-ink-600">{p.name}</span>
					</button>
				);
			})}
		</div>
	);
}

/**
 * SetupCard — 引导步骤卡片容器（对齐原型 III：shadow-2 + 28px 内边距）。
 */
export function SetupCard({
	title,
	description,
	children,
	className,
}: {
	title: string;
	description?: string;
	children?: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn('rounded-[12px] bg-card p-7 shadow-2', className)}>
			<div className="text-[18px] font-semibold tracking-[-0.01em] text-ink-900">{title}</div>
			{description && <div className="mb-5 mt-1 text-[13px] text-ink-500">{description}</div>}
			{children}
		</div>
	);
}
