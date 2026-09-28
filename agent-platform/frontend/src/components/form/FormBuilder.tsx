import { useCallback, useEffect, useMemo, useState } from 'react';
import { GripVertical, Plus, Trash2, ArrowUp, ArrowDown, Eye, Code2, SlidersHorizontal } from 'lucide-react';

import type {
	PlatformFormBlock,
	PlatformFormItem,
} from '@/api/platform';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormCard } from '@/components/chat/FormCard';
import { cn } from '@/lib/utils';

/* ============================================================
   组件类型清单（即「组件库」）——同时是可用性来源：
   写提示词的人不用再记 kind 取值，点一下就有带默认值的字段。
   ============================================================ */
const KIND_META: { kind: PlatformFormItem['kind']; label: string; desc: string; hasOptions: boolean }[] = [
	{ kind: 'checkbox-group', label: '多选', desc: '可勾选多项，带计数', hasOptions: true },
	{ kind: 'radio-group', label: '单选', desc: '只能选一项', hasOptions: true },
	{ kind: 'select', label: '下拉', desc: '折叠式单选', hasOptions: true },
	{ kind: 'text', label: '单行文本', desc: '短文本，可带长度/正则校验', hasOptions: false },
	{ kind: 'textarea', label: '多行文本', desc: '长文本，可限长', hasOptions: false },
	{ kind: 'number', label: '数字', desc: '可限定 min/max/step', hasOptions: false },
	{ kind: 'other-text', label: '其他填空', desc: '选项 +「其他…」自由文本', hasOptions: true },
];

function shortKind(kind: string): string {
	return KIND_META.find((k) => k.kind === kind)?.label ?? kind;
}

function uid(prefix = 'f'): string {
	return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

function makeItem(kind: PlatformFormItem['kind'], key: string): PlatformFormItem {
	const label = `${shortKind(kind)}问题`;
	switch (kind) {
		case 'checkbox-group':
			return { kind, key, label, options: ['选项一', '选项二'], required: false };
		case 'radio-group':
			return { kind, key, label, options: ['选项一', '选项二'], required: false };
		case 'select':
			return { kind, key, label, options: ['选项一', '选项二'], required: false };
		case 'other-text':
			return { kind, key, label, options: ['选项一', '选项二'], required: false };
		case 'text':
			return { kind, key, label, required: false };
		case 'textarea':
			return { kind, key, label, required: false };
		case 'number':
			return { kind, key, label, required: false };
	}
}

function emptyBlock(): PlatformFormBlock {
	return {
		id: uid('form'),
		title: '未命名表单',
		description: '',
		submitLabel: '提交',
		pages: [{ key: 'p1', title: '第 1 页', items: [] }],
	};
}

interface Props {
	initialValue?: PlatformFormBlock;
	/** 每次结构变化回调（供父级保存为 agent 配置）。 */
	onChange?: (block: PlatformFormBlock) => void;
	/** 点击「保存」时触发。 */
	onSave?: (block: PlatformFormBlock) => void;
	className?: string;
}

type RightTab = 'inspector' | 'preview' | 'json';

export function FormBuilder({ initialValue, onChange, onSave, className }: Props) {
	const [block, setBlock] = useState<PlatformFormBlock>(() => initialValue ?? emptyBlock());
	const [pageKey, setPageKey] = useState<string>(() => block.pages[0]?.key ?? 'p1');
	const [selectedKey, setSelectedKey] = useState<string | null>(null);
	const [tab, setTab] = useState<RightTab>('inspector');
	const [jsonText, setJsonText] = useState('');
	const [jsonError, setJsonError] = useState<string | null>(null);

	const emit = useCallback(
		(next: PlatformFormBlock) => {
			setBlock(next);
			onChange?.(next);
		},
		[onChange],
	);

	const page = useMemo(
		() => block.pages.find((p) => p.key === pageKey) ?? block.pages[0],
		[block.pages, pageKey],
	);

	const selected = useMemo(
		() => page?.items.find((it) => it.key === selectedKey) ?? null,
		[page, selectedKey],
	);

	/* ---------- 结构操作 ---------- */
	const addItem = (kind: PlatformFormItem['kind']) => {
		const key = uid();
		const item = makeItem(kind, key);
		const pages = block.pages.map((p) =>
			p.key === pageKey ? { ...p, items: [...p.items, item] } : p,
		);
		emit({ ...block, pages });
		setSelectedKey(key);
	};

	const patchItem = (patch: Partial<PlatformFormItem>) => {
		if (!selected) return;
		const pages = block.pages.map((p) => ({
			...p,
			items: p.items.map((it) =>
				it.key === selected.key ? ({ ...it, ...patch } as PlatformFormItem) : it,
			),
		}));
		emit({ ...block, pages });
	};

	const deleteItem = (key: string) => {
		const pages = block.pages.map((p) => ({
			...p,
			items: p.items.filter((it) => it.key !== key),
		}));
		emit({ ...block, pages });
		if (selectedKey === key) setSelectedKey(null);
	};

	const moveItem = (key: string, dir: -1 | 1) => {
		const pages = block.pages.map((p) => {
			if (p.key !== pageKey) return p;
			const idx = p.items.findIndex((it) => it.key === key);
			const target = idx + dir;
			if (idx < 0 || target < 0 || target >= p.items.length) return p;
			const items = [...p.items];
			[items[idx], items[target]] = [items[target], items[idx]];
			return { ...p, items };
		});
		emit({ ...block, pages });
	};

	const addPage = () => {
		const key = uid('p');
		const pages = [...block.pages, { key, title: `第 ${block.pages.length + 1} 页`, items: [] }];
		emit({ ...block, pages });
		setPageKey(key);
	};

	const deletePage = (key: string) => {
		if (block.pages.length <= 1) return;
		const pages = block.pages.filter((p) => p.key !== key);
		emit({ ...block, pages });
		if (pageKey === key) setPageKey(pages[0].key);
	};

	/* ---------- JSON 双向同步 ---------- */
	useEffect(() => {
		if (tab === 'json') setJsonText(JSON.stringify(block, null, 2));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [tab]);

	const onJsonChange = (text: string) => {
		setJsonText(text);
		try {
			const parsed = JSON.parse(text) as PlatformFormBlock;
			if (!parsed.pages || !Array.isArray(parsed.pages)) {
				setJsonError('缺少 pages 数组');
				return;
			}
			setJsonError(null);
			emit(parsed);
		} catch (e) {
			setJsonError((e as Error).message);
		}
	};

	const copyJson = async () => {
		try {
			await navigator.clipboard.writeText(JSON.stringify(block, null, 2));
		} catch {
			/* ignore */
		}
	};

	return (
		<div
			className={cn(
				'flex h-full flex-col overflow-hidden rounded-2xl border border-border-subtle bg-card text-card-foreground',
				className,
			)}
		>
			{/* 顶部：元信息 + 视图切换 */}
			<header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border-subtle px-4 py-3">
				<Input
					value={block.title}
					onChange={(e) => emit({ ...block, title: e.target.value })}
					placeholder="表单标题"
					className="h-8 w-44"
				/>
				<Input
					value={block.description ?? ''}
					onChange={(e) => emit({ ...block, description: e.target.value })}
					placeholder="描述（可选）"
					className="h-8 w-52"
				/>
				<Input
					value={block.submitLabel ?? ''}
					onChange={(e) => emit({ ...block, submitLabel: e.target.value })}
					placeholder="提交按钮文案"
					className="h-8 w-32"
				/>
				<div className="ml-auto flex items-center gap-1.5">
					<div className="flex overflow-hidden rounded-md border border-border-subtle">
						<TabBtn active={tab === 'inspector'} onClick={() => setTab('inspector')} icon={<SlidersHorizontal className="size-3.5" />}>
							属性
						</TabBtn>
						<TabBtn active={tab === 'preview'} onClick={() => setTab('preview')} icon={<Eye className="size-3.5" />}>
							预览
						</TabBtn>
						<TabBtn active={tab === 'json'} onClick={() => setTab('json')} icon={<Code2 className="size-3.5" />}>
							JSON
						</TabBtn>
					</div>
					<Button size="sm" variant="outline" onClick={copyJson}>
						复制 JSON
					</Button>
					{onSave && (
						<Button size="sm" onClick={() => onSave(block)}>
							保存
						</Button>
					)}
				</div>
			</header>

			<div className="flex min-h-0 flex-1">
				{/* 左：组件库 */}
				<aside className="w-44 shrink-0 overflow-y-auto border-r border-border-subtle bg-ink-050 px-3 py-3 dark:bg-ink-100">
					<p className="mb-2 text-xs font-medium text-muted-fg">组件库</p>
					<div className="flex flex-col gap-1.5">
						{KIND_META.map((k) => (
							<button
								key={k.kind}
								type="button"
								onClick={() => addItem(k.kind)}
								className="group flex flex-col items-start rounded-md border border-border-subtle bg-card px-2.5 py-2 text-left transition-colors hover:border-ink-700 hover:bg-ink-100 dark:hover:bg-ink-200"
							>
								<span className="text-[13px] font-medium text-ink-800 dark:text-ink-700">
									+ {k.label}
								</span>
								<span className="text-[11px] leading-tight text-muted-fg">{k.desc}</span>
							</button>
						))}
					</div>
				</aside>

				{/* 中：画布 */}
				<main className="flex min-w-0 flex-1 flex-col">
					{/* 分页标签 */}
					<div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border-subtle px-4 py-2">
						{block.pages.map((p) => (
							<div
								key={p.key}
								className={cn(
									'flex items-center gap-1 rounded-md px-2 py-1 text-xs',
									p.key === pageKey
										? 'bg-primary text-primary-foreground'
										: 'bg-ink-050 text-ink-700 dark:bg-ink-100 dark:text-ink-700',
								)}
							>
								<button type="button" onClick={() => setPageKey(p.key)} className="font-medium">
									{p.title || p.key}
								</button>
								{block.pages.length > 1 && (
									<button
										type="button"
										onClick={() => deletePage(p.key)}
										className="opacity-60 hover:opacity-100"
										aria-label="删除该页"
									>
										<Trash2 className="size-3" />
									</button>
								)}
							</div>
						))}
						<button
							type="button"
							onClick={addPage}
							className="rounded-md px-2 py-1 text-xs text-muted-fg hover:text-ink-800"
						>
							+ 新增页
						</button>
					</div>

					{/* 题目列表 */}
					<div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
						{page && page.items.length === 0 && (
							<div className="flex h-full items-center justify-center text-sm text-muted-fg">
								从左侧组件库点击，添加第一个题目
							</div>
						)}
						<div className="flex flex-col gap-2">
							{page?.items.map((it) => (
								<div
									key={it.key}
									onClick={() => {
										setSelectedKey(it.key);
										if (tab === 'preview') setTab('inspector');
									}}
									className={cn(
										'group flex cursor-pointer items-start gap-2 rounded-lg border bg-card px-3 py-2.5 transition-colors',
										it.key === selectedKey
											? 'border-ink-700 shadow-1 dark:border-ink-300'
											: 'border-border-subtle hover:border-ink-700/50',
									)}
								>
									<GripVertical className="mt-0.5 size-4 shrink-0 text-muted-fg" />
									<div className="min-w-0 flex-1">
										<div className="flex items-center gap-1.5">
											<span className="truncate text-[13px] font-medium text-ink-900 dark:text-ink-800">
												{it.label}
												{it.required && <span className="ml-0.5 text-destructive">*</span>}
											</span>
										</div>
										<div className="mt-0.5 flex items-center gap-2">
											<span className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] text-ink-700 dark:bg-ink-200 dark:text-ink-700">
												{shortKind(it.kind)}
											</span>
											<span className="truncate font-mono text-[10px] text-muted-fg">{it.key}</span>
										</div>
									</div>
									<div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
										<IconBtn onClick={() => moveItem(it.key, -1)} title="上移">
											<ArrowUp className="size-3.5" />
										</IconBtn>
										<IconBtn onClick={() => moveItem(it.key, 1)} title="下移">
											<ArrowDown className="size-3.5" />
										</IconBtn>
										<IconBtn onClick={() => deleteItem(it.key)} title="删除" danger>
											<Trash2 className="size-3.5" />
										</IconBtn>
									</div>
								</div>
							))}
						</div>
					</div>
				</main>

				{/* 右：属性 / 预览 / JSON */}
				<aside className="flex w-80 shrink-0 flex-col border-l border-border-subtle">
					{tab === 'inspector' && (
						<div className="min-h-0 flex-1 overflow-y-auto p-4">
							{selected ? (
								<Inspector item={selected} onChange={patchItem} />
							) : (
								<p className="text-sm text-muted-fg">在中间画布选择一个题目，编辑其属性。</p>
							)}
						</div>
					)}
					{tab === 'preview' && (
						<div className="min-h-0 flex-1 overflow-y-auto bg-ink-050 p-4 dark:bg-ink-100">
							<FormCard form={block} onSubmit={() => undefined} onCancel={() => undefined} />
						</div>
					)}
					{tab === 'json' && (
						<div className="flex min-h-0 flex-1 flex-col p-3">
							<Textarea
								value={jsonText}
								onChange={(e) => onJsonChange(e.target.value)}
								spellCheck={false}
								className="h-full w-full flex-1 resize-none font-mono text-xs leading-relaxed"
							/>
							{jsonError && (
								<p className="mt-2 shrink-0 text-xs text-destructive">JSON 解析失败：{jsonError}</p>
							)}
						</div>
					)}
				</aside>
			</div>
		</div>
	);
}

/* ============================================================
   属性面板
   ============================================================ */
function Inspector({
	item,
	onChange,
}: {
	item: PlatformFormItem;
	onChange: (patch: Partial<PlatformFormItem>) => void;
}) {
	const needsOptions = 'options' in item;
	return (
		<div className="flex flex-col gap-4">
			<div>
				<Label>字段标题</Label>
				<Input value={item.label} onChange={(e) => onChange({ label: e.target.value })} />
			</div>
			<div>
				<Label>字段键 key</Label>
				<Input
					value={item.key}
					onChange={(e) => onChange({ key: e.target.value })}
					className="font-mono text-xs"
				/>
			</div>
			<label className="flex items-center gap-2 text-[13px] text-ink-800 dark:text-ink-700">
				<Checkbox
					checked={!!item.required}
					onCheckedChange={(c) => onChange({ required: !!c })}
				/>
				必填
			</label>

			{needsOptions && (
				<OptionsEditor
					options={item.options}
					onChange={(options) => onChange({ options } as Partial<PlatformFormItem>)}
				/>
			)}

			{'placeholder' in item && (
				<div>
					<Label>占位提示 placeholder</Label>
					<Input
						value={item.placeholder ?? ''}
						onChange={(e) => onChange({ placeholder: e.target.value })}
					/>
				</div>
			)}

			{'minLength' in item && (
				<NumField
					label="最小长度 minLength"
					value={item.minLength}
					onChange={(v) => onChange({ minLength: v } as Partial<PlatformFormItem>)}
				/>
			)}
			{'maxLength' in item && (
				<NumField
					label="最大长度 maxLength"
					value={item.maxLength}
					onChange={(v) => onChange({ maxLength: v } as Partial<PlatformFormItem>)}
				/>
			)}
			{'pattern' in item && (
				<div>
					<Label>正则校验 pattern</Label>
					<Input
						value={item.pattern ?? ''}
						onChange={(e) => onChange({ pattern: e.target.value } as Partial<PlatformFormItem>)}
						className="font-mono text-xs"
						placeholder="^\\d{6}$"
					/>
				</div>
			)}
			{'min' in item && (
				<NumField
					label="最小值 min"
					value={item.min}
					onChange={(v) => onChange({ min: v } as Partial<PlatformFormItem>)}
				/>
			)}
			{'max' in item && (
				<NumField
					label="最大值 max"
					value={item.max}
					onChange={(v) => onChange({ max: v } as Partial<PlatformFormItem>)}
				/>
			)}
			{'step' in item && (
				<NumField
					label="步长 step"
					value={item.step}
					onChange={(v) => onChange({ step: v } as Partial<PlatformFormItem>)}
				/>
			)}
		</div>
	);
}

function OptionsEditor({
	options,
	onChange,
}: {
	options: string[];
	onChange: (options: string[]) => void;
}) {
	const [draft, setDraft] = useState('');
	return (
		<div>
			<Label>选项</Label>
			<div className="flex flex-col gap-1.5">
				{options.map((opt, i) => (
					<div key={i} className="flex items-center gap-1.5">
						<Input
							value={opt}
							onChange={(e) => {
								const next = [...options];
								next[i] = e.target.value;
								onChange(next);
							}}
							className="h-8"
						/>
						<IconBtn onClick={() => onChange(options.filter((_, j) => j !== i))} title="删除选项" danger>
							<Trash2 className="size-3.5" />
						</IconBtn>
					</div>
				))}
				<div className="flex items-center gap-1.5">
					<Input
						value={draft}
						onChange={(e) => setDraft(e.target.value)}
						placeholder="新选项"
						className="h-8"
						onKeyDown={(e) => {
							if (e.key === 'Enter' && draft.trim()) {
								onChange([...options, draft.trim()]);
								setDraft('');
							}
						}}
					/>
					<Button
						size="sm"
						variant="outline"
						onClick={() => {
							if (draft.trim()) {
								onChange([...options, draft.trim()]);
								setDraft('');
							}
						}}
					>
						<Plus className="size-3.5" />
					</Button>
				</div>
			</div>
		</div>
	);
}

function NumField({
	label,
	value,
	onChange,
}: {
	label: string;
	value: number | undefined;
	onChange: (v: number | undefined) => void;
}) {
	return (
		<div>
			<Label>{label}</Label>
			<Input
				type="number"
				value={value ?? ''}
				onChange={(e) => {
					const raw = e.target.value;
					onChange(raw === '' ? undefined : Number(raw));
				}}
				className="h-8"
			/>
		</div>
	);
}

/* ============================================================
   小组件
   ============================================================ */
function Label({ children }: { children: React.ReactNode }) {
	return <p className="mb-1 text-xs font-medium text-muted-fg">{children}</p>;
}

function TabBtn({
	active,
	onClick,
	icon,
	children,
}: {
	active: boolean;
	onClick: () => void;
	icon: React.ReactNode;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			className={cn(
				'flex items-center gap-1 px-2.5 py-1.5 text-xs',
				active ? 'bg-ink-100 text-ink-900 dark:bg-ink-200 dark:text-ink-800' : 'text-muted-fg',
			)}
		>
			{icon}
			{children}
		</button>
	);
}

function IconBtn({
	onClick,
	title,
	danger,
	children,
}: {
	onClick: () => void;
	title: string;
	danger?: boolean;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			onClick={onClick}
			title={title}
			className={cn(
				'inline-flex size-7 items-center justify-center rounded-md border border-transparent text-muted-fg transition-colors hover:bg-ink-100 dark:hover:bg-ink-200',
				danger && 'hover:text-destructive',
			)}
		>
			{children}
		</button>
	);
}
