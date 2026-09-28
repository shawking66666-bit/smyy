import { StatusDot } from '@/components/ui/status-dot';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

/**
 * Displays an execution status as a graphite state dot + label
 * （原型原则：状态只用圆点，不用彩色药丸）。
 *
 * @param root0 - Component props.
 * @param root0.className - Optional CSS class.
 * @param root0.status - The execution status to display.
 * @returns A dot + text status row.
 */
export function StatusBadge({
	className,
	status,
}: {
	className?: string;
	status: 'running' | 'completed' | 'failed';
}) {
	const { t } = useTranslation();
	const dot: 'running' | 'success' | 'error' =
		status === 'running' ? 'running' : status === 'completed' ? 'success' : 'error';
	const label =
		status === 'running'
			? t('common.running')
			: status === 'completed'
				? t('common.completed')
				: t('common.failed');
	return (
		<span className={cn('inline-flex items-center gap-1.5 text-[12px] text-ink-600', className)}>
			<StatusDot state={dot} />
			{label}
		</span>
	);
}
