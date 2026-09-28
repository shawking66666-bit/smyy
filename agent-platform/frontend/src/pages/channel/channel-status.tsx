import type { ChannelStatus } from '@/api';
import { StatusDot } from '@/components/ui/status-dot';
import { useTranslation } from '@/i18n/useI18n';

/**
 * 通道连接状态 → 石墨语义状态点（原型原则：状态只用圆点 + 语义色）。
 * - disabled / stopped → 中性灰点
 * - connecting → 蓝色呼吸点（进行中）
 * - retrying → 琥珀警告点
 * - connected → 绿色成功点
 * - failed → 红色错误点
 */
const DOT: Record<string, 'running' | 'success' | 'warning' | 'error' | 'idle'> = {
	disabled: 'idle',
	stopped: 'idle',
	connecting: 'running',
	retrying: 'warning',
	connected: 'success',
	failed: 'error',
};

/**
 * Connection state for a channel. One source: the enabled flag + the polled
 * runtime status, so the card and the detail panel always agree. A disabled
 * channel reads "disabled" regardless of any stale runtime status.
 */
export function ChannelStatusBadge({
	enabled,
	status,
}: {
	enabled: boolean;
	status?: ChannelStatus | null;
}) {
	const { t } = useTranslation();
	const state = !enabled ? 'disabled' : (status?.state ?? 'connecting');
	const label = state === 'disabled' ? t('common.disabled') : t(`channel.state.${state}`);
	return (
		<span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-600">
			<StatusDot state={DOT[state] ?? 'idle'} />
			{label}
		</span>
	);
}
