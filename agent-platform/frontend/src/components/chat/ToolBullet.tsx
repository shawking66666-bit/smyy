import { Check, ChevronDown, ChevronRight, CircleAlert, Loader2 } from 'lucide-react';
import { useState } from 'react';

import { asTodoList, TodoProgressList } from '@/components/chat/TodoProgressList';
import type { ToolCallWithResult } from '@/components/chat/tool-renderers/types';
import { summarizeTool, toolIcon } from '@/components/chat/tool-summary';
import { cn } from '@/lib/utils';

interface RawFields {
	name: string;
	state: 'running' | 'done' | 'error';
	input?: Record<string, unknown>;
	result?: string;
	className?: string;
}

interface PairFields {
	pair: ToolCallWithResult;
	className?: string;
}

type ToolBulletProps = RawFields | PairFields;

/**
 * 解析 ToolCallBlock.input（partial JSON 字符串）成对象。
 * 流式期间 JSON 不完整时返回空对象——别把半截 JSON 当参数喂给 summarizeTool。
 */
function parseCallInput(input: string): Record<string, unknown> {
	if (!input || !input.trim()) return {};
	try {
		const parsed = JSON.parse(input);
		if (!parsed || typeof parsed !== 'object') return {};
		const copy = { ...(parsed as Record<string, unknown>) };
		// `_raw` was used by an older streaming reducer for partial JSON. It is
		// transport residue, never a meaningful tool argument or label.
		delete copy._raw;
		return copy;
	} catch {
		return {};
	}
}

/** 从 pair 派生 ToolBullet 的三态：running / done / error。 */
function deriveState(pair: ToolCallWithResult): 'running' | 'done' | 'error' {
	if (!pair.result || pair.result.state === 'running') return 'running';
	if (pair.result.state === 'error') return 'error';
	return 'done';
}

function isPair(p: ToolBulletProps): p is PairFields {
	return 'pair' in p;
}

/**
 * 单条工具调用的内联呈现（对齐 WorkBuddy 对话流）：
 * 12px 类型图标 + 一行自然语言描述，不套气泡/卡片/chip，**不带任何状态后缀**。
 *
 * 状态规则（参考图「实现后的实际渲染效果」+ 2026-09-05 字面要求：
 *   一轮只有一个 duration 在 turn 顶部，工具调用不显示 duration）：
 * - running → 图标换成 Loader2 旋转，文字转灰（不压 opacity，见下方注释）
 * - error   → 图标换成 CircleAlert，整行珊瑚色表达失败
 * - done    → 保留工具类型图标，灰色静态
 *
 * 状态后缀（之前的「运行中…」/「· 文件不存在」）已删除——duration 只在
 * turn 顶部 meta 行显示一次，工具行内不重复出现任何进度信息。
 *
 * 两种调用形式：
 * 1. `ChatTranscript` 路径：直接传 `{ name, state, input, result }`（来自 usePlatformChat）
 * 2. `ASMessageBubble` 路径：传 `pair: ToolCallWithResult`（来自 AgentScope ContentBlock[]），
 *    内部会解析 JSON 字符串输入、压平 result.output、派生 state。
 *
 * **唯一例外**：`todo_write`（计划模式的进度清单）不走单行摘要——它是「当前进度状态」
 * 而不是一次性操作，按主编熟悉的清单形态渲染（见 `TodoProgressList`）。入参不可解析时
 * 仍回落到单行摘要，保证清空清单/拒绝写清单等情况仍有一行提示。
 */
export function ToolBullet(props: ToolBulletProps) {
	const name = isPair(props) ? props.pair.call.name : props.name;
	const input = isPair(props) ? parseCallInput(props.pair.call.input) : props.input;
	const state = isPair(props) ? deriveState(props.pair) : props.state;
	const className = props.className;

	const todos = asTodoList(name, input);
	if (todos) {
		return <TodoProgressList todos={todos} className={className} />;
	}

	const TypeIcon = toolIcon(name);
	const Icon = state === 'running' ? Loader2 : state === 'error' ? CircleAlert : TypeIcon;
	const label = summarizeTool(name, input);

	return (
		<div
			className={cn(
				'flex items-center gap-2 py-[3px] text-[13px] leading-relaxed',
				// 运行中不再用 opacity 压暗：外层 shimmer 用 background-clip:text +
				// 透明文字填充画扫光，而 opacity<1 会在子元素上另开合成层，使父级
				// 文字裁切失效、子级填充又是透明 → 整行肉眼不可见（2026-09-11 实测：
				// 计划模式里长期停在 running 的 todo_write 行完全空白）。旋转图标
				// 已经足够表达「仍在执行」，这里只保留灰色。
				state === 'running' && 'text-ink-500',
				state === 'error' && 'text-semantic-coral',
				state === 'done' && 'text-ink-700',
				className,
			)}
		>
			<Icon
				className={cn(
					'size-3 shrink-0',
					state === 'running' && 'animate-spin',
				)}
				aria-hidden
			/>
			<span className="min-w-0 flex-1 truncate">{label}</span>
		</div>
	);
}

/** Compact replacement for completed, low-signal tool calls. */
export function ToolActivitySummary({ count, className }: { count: number; className?: string }) {
	if (count < 1) return null;
	return (
		<div className={cn('flex items-center gap-2 py-[3px] text-[13px] text-ink-500', className)}>
			<Check className="size-3 shrink-0 text-emerald-600" aria-hidden />
			<span>{`已完成 ${count} 项操作`}</span>
		</div>
	);
}

/**
 * 已完成工具的可展开分组（2026-09-12）：收起时一行「已完成 N 项操作」，
 * 点击展开逐条 ToolBullet——内部工具（execute/agent_spawn/skill/任务工具等）
 * 由此进入用户视野，又不至于在一轮几十次调用时淹没正文。
 */
export function CompletedToolGroup({
	pairs,
	className,
}: {
	pairs: ToolCallWithResult[];
	className?: string;
}) {
	const [open, setOpen] = useState(false);
	if (pairs.length < 1) return null;
	return (
		<div className={cn('min-w-0', className)}>
			<button
				type="button"
				onClick={() => setOpen((v) => !v)}
				aria-expanded={open}
				className="flex items-center gap-2 py-[3px] text-[13px] text-ink-500 transition-colors hover:text-ink-700"
			>
				<Check className="size-3 shrink-0 text-emerald-600" aria-hidden />
				<span>{`已完成 ${pairs.length} 项操作`}</span>
				{open ? (
					<ChevronDown className="size-3 shrink-0" aria-hidden />
				) : (
					<ChevronRight className="size-3 shrink-0" aria-hidden />
				)}
			</button>
			{open && (
				<div className="ml-2 flex flex-col gap-0.5 border-l border-border-subtle pl-2">
					{pairs.map((pair) => (
						<ToolBullet key={pair.call.id} pair={pair} />
					))}
				</div>
			)}
		</div>
	);
}
