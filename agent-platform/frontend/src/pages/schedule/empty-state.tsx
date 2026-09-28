import { Calendar } from 'lucide-react';
import type { ReactNode } from 'react';

import { EmptyState as GraphiteEmptyState } from '@/components/ui/empty-state';
import { useTranslation } from '@/i18n/useI18n';

interface EmptyStateProps {
	title?: string;
	description?: string;
	action?: ReactNode;
}

/**
 * Empty state component for schedule page — 委托给石墨 EmptyState
 * （虚线图标卡 + 标题 + 描述 + CTA，对齐原型 III）。
 *
 * @param root0 - Component props
 * @param root0.title - Title text
 * @param root0.description - Description text
 * @param root0.action - Action element (e.g., button)
 * @returns EmptyState component
 */
export function EmptyState({ title, description, action }: EmptyStateProps) {
	const { t } = useTranslation();

	return (
		<GraphiteEmptyState
			className="size-full"
			icon={<Calendar />}
			title={title || t('schedule.noSchedules')}
			description={description || t('schedule.noSchedulesDescription')}
			action={action}
		/>
	);
}
