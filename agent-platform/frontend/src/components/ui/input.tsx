import * as React from 'react';

import { cn } from '@/lib/utils';

function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
	return (
		<input
			type={type}
			data-slot="input"
			className={cn(
				'h-8 w-full min-w-0 rounded-sm px-2.5 py-1 text-base outline-none transition-shadow duration-150 ease-out-quart',
				'bg-card shadow-1 placeholder:text-ink-300 dark:placeholder:text-ink-500',
				'focus-visible:shadow-2 focus-visible:ring-3 focus-visible:ring-ring/50',
				'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
				'aria-invalid:ring-3 aria-invalid:ring-destructive/20',
				'file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-ink-500',
				'md:text-sm',
				className,
			)}
			{...props}
		/>
	);
}

export { Input };
