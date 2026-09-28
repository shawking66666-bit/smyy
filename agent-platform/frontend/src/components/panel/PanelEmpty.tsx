import type { LucideIcon } from 'lucide-react';

import { EmptyState } from '@/components/ui/empty-state';
import { cn } from '@/lib/utils';

interface PanelEmptyProps {
	/** Icon communicating the kind of emptiness (no data vs no results). */
	icon: LucideIcon;
	/** Short heading, e.g. "No MCP servers" or "No results". */
	title: string;
	/** Optional secondary explanation line. */
	description?: string;
	className?: string;
}

/**
 * A reusable empty-state for dock panels — 石墨 EmptyState（虚线图标卡）。
 * Fills the remaining vertical space and centers a dashed icon card +
 * title + optional description. Callers distinguish a "no data yet"
 * state from a "search found nothing" state via the {@link icon} and
 * {@link title} they pass.
 *
 * @param icon - The lucide icon to show.
 * @param title - The empty-state heading.
 * @param description - Optional explanatory text.
 * @param className - Extra classes for the wrapper.
 * @returns The centered empty-state element.
 */
export function PanelEmpty({ icon: Icon, title, description, className }: PanelEmptyProps) {
	return (
		<EmptyState
			className={cn('size-full justify-center', className)}
			icon={<Icon />}
			title={title}
			description={description}
		/>
	);
}
