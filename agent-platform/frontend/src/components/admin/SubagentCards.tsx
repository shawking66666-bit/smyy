import { FileText, PencilLine, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Markdown } from '@/components/markdown';
import { Button } from '@/components/ui/button';
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

/** 子 Agent 现配草稿：保存时逐项落盘为 workspace/agents/{agentId}/subagents/{name}.md（文件驱动）。 */
export type SubagentDraft = {
	key: string;
	name: string;
	description: string;
	prompt: string;
	/** 模型（frontmatter model）；空 = 跟随主 Agent。 */
	model: string;
	/** 工具白名单（frontmatter tools）。 */
	tools: string[];
	/** 迭代步数上限（frontmatter steps）；空 = 平台默认。 */
	steps: string;
};

/** AgentScope 基线工具白名单（与后端 DEFAULT_SUBAGENT_TOOLS 一致）。 */
export const SUBAGENT_BASELINE_TOOLS = [
	'read_file',
	'write_file',
	'glob_files',
	'grep_files',
	'execute',
	'load_skill_through_path',
] as const;

export const newSubagentDraft = (): SubagentDraft => ({
	key: crypto.randomUUID(),
	name: '',
	description: '',
	prompt: '',
	model: '',
	tools: [],
	steps: '',
});

/**
 * 子 Agent 现配网格：与技能/工具 CapList 同风格卡片。
 * 第一张固定为「新增子 Agent」快捷创建卡片；其余卡片点击进抽屉编辑。
 */
export function SubagentCards({
	items,
	query,
	onEdit,
	onDelete,
}: {
	items: SubagentDraft[];
	query?: string;
	onEdit: (item: SubagentDraft) => void;
	onDelete: (key: string) => void;
}) {
	const q = (query ?? '').trim().toLowerCase();
	const visible = q
		? items.filter(
				(it) => it.name.toLowerCase().includes(q) || it.description.toLowerCase().includes(q),
			)
		: items;
	return (
		<div className="grid max-h-[280px] grid-cols-1 gap-2 overflow-y-auto p-2 sm:grid-cols-2">
			<button
				type="button"
				onClick={() => onEdit(newSubagentDraft())}
				className="flex h-[76px] cursor-pointer items-center gap-2.5 rounded-md border border-dashed border-ink-300 bg-transparent p-2.5 text-left transition-all duration-150 ease-out-quart hover:-translate-y-px hover:border-ink-400 hover:shadow-2 dark:border-ink-600"
			>
				<span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-ink-100 text-ink-600 dark:bg-ink-800 dark:text-ink-300">
					<Plus className="size-4" />
				</span>
				<span className="min-w-0 flex-1">
					<span className="block text-[13px] font-semibold text-ink-900">新增子 Agent</span>
					<span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
						现配一个子智能体（名称 / 职责 / 提示词）
					</span>
				</span>
			</button>
			{visible.map((it) => (
				<div
					key={it.key}
					title={it.description ? `${it.name} — ${it.description}` : it.name}
					className={cn(
						'group flex h-[76px] cursor-pointer items-start gap-2.5 overflow-hidden rounded-md bg-card p-2.5 shadow-1 transition-all duration-150 ease-out-quart',
						'hover:-translate-y-px hover:shadow-2',
					)}
					onClick={() => onEdit(it)}
				>
					<span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-primary/10 text-primary">
						<FileText className="size-4" />
					</span>
					<span className="min-w-0 flex-1">
						<span className="block truncate text-[13px] font-semibold text-ink-900" title={it.name}>
							{it.name || '（未命名）'}
						</span>
						<span className="mt-0.5 block text-xs leading-snug text-muted-foreground line-clamp-2">
							{it.description || it.prompt || '暂无描述'}
						</span>
					</span>
					<span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
						<span
							role="button"
							tabIndex={-1}
							aria-label={`编辑子 Agent ${it.name}`}
							className="grid size-6 place-items-center rounded-sm text-ink-400 hover:bg-ink-100 hover:text-ink-900"
							onClick={(e) => {
								e.stopPropagation();
								onEdit(it);
							}}
						>
							<PencilLine className="size-3.5" />
						</span>
						<span
							role="button"
							tabIndex={-1}
							aria-label={`删除子 Agent ${it.name}`}
							className="grid size-6 place-items-center rounded-sm text-ink-400 hover:bg-semantic-coral/10 hover:text-semantic-coral"
							onClick={(e) => {
								e.stopPropagation();
								onDelete(it.key);
							}}
						>
							<Trash2 className="size-3.5" />
						</span>
					</span>
				</div>
			))}
			{visible.length === 0 && q && (
				<p className="col-span-full px-1 py-2 text-xs text-muted-foreground">没有匹配「{query}」的子 Agent</p>
			)}
		</div>
	);
}

/**
 * 子 Agent 编辑抽屉：名称 / 职责 / 提示词表单，提示词支持 Markdown 在线预览。
 * 保存时通过 onSave 回写；仅编辑已有项时展示删除。
 */
export function SubagentEditorSheet({
	open,
	draft,
	isNew,
	existingNames,
	onClose,
	onSave,
	onDelete,
}: {
	open: boolean;
	draft: SubagentDraft | null;
	isNew: boolean;
	existingNames: string[];
	onClose: () => void;
	onSave: (item: SubagentDraft) => void;
	onDelete?: (key: string) => void;
}) {
	const [form, setForm] = useState<SubagentDraft>({
		key: '',
		name: '',
		description: '',
		prompt: '',
		model: '',
		tools: [...SUBAGENT_BASELINE_TOOLS],
		steps: '',
	});
	const [mode, setMode] = useState<'edit' | 'preview'>('edit');
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		if (open && draft) {
			setForm({ ...draft, tools: draft.tools?.length ? [...draft.tools] : [] });
			setMode('edit');
			setError(null);
		}
	}, [open, draft]);

	const nameOk = form.name.trim().length > 0;
	const dupOk = !existingNames.includes(form.name.trim());

	const toggleTool = (tool: string) =>
		setForm((f) => ({
			...f,
			tools: f.tools.includes(tool) ? f.tools.filter((t) => t !== tool) : [...f.tools, tool],
		}));

	const save = () => {
		if (!nameOk) {
			setError('名称不能为空');
			return;
		}
		if (!dupOk) {
			setError('名称与已有子 Agent 重复');
			return;
		}
		const stepsNum = Number(form.steps);
		onSave({
			key: form.key || crypto.randomUUID(),
			name: form.name.trim(),
			description: form.description.trim(),
			prompt: form.prompt,
			model: form.model,
			tools: form.tools,
			steps: form.steps.trim() && Number.isFinite(stepsNum) && stepsNum > 0 ? String(stepsNum) : '',
		});
	};

	return (
		<Sheet open={open} onOpenChange={(v) => (!v ? onClose() : undefined)}>
			<SheetContent className="flex w-full flex-col gap-0 p-0 sm:!max-w-[640px]">
				<SheetHeader className="gap-y-1 border-b border-ink-200 px-5 py-5 dark:border-ink-700">
					<SheetTitle className="flex items-center gap-x-2.5">
						<span className="grid size-8 place-items-center rounded-[10px] bg-primary/10 text-primary">
							<FileText className="size-4" />
						</span>
						{isNew ? '新增子 Agent' : '编辑子 Agent'}
					</SheetTitle>
					<SheetDescription>
						为父 Agent 现配一个子智能体，保存后即可由父 Agent 按职责自动派发
					</SheetDescription>
				</SheetHeader>

				<div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
					<div className="flex flex-col gap-1.5">
						<label className="text-[13px] font-medium text-ink-800">
							名称 <span className="text-destructive">*</span>
						</label>
						<Input
							value={form.name}
							onChange={(e) => {
								setForm({ ...form, name: e.target.value });
								setError(null);
							}}
							placeholder="即 agent_id，例如：资料准备智能体"
							maxLength={30}
						/>
					</div>

					<div className="flex flex-col gap-1.5">
						<label className="text-[13px] font-medium text-ink-800">职责描述</label>
						<Input
							value={form.description}
							onChange={(e) => setForm({ ...form, description: e.target.value })}
							placeholder="一句话描述职责（父 Agent 依据它决定何时派发）"
							maxLength={120}
						/>
					</div>

					<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<div className="flex flex-col gap-1.5">
							<label className="text-[13px] font-medium text-ink-800">模型</label>
							<Select value={form.model} onValueChange={(v) => setForm({ ...form, model: v })}>
								<SelectTrigger className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="inherit">跟随主 Agent（默认）</SelectItem>
									<SelectItem value="dashscope:qwen-plus">dashscope:qwen-plus</SelectItem>
									<SelectItem value="dashscope:qwen-max">dashscope:qwen-max</SelectItem>
									<SelectItem value="dashscope:qwen-turbo">dashscope:qwen-turbo</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="flex flex-col gap-1.5">
							<label className="text-[13px] font-medium text-ink-800">迭代次数</label>
							<Input
								type="number"
								min={1}
								value={form.steps}
								onChange={(e) => setForm({ ...form, steps: e.target.value })}
								placeholder="默认 50"
							/>
						</div>
					</div>

					<div className="flex flex-col gap-1.5">
						<label className="text-[13px] font-medium text-ink-800">工具</label>
						<div className="flex flex-wrap gap-1.5">
							{SUBAGENT_BASELINE_TOOLS.map((tool) => {
								const active = form.tools.includes(tool);
								return (
									<button
										key={tool}
										type="button"
										onClick={() => toggleTool(tool)}
										className={cn(
											'rounded-full border px-2.5 py-1 font-mono text-[11.5px] transition-all duration-150',
											active
												? 'border-primary/40 bg-primary/10 text-primary'
												: 'border-ink-200 bg-transparent text-ink-400 hover:border-ink-300 hover:text-ink-600 dark:border-ink-700',
										)}
									>
										{tool}
									</button>
								);
							})}
						</div>
					</div>

					<div className="flex flex-col gap-1.5">
						<div className="flex items-center justify-between">
							<label className="text-[13px] font-medium text-ink-800">提示词</label>
							<div className="inline-flex h-[26px] rounded-sm bg-ink-100 p-0.5">
								{(['edit', 'preview'] as const).map((m) => (
									<button
										key={m}
										type="button"
										onClick={() => setMode(m)}
										className={cn(
											'rounded-[4px] px-2.5 text-xs transition-all duration-150',
											mode === m ? 'bg-card text-ink-900 shadow-1' : 'text-ink-500',
										)}
									>
										{{ edit: '编辑', preview: '预览' }[m]}
									</button>
								))}
							</div>
						</div>
						{mode === 'edit' ? (
							<Textarea
								value={form.prompt}
								onChange={(e) => setForm({ ...form, prompt: e.target.value })}
								placeholder="定义角色、职责、产出物与汇报格式…（支持 Markdown）"
								className="h-[300px] resize-none font-mono text-[12.5px] leading-relaxed"
							/>
						) : (
							<div className="h-[300px] overflow-y-auto rounded-sm border border-ink-200 bg-ink-50 p-3 dark:border-ink-700 dark:bg-ink-900">
								{form.prompt.trim() ? (
									<Markdown>{form.prompt}</Markdown>
								) : (
									<p className="text-xs text-muted-foreground">暂无内容</p>
								)}
							</div>
						)}
					</div>

					{error && (
						<p className="flex items-center gap-1 text-xs text-semantic-coral">
							<X className="size-3.5" />
							{error}
						</p>
					)}
				</div>

				<SheetFooter className="flex-row items-center justify-between gap-2 border-t border-ink-200 px-5 py-4 dark:border-ink-700">
					{!isNew && onDelete ? (
						<Button
							variant="ghost"
							size="sm"
							className="text-semantic-coral hover:bg-semantic-coral/10 hover:text-semantic-coral"
							onClick={() => onDelete(form.key)}
						>
							<Trash2 className="size-3.5" />
							删除
						</Button>
					) : (
						<span />
					)}
					<div className="flex gap-2">
						<Button variant="outline" size="sm" onClick={onClose}>
							取消
						</Button>
						<Button size="sm" onClick={save}>
							保存
						</Button>
					</div>
				</SheetFooter>
			</SheetContent>
		</Sheet>
	);
}
