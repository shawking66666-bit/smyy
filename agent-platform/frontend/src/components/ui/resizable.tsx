import * as React from 'react';
import * as ResizablePrimitive from 'react-resizable-panels';

import { cn } from '@/lib/utils';

function ResizablePanelGroup({ className, ...props }: ResizablePrimitive.GroupProps) {
	return (
		<ResizablePrimitive.Group
			data-slot="resizable-panel-group"
			className={cn('flex h-full w-full aria-[orientation=vertical]:flex-col', className)}
			{...props}
		/>
	);
}

function ResizablePanel({ ...props }: ResizablePrimitive.PanelProps) {
	return <ResizablePrimitive.Panel data-slot="resizable-panel" {...props} />;
}

/**
 * 可拖拽分隔条（2026-09-17 按反馈重做交互）。
 *
 * 反馈两件事：① 悬浮时分不出这根线是不是能拖；② 拖宽度时左列（聊天）的内容
 * 会跟着上/下滚，「操作冲突」。
 *
 * ② 的根因：可见线与命中区原本都压在同一根 1px 上，而库实际用于抓取的命中带是
 * 按 resizeTargetMinimumSize.fine（默认 10px）**居中**膨胀出来的——它左右各 5px，
 * 正好盖住左列紧贴分隔线的滚动条。想拖宽度的人稍一偏就打到了滚动条上，于是
 * 聊天内容跟着滚。这里把元素本身做成一整块透明抓取区（默认 `w-2` = 8px，可见线
 * 由 `before` 居中绘制），命中带基本落在右侧面板一侧，滚动条重新只负责滚动。
 *
 * ① 靠 hover / 拖拽两态高亮：hover 时线加粗变深、身后一条淡色带点亮；拖拽中
 * 保持更明显的点亮，松手复原。Safari 会把被点过的 `div[tabindex]` 焦点环常驻
 * 在分割线上（一条突兀的蓝线），所以鼠标交互结束时主动交还焦点——键盘 Tab 依然
 * 能聚焦并用方向键调整。
 */
function ResizableHandle({
	withHandle,
	className,
	onPointerDown,
	...props
}: ResizablePrimitive.SeparatorProps & {
	withHandle?: boolean;
}) {
	const elRef = React.useRef<HTMLDivElement | null>(null);
	const [dragging, setDragging] = React.useState(false);

	// 拖拽期间锁掉全局文本选择：指针划到正文上不会拉起选区（选区的自动滚动
	// 会把信息流一起拖走，等于和「调宽度」抢鼠标）。松手 / 取消即恢复原值。
	React.useEffect(() => {
		if (!dragging) return;
		const style = document.body.style;
		const prevUserSelect = style.getPropertyValue('user-select');
		const prevWebkitUserSelect = style.getPropertyValue('-webkit-user-select');
		style.setProperty('user-select', 'none');
		style.setProperty('-webkit-user-select', 'none');
		const stop = () => {
			setDragging(false);
			const el = elRef.current;
			if (el && document.activeElement === el) el.blur();
		};
		window.addEventListener('pointerup', stop);
		window.addEventListener('pointercancel', stop);
		return () => {
			if (prevUserSelect) style.setProperty('user-select', prevUserSelect);
			else style.removeProperty('user-select');
			if (prevWebkitUserSelect) {
				style.setProperty('-webkit-user-select', prevWebkitUserSelect);
			} else {
				style.removeProperty('-webkit-user-select');
			}
			window.removeEventListener('pointerup', stop);
			window.removeEventListener('pointercancel', stop);
		};
	}, [dragging]);

	return (
		<ResizablePrimitive.Separator
			data-slot="resizable-handle"
			elementRef={elRef}
			data-dragging={dragging ? 'true' : undefined}
			onPointerDown={(event) => {
				setDragging(true);
				onPointerDown?.(event);
			}}
			className={cn(
				// 抓取区：透明、够宽（8px），可见线居中绘制
				'group relative flex w-2 shrink-0 touch-none select-none items-center justify-center bg-transparent ring-offset-background',
				// 可见分隔线（1px）
				'before:absolute before:inset-y-0 before:left-1/2 before:w-px before:-translate-x-1/2 before:rounded-full before:bg-border before:transition-[background-color,width] before:duration-150',
				// 高亮带：hover / 拖拽时淡入，明确「这里可以拖」
				'after:absolute after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2 after:rounded-full after:bg-foreground/5 after:opacity-0 after:transition-opacity after:duration-150',
				'hover:before:bg-foreground/35 hover:after:opacity-100',
				'data-[dragging=true]:before:w-0.5 data-[dragging=true]:before:bg-foreground/55',
				'data-[dragging=true]:after:bg-foreground/10 data-[dragging=true]:after:opacity-100',
				'focus-visible:outline-hidden',
				// 垂直分组（orientation=vertical）下的横向分隔条：整套旋转 90°
				'aria-[orientation=horizontal]:h-2 aria-[orientation=horizontal]:w-full',
				'aria-[orientation=horizontal]:before:inset-x-0 aria-[orientation=horizontal]:before:inset-y-1/2 aria-[orientation=horizontal]:before:h-px aria-[orientation=horizontal]:before:w-full aria-[orientation=horizontal]:before:translate-x-0 aria-[orientation=horizontal]:before:-translate-y-1/2',
				'aria-[orientation=horizontal]:after:inset-x-0 aria-[orientation=horizontal]:after:inset-y-1/2 aria-[orientation=horizontal]:after:h-2 aria-[orientation=horizontal]:after:w-full aria-[orientation=horizontal]:after:translate-x-0 aria-[orientation=horizontal]:after:-translate-y-1/2',
				'aria-[orientation=horizontal]:data-[dragging=true]:before:h-0.5',
				'[&[aria-orientation=horizontal]>div]:rotate-90',
				className,
			)}
			{...props}
		>
			{withHandle && (
				<div className="z-10 flex h-6 w-1 shrink-0 rounded-lg bg-foreground/20 opacity-0 transition-[opacity,background-color] duration-150 group-hover:bg-foreground/40 group-hover:opacity-100 group-data-[dragging=true]:bg-foreground/40 group-data-[dragging=true]:opacity-100" />
			)}
		</ResizablePrimitive.Separator>
	);
}

export { ResizableHandle, ResizablePanel, ResizablePanelGroup };
