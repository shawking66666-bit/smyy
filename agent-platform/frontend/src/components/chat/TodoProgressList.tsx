import { ArrowRight, CheckCircle2, Circle } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * 计划模式任务清单（框架 `todo_write`）的进度列表渲染。
 *
 * 入参形态：`{"todos":[{"content","status","priority"}]}`，每推进一个 step 整份重写。
 * `status` 在网络上是不受控字符串（后端按 `TodoTools#parseState` 归一化），这里同样
 * 宽松归一化：未知值一律当 `pending`，不让一行坏数据毁掉整张清单。
 *
 * 视觉对齐主编习惯的进度列表（参考 ZCode 任务面板）：标题行 `清单 3/5`，逐项一行、
 * 图标在左、文字换行不截断；已完成删除线灰字，进行中深色加粗并用箭头标出「当前项」。
 */
export const TODO_TOOL_NAME = 'todo_write';

export type TodoStatus = 'completed' | 'in_progress' | 'pending';

export interface TodoItem {
	content: string;
	status: TodoStatus;
	priority?: string;
}

/** 宽松归一化 status（`done`/`in-progress`/`running` 等写法都见过）。 */
export function normalizeTodoStatus(status: unknown): TodoStatus {
	if (typeof status !== 'string') return 'pending';
	const s = status.toLowerCase();
	if (s === 'completed' || s === 'done') return 'completed';
	if (s === 'in_progress' || s === 'in-progress' || s === 'running') return 'in_progress';
	return 'pending';
}

/**
 * 解析 `todo_write` 入参里的清单项；流式期间 JSON 不完整时返回空数组。
 * 只保留有非空 `content` 的项——空行在列表里没有意义。
 */
export function parseTodos(input: Record<string, unknown> | undefined): TodoItem[] {
	const raw = input?.todos;
	if (!Array.isArray(raw)) return [];
	return raw.flatMap((item) => {
		if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
		const { content, status, priority } = item as Record<string, unknown>;
		if (typeof content !== 'string' || content.trim() === '') return [];
		return [{
			content,
			status: normalizeTodoStatus(status),
			priority: typeof priority === 'string' ? priority : undefined,
		}];
	});
}

/**
 * 两条渲染路径的入参形态不同（`ChatTranscript` 已解析成对象、`ASMessageBubble`
 * 拿到的是流式 JSON 字符串），这里统一收敛；解析失败返回 undefined。
 */
function looseParse(
	input: string | Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
	if (input == null) return undefined;
	if (typeof input !== 'string') return input;
	try {
		const parsed = JSON.parse(input) as unknown;
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}

/** 该工具调用是否值得渲染成进度列表（todo_write + 至少一项可解析）。 */
export function asTodoList(
	name: string,
	input: string | Record<string, unknown> | undefined,
): TodoItem[] | null {
	if (name !== TODO_TOOL_NAME) return null;
	const todos = parseTodos(looseParse(input));
	return todos.length > 0 ? todos : null;
}

function StatusIcon({ status }: { status: TodoStatus }) {
	if (status === 'completed') {
		return <CheckCircle2 className="size-3.5 text-semantic-success" aria-hidden />;
	}
	if (status === 'in_progress') {
		// 箭头 = 当前推进项（参考图即此形态），比旋转图标更适合静态清单。
		return <ArrowRight className="size-3.5 text-ink-900" aria-hidden />;
	}
	return <Circle className="size-3.5 text-ink-300" aria-hidden />;
}

export function TodoProgressList({
	todos,
	className,
}: {
	todos: TodoItem[];
	className?: string;
}) {
	const done = todos.filter((todo) => todo.status === 'completed').length;
	return (
		<section className={cn('flex flex-col py-[3px]', className)}>
			<header className="mb-1 flex items-baseline gap-2">
				<span className="text-[13px] font-medium text-ink-700">任务清单</span>
				<span className="font-mono text-[11px] tabular-nums text-ink-400">
					{done}/{todos.length}
				</span>
			</header>
			<ol className="flex flex-col gap-1">
				{todos.map((todo, index) => (
					<li
						// 清单项没有稳定 id（每次整体重写、内容可能重复），按位置做 key。
						key={index}
						className="flex items-start gap-2 text-[13px] leading-relaxed"
					>
						<span className="mt-[3px] shrink-0">
							<StatusIcon status={todo.status} />
						</span>
						<span
							className={cn(
								'min-w-0 flex-1 break-words',
								todo.status === 'completed' && 'text-ink-400 line-through',
								todo.status === 'in_progress' && 'font-medium text-ink-900',
								todo.status === 'pending' && 'text-ink-500',
							)}
						>
							{todo.content}
						</span>
					</li>
				))}
			</ol>
		</section>
	);
}
