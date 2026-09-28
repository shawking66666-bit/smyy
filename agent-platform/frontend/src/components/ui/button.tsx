import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';

import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const buttonVariants = cva(
	"group/button inline-flex shrink-0 items-center justify-center rounded-sm border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap outline-none select-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
	{
		variants: {
			variant: {
				default:
				'bg-primary text-primary-foreground shadow-[inset_0_2px_0_rgba(255,255,255,0.15)] transition-[opacity,transform] duration-150 ease-out-quart hover:opacity-80 hover:-translate-y-px active:translate-y-px',
				outline:
					'shadow-1 bg-background text-ink-600 hover:shadow-2 hover:text-ink-800 active:translate-y-px transition-shadow duration-150 ease-out-quart dark:bg-input/30 dark:hover:bg-input/50',
				secondary:
					'shadow-1 bg-secondary text-secondary-foreground hover:shadow-2 hover:-translate-y-px active:translate-y-px transition-[shadow,transform] duration-150 ease-out-quart',
				ghost: 'text-ink-600 hover:bg-ink-100 hover:text-ink-800 transition-colors duration-150 ease-out-quart aria-expanded:bg-ink-100 aria-expanded:text-ink-800',
				destructive:
					'bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:ring-3 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40 transition-colors duration-150 ease-out-quart',
				link: 'text-semantic-link underline-offset-4 hover:underline transition-colors duration-150',
			},
			size: {
				default:
					'h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
				xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-sm has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
				sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-sm has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
				lg: 'h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
				icon: 'size-8',
				'icon-xs':
					"size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-sm [&_svg:not([class*='size-'])]:size-3",
				'icon-sm':
					"size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-sm [&_svg:not([class*='size-'])]:size-3.5",
				'icon-lg': 'size-9',
			},
		},
		defaultVariants: {
			variant: 'default',
			size: 'default',
		},
	},
);

function Button({
	className,
	variant = 'default',
	size = 'default',
	asChild = false,
	tooltip = undefined,
	...props
}: React.ComponentProps<'button'> &
	VariantProps<typeof buttonVariants> & {
		asChild?: boolean;
		tooltip?: string;
	}) {
	const Comp = asChild ? Slot.Root : 'button';

	if (tooltip === undefined) {
		return (
			<Comp
				data-slot="button"
				data-variant={variant}
				data-size={size}
				className={cn(buttonVariants({ variant, size, className }))}
				{...props}
			/>
		);
	}

	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<Comp
					data-slot="button"
					data-variant={variant}
					data-size={size}
					className={cn(buttonVariants({ variant, size, className }))}
					{...props}
				/>
			</TooltipTrigger>
			<TooltipContent>{tooltip}</TooltipContent>
		</Tooltip>
	);
}

export { Button, buttonVariants };
