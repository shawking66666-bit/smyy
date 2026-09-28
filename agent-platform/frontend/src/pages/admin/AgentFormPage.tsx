import { ArrowLeft, Check, FileText, FolderTree, Lock, Plus, Sparkles, Trash2, WandSparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { platformApi } from '@/api/platform';
import type {
	PlatformFileDefinition,
	PlatformFormBlock,
	PlatformSkill,
	PlatformTag,
	PlatformTool,
} from '@/api/platform';
import { FORM_TRIGGER_LABELS, type FormTrigger } from '@/api';
import { FormBuilder } from '@/components/form/FormBuilder';
import {
	SubagentCards,
	SubagentEditorSheet,
	type SubagentDraft,
} from '@/components/admin/SubagentCards';
import { Button } from '@/components/ui/button.tsx';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input.tsx';
import {
	Dialog,
	DialogContent,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

const PROMPT_TEMPLATES: { title: string; prompt: string }[] = [
	{
		title: '通用助手',
		prompt: '你是一个乐于助人的智能助手，回答简洁、准确、友好。',
	},
	{
		title: '图书编辑',
		prompt:
			'你是资深图书编辑，负责引导用户完成一本书的创作：收集写作意向（书名/目标用户/体裁/篇幅/风格），生成目录并等待评审，评审通过后编写样章。',
	},
	{
		title: '代码审查',
		prompt: '你是资深软件工程师，擅长代码编写、审查与调试。给出可运行的代码与清晰解释。',
	},
];

type CapItem = { id: string; name: string; description?: string };
type CapTab = 'all' | 'skill' | 'tool' | 'sub';

const FORM_TRIGGER_VALUES: FormTrigger[] = [
	'disabled',
	'on_session_start',
	'on_round_start',
	'once',
];

/** 能力装配列表项：名称 + 勾选，单一分类限制最大高度、可滚动。 */
function CapList({
	items,
	selected,
	onToggle,
	emptyText,
}: {
	items: CapItem[];
	selected: string[];
	onToggle: (id: string) => void;
	emptyText: string;
}) {
	return (
		<div className="grid max-h-[200px] grid-cols-1 gap-2 overflow-y-auto p-2 sm:grid-cols-2">
			{items.length === 0 && (
				<p className="col-span-full text-xs text-muted-foreground">{emptyText}</p>
			)}
			{items.map((it) => {
				const checked = selected.includes(it.id);
				return (
				<label
					key={it.id}
					title={it.description ? `${it.name} — ${it.description}` : it.name}
					className={cn(
						'flex h-[76px] cursor-pointer items-start gap-2.5 overflow-hidden rounded-md bg-card p-2.5 shadow-1 transition-all duration-150 ease-out-quart',
						checked
							? 'shadow-2 ring-1.5 ring-[rgba(0,153,255,0.35)]'
							: 'hover:-translate-y-px hover:shadow-2',
					)}
				>
					<Checkbox
						checked={checked}
						onCheckedChange={() => onToggle(it.id)}
						className="mt-0.5 shrink-0"
					/>
					<span className="min-w-0 flex-1">
						<span className="block truncate text-[13px] font-semibold text-ink-900" title={it.name}>
							{it.name}
						</span>
						{it.description && (
							<span className="mt-0.5 block text-xs leading-snug text-muted-foreground line-clamp-2">
								{it.description}
							</span>
						)}
					</span>
				</label>
				);
			})}
		</div>
	);
}

function OvRow({ k, v }: { k: string; v: string }) {
	return (
		<div className="flex items-center justify-between py-1.5 text-[13px] text-ink-500">
			<span>{k}</span>
			<span className="font-medium text-ink-900">{v}</span>
		</div>
	);
}

/**
 * 新建 Agent 时的默认模型。
 * 文件形式智能体（workspace/agents/<name>/AGENTS.md）没有 model 字段，
 * 后端返回 null，编辑这类 Agent 时回落到默认值，避免受控 Select 拿到 null。
 */
const DEFAULT_MODEL = 'dashscope:qwen-plus';

/** 定义区主文件体积展示：小文件给 B，其余给 KB。 */
function formatBytes(bytes: number): string {
	if (bytes <= 0) return '不存在';
	if (bytes < 1024) return `${bytes} B`;
	return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatMoment(iso?: string | null): string {
	if (!iso) return '—';
	const d = new Date(iso);
	return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('zh-CN', { hour12: false });
}

/**
 * 文件驱动 Agent 的只读视图。
 *
 * <p>这类智能体的真相源是 workspace/agents/{目录名}/ 下的 AGENTS.md + skills/ +
 * subagents/，数据库里没有它的配置行——所以管理端没有「可保存的字段」，
 * 强行给一张表单只会误导。这里如实呈现定义区现状，并指向真正该改的地方。</p>
 */
function FileBasedAgentView({
	name,
	model,
	definition,
	tags,
	onBack,
}: {
	name: string;
	model: string | null;
	definition: PlatformFileDefinition | null;
	/** frontmatter 标签名（只读展示，真相源同样是 AGENTS.md）。 */
	tags: string[];
	onBack: () => void;
}) {
	return (
		<div className="w-full p-6">
			<div className="mb-5 flex items-center gap-3">
				<Button variant="ghost" size="sm" onClick={onBack}>
					<ArrowLeft className="size-4" />
					返回列表
				</Button>
				<h1 className="text-lg font-semibold">查看 Agent</h1>
				<div className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-ink-100 px-3 py-1 text-xs font-medium text-ink-600">
					<Lock className="size-3" />
					文件驱动 · 只读
				</div>
			</div>

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
				<main className="flex flex-col gap-5">
					<section className="rounded-2xl bg-card p-6 shadow-1">
						<div className="flex items-start gap-3">
							<span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-[7px] bg-ink-100 text-ink-600">
								<Lock className="size-3.5" />
							</span>
							<div className="space-y-1.5">
								<h2 className="text-[15px] font-bold tracking-[-0.01em]">
									该智能体由工作区文件定义，管理端不提供编辑
								</h2>
								<p className="text-[13px] leading-relaxed text-muted-foreground">
									它的系统提示词、技能与子智能体都写在定义目录里，磁盘是唯一真相源。
									修改请直接编辑下列文件，然后重启服务重新装配；在管理端保存会与定义区
									产生两份并存的配置，因此已被禁止。
								</p>
							</div>
						</div>
					</section>

					<section className="rounded-2xl bg-card p-6 shadow-1">
						<div className="mb-4 flex items-center gap-3">
							<span className="grid size-6 place-items-center rounded-[7px] bg-ink-800 font-mono text-xs font-bold text-white dark:bg-ink-200 dark:text-white">
								<FolderTree className="size-3.5" />
							</span>
							<h2 className="text-[15px] font-bold tracking-[-0.01em]">定义区</h2>
						</div>
						<div className="divide-y divide-dashed divide-ink-200">
							<OvRow k="目录" v={definition?.path ?? '未知'} />
							<OvRow
								k="AGENTS.md"
								v={
									definition
										? `${formatBytes(definition.agentsMdBytes)} · 更新于 ${formatMoment(definition.agentsMdUpdatedAt)}`
										: '未读取到'
								}
							/>
							<OvRow
								k="技能"
								v={definition ? `${definition.skillsCount} 个目录（skills/）` : '—'}
							/>
							<OvRow
								k="子智能体"
								v={
									definition
										? `${definition.subagentsCount} 个（subagents/*.md）`
										: '—'
								}
							/>
						</div>
						<p className="mt-4 text-[12px] leading-relaxed text-ink-400">
							定义区在服务启动时被扫描并注册（运行时可正常对话、产物与会话不受影响）；
							文件改动需重启服务后生效。
						</p>
					</section>
				</main>

				<aside className="flex flex-col gap-4 lg:sticky lg:top-6">
					<div className="rounded-2xl bg-card p-[18px] shadow-1">
						<h3 className="mb-3 text-[13px] font-bold">配置概览</h3>
						<div className="divide-y divide-dashed divide-ink-200">
						<OvRow k="名称" v={name || '—'} />
						<OvRow k="模型" v={model ? `${model}（平台默认）` : '—'} />
						<OvRow k="标签" v={tags.length ? tags.join('、') : '—'} />
						<OvRow k="定义源" v="工作区文件" />
						<OvRow k="可编辑" v="否" />
						</div>
					</div>

					<div className="rounded-2xl bg-card p-[18px] shadow-1">
						<div className="flex flex-col gap-2">
							<Button variant="outline" onClick={onBack}>
								返回列表
							</Button>
						</div>
						<p className="mt-3 text-[11.5px] leading-relaxed text-ink-300 dark:text-ink-500">
							文件驱动智能体不可在管理端启用/停用或删除，运行时状态由定义目录是否存在决定。
						</p>
					</div>
				</aside>
			</div>
		</div>
	);
}

function CheckItem({ ok, children }: { ok: boolean; children: ReactNode }) {
	return (
		<div className={cn('flex items-start gap-2 text-[12.5px]', ok ? 'text-ink-900' : 'text-ink-500')}>
			<span
				className={cn(
					'mt-0.5 grid size-4 place-items-center rounded-full text-[9px] font-bold',
					ok
						? 'bg-semantic-success/10 text-semantic-success ring-1 ring-semantic-success/30'
						: 'bg-ink-100 text-ink-300 ring-1 ring-inset ring-ink-200 dark:ring-ink-600',
				)}
			>
				{ok ? '✓' : ''}
			</span>
			<span>{children}</span>
		</div>
	);
}

/**
 * Agent 创建/编辑表单：基础信息 + 能力装配 + 表单。
 * 布局：左侧分区卡片（编号 01-03）+ 右侧 sticky 概览/完成度/操作。
 */
export function AgentFormPage() {
	const { id } = useParams<{ id: string }>();
	const navigate = useNavigate();

	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [systemPrompt, setSystemPrompt] = useState('');
	const [model, setModel] = useState(DEFAULT_MODEL);
	const [planEnabled, setPlanEnabled] = useState(false);
	const [skillSedimentation, setSkillSedimentation] = useState(false);
	const [skillIds, setSkillIds] = useState<string[]>([]);
	const [toolIds, setToolIds] = useState<string[]>([]);
	// 标签（2026-09-20）：封闭集合，从 /api/tags 拉取后多选；保存时全量替换
	const [tags, setTags] = useState<PlatformTag[]>([]);
	const [tagIds, setTagIds] = useState<string[]>([]);
	/** 文件驱动 Agent 的 frontmatter 标签名（只读展示用）。 */
	const [fileTagNames, setFileTagNames] = useState<string[]>([]);
	// 子 Agent 现配：直接在表单里增删，保存时逐项落盘为 subagents/{name}.md（文件驱动）
	const [subagents, setSubagents] = useState<SubagentDraft[]>([]);
	// 抽屉编辑态：null=关闭；isNew 由「key 是否已在列表中」推导
	const [subEditor, setSubEditor] = useState<{ draft: SubagentDraft } | null>(null);
	// 表单（form + formTrigger）
	const [agentForm, setAgentForm] = useState<PlatformFormBlock | null>(null);
	const [formTrigger, setFormTrigger] = useState<FormTrigger>('disabled');
	const [builderOpen, setBuilderOpen] = useState(false);
	const [skills, setSkills] = useState<PlatformSkill[]>([]);
	const [tools, setTools] = useState<PlatformTool[]>([]);
	const [saving, setSaving] = useState(false);
	const [loaded, setLoaded] = useState(false);
	/** 文件驱动 Agent（workspace/agents/{目录名}/ 是真相源）：本页只读。 */
	const [fileBased, setFileBased] = useState(false);
	/** 文件驱动 Agent 的定义区快照（仅详情接口返回）。 */
	const [definition, setDefinition] = useState<PlatformFileDefinition | null>(null);
	/** 详情加载失败：以前会被静默渲染成一张"空草稿"，让人以为配置丢了。 */
	const [loadError, setLoadError] = useState<string | null>(null);

	// 设计稿约束：能力装配列表支持搜索 + 分类过滤
	const [capQuery, setCapQuery] = useState('');
	const [capTab, setCapTab] = useState<CapTab>('all');

	useEffect(() => {
		platformApi
			.listSkills({ size: 100 })
			.then(setSkills)
			.catch(() => setSkills([]));
		platformApi
			.listTools({ size: 100 })
			.then(setTools)
			.catch(() => setTools([]));
		platformApi
			.listTags()
			.then(setTags)
			.catch(() => setTags([]));
	}, []);

	useEffect(() => {
		if (!id) {
			setLoaded(true);
			return;
		}
		platformApi
			.getAgent(id)
			.then((a) => {
				setName(a.name);
				setDescription(a.description ?? '');
				setSystemPrompt(a.systemPrompt ?? '');
				setModel(a.model ?? DEFAULT_MODEL);
				setPlanEnabled(a.planEnabled);
				setSkillSedimentation(a.skillSedimentation);
				setSkillIds(a.skillIds ?? []);
				setToolIds(a.toolIds ?? []);
				setTagIds((a.tags ?? []).map((tg) => tg.id));
				setFileTagNames((a.tags ?? []).map((tg) => tg.name));
				setSubagents(
					(a.subagents ?? []).map((s) => ({
						key: crypto.randomUUID(),
						name: s.name,
						description: s.description ?? '',
						prompt: s.prompt ?? '',
						model: s.model ?? '',
						tools: s.tools ?? [],
						steps: s.steps == null ? '' : String(s.steps),
					})),
				);
				setAgentForm(a.form ?? null);
				setFormTrigger(a.formTrigger ?? (a.form ? 'on_session_start' : 'disabled'));
				setFileBased(!!a.fileBased);
				setDefinition(a.definition ?? null);
			})
			.catch((e: unknown) => {
				setLoadError(e instanceof Error ? e.message : '加载失败');
			})
			.finally(() => setLoaded(true));
	}, [id]);

	const canSave = useMemo(() => {
		if (name.trim().length === 0) return false;
		// 表单：选了触发时机必须有表单；表单存在但 trigger=disabled 是允许的（保留草稿）
		if (!agentForm && formTrigger !== 'disabled') return false;
		return true;
	}, [name, agentForm, formTrigger]);

	const nameOk = name.trim().length > 0;
	const promptOk = systemPrompt.trim().length > 0;
	const capsCount = skillIds.length + toolIds.length + subagents.length;
	const capsOk = capsCount > 0;
	const formOk = !!agentForm && (agentForm.pages?.length ?? 0) > 0;
	const formItemCount =
		agentForm?.pages?.reduce(
			(n: number, p: { items?: unknown[] }) => n + (p.items?.length ?? 0),
			0,
		) ?? 0;
	const formPageCount = agentForm?.pages?.length ?? 0;
	const doneCount = [nameOk, true, promptOk, capsOk, formOk].filter(Boolean).length;

	/** 首次创建表单时自动 on_session_start；之后由用户自由切换。 */
	const handleBuilderChange = (next: PlatformFormBlock | null) => {
		setAgentForm(next);
		if (next && formTrigger === 'disabled') {
			setFormTrigger('on_session_start');
		}
		if (!next) {
			setFormTrigger('disabled');
		}
	};

	const save = async () => {
		if (!canSave || saving) return;
		setSaving(true);
		try {
			const body: Record<string, unknown> = {
				name: name.trim(),
				description: description.trim() || undefined,
				systemPrompt: systemPrompt.trim() || undefined,
				model,
				status: 'active',
				skillIds,
				toolIds,
				tagIds,
				// 子 Agent 现配：逐项落盘为 subagents/{name}.md（文件驱动）
				subagents: subagents
					.filter((s) => s.name.trim().length > 0)
					.map(({ name: n, description: d, prompt: p, model: m, tools: t, steps: st }) => {
						const stepsNum = Number(st);
						return {
							name: n.trim(),
							description: d.trim(),
							prompt: p,
							model: m || undefined,
							tools: t.length ? t : undefined,
							steps: st.trim() && Number.isFinite(stepsNum) && stepsNum > 0 ? stepsNum : undefined,
						};
					}),
				planEnabled,
				skillSedimentation,
				form: agentForm,
				formTrigger,
			};
			await platformApi.saveAgent(body, id);
			navigate('/admin/agents');
		} finally {
			setSaving(false);
		}
	};

	const toggleIn = (
		list: string[],
		setList: (v: string[]) => void,
		value: string,
	) => setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

	const q = capQuery.trim().toLowerCase();
	const filterCap = (items: CapItem[]) =>
		q ? items.filter((it) => it.name.toLowerCase().includes(q)) : items;

	if (!loaded) {
		return (
			<div className="p-6 text-center text-muted-foreground">{id ? '加载中…' : ''}</div>
		);
	}

	// 加载失败必须显式失败：渲染成空表单会让用户以为配置被清空了，
	// 而且此时点保存会把一个不存在的 id PUT 出去。
	if (id && loadError) {
		return (
			<div className="w-full p-6">
				<Button variant="ghost" size="sm" onClick={() => navigate('/admin/agents')}>
					<ArrowLeft className="size-4" />
					返回列表
				</Button>
				<div className="mx-auto mt-20 max-w-md rounded-2xl bg-card p-6 text-center shadow-1">
					<h2 className="text-[15px] font-bold">无法加载该智能体</h2>
					<p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{loadError}</p>
					<p className="mt-3 text-[12px] leading-relaxed text-ink-300 dark:text-ink-500">
						已停用编辑表单，避免把「加载失败」误当成空配置。
					</p>
				</div>
			</div>
		);
	}

	// 文件驱动 Agent：管理端只读
	if (id && fileBased) {
		return (
			<FileBasedAgentView
				name={name}
				model={model}
				definition={definition}
				tags={fileTagNames}
				onBack={() => navigate('/admin/agents')}
			/>
		);
	}

	const capGroups: { tab: CapTab; title: string; items: CapItem[]; selected: string[]; onToggle: (id: string) => void; emptyText: string }[] = [
		{ tab: 'skill', title: '技能', items: skills.map((s) => ({ id: s.id, name: s.name, description: s.description })), selected: skillIds, onToggle: (v) => toggleIn(skillIds, setSkillIds, v), emptyText: '暂无技能' },
		{ tab: 'tool', title: '工具', items: tools.map((t) => ({ id: t.id, name: t.name, description: t.description })), selected: toolIds, onToggle: (v) => toggleIn(toolIds, setToolIds, v), emptyText: '暂无工具' },
	];

	const sectionTitle = (no: string, title: string, desc: string) => (
		<>
			<div className="mb-1.5 flex items-center gap-3">
				<span className="grid size-6 place-items-center rounded-[7px] bg-ink-800 font-mono text-xs font-bold text-white dark:bg-ink-200 dark:text-white">
					{no}
				</span>
				<h2 className="text-[15px] font-bold tracking-[-0.01em]">{title}</h2>
			</div>
			<p className="mb-4 pl-9 text-[13px] text-muted-foreground">{desc}</p>
		</>
	);

	return (
		<div className="w-full p-6">
			{/* 顶部栏 */}
			<div className="mb-5 flex items-center gap-3">
				<Button variant="ghost" size="sm" onClick={() => navigate('/admin/agents')}>
					<ArrowLeft className="size-4" />
					返回列表
				</Button>
				<h1 className="text-lg font-semibold">{id ? '编辑 Agent' : '创建 Agent'}</h1>
				<div className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-ink-100 px-3 py-1 text-xs font-medium text-ink-600">
					<span
						className={cn(
							'size-1.5 rounded-full',
							doneCount >= 3 ? 'bg-semantic-success' : 'bg-ink-400',
						)}
					/>
					{doneCount >= 3 ? '可发布' : '草稿'}
				</div>
			</div>

			{/* form-split */}
			<div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
				<main className="flex flex-col gap-5">
					{/* 01 基础信息 */}
					<section className="rounded-2xl bg-card p-6 shadow-1">
						{sectionTitle('01', '基础信息', 'Agent 的身份与大脑 —— 名称与系统提示词')}
						<div className="space-y-4 pl-9">
							<div className="flex flex-col gap-1.5">
								<label className="text-[13px] font-medium text-ink-800">
									Agent 名称 <span className="text-destructive">*</span>
								</label>
								<Input
									value={name}
									onChange={(e) => setName(e.target.value)}
									placeholder="例如：图书创作助手"
									maxLength={30}
								/>
							<span className="text-xs text-muted-foreground">建议 2-16 字，将展示在智能体广场与列表页</span>
						</div>

							{/* 标签：身份属性，带颜色的 chip 多选（数据源 /api/tags，保存时全量替换 tagIds） */}
							<div className="flex flex-col gap-1.5">
								<label className="text-[13px] font-medium text-ink-800">标签</label>
								{tags.length === 0 ? (
									<span className="text-xs text-muted-foreground">
										暂无标签（管理员可在「标签管理」中创建）
									</span>
								) : (
									<div className="flex flex-wrap gap-1.5">
										{tags.map((tg) => {
											const active = tagIds.includes(tg.id);
											return (
												<button
													key={tg.id}
													type="button"
													onClick={() => toggleIn(tagIds, setTagIds, tg.id)}
													style={
														active && tg.color
															? { backgroundColor: tg.color, borderColor: tg.color }
															: undefined
													}
													className={cn(
														'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-all duration-150',
														active
															? 'border-transparent bg-ink-800 text-white dark:bg-ink-200 dark:text-ink-900'
															: 'border-ink-200 bg-card text-ink-600 hover:border-[rgba(0,153,255,0.35)] hover:text-ink-900 dark:border-ink-700 dark:text-ink-300',
													)}
												>
													{!active && tg.color && (
														<span
															className="size-2 shrink-0 rounded-full"
															style={{ backgroundColor: tg.color }}
														/>
													)}
													{tg.name}
													{active && <Check className="size-3" />}
												</button>
											);
										})}
									</div>
								)}
								<span className="text-xs text-muted-foreground">
									用于智能体广场展示与筛选，可多选
								</span>
							</div>

							<div className="flex flex-col gap-1.5">
								<label className="text-[13px] font-medium text-ink-800">系统提示词</label>
								{/* 提示词输入 + 快捷模板为一个整体：共容器边框，模板按钮位于底栏 */}
								<div className="overflow-hidden rounded-sm border border-input bg-transparent transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
									<Textarea
										rows={4}
										value={systemPrompt}
										onChange={(e) => setSystemPrompt(e.target.value)}
										placeholder="定义 Agent 的角色、行为与边界…"
										className="min-h-[130px] rounded-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
									/>
									<div className="flex flex-wrap items-center gap-1.5 border-t border-ink-200 bg-ink-50/70 px-2.5 py-2 dark:border-ink-700 dark:bg-ink-900/40">
										<span className="mr-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
											<WandSparkles className="size-3" />
											快捷模板
										</span>
										{PROMPT_TEMPLATES.map((t) => (
											<button
												key={t.title}
												type="button"
												title={`点击填入「${t.title}」提示词模板`}
												onClick={() => setSystemPrompt(t.prompt)}
												className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-ink-200 bg-card px-2.5 text-xs font-medium text-ink-700 transition-all duration-150 hover:border-[rgba(0,153,255,0.35)] hover:bg-[rgba(0,153,255,0.06)] hover:text-ink-900 dark:border-ink-700 dark:text-ink-300 dark:hover:text-ink-100"
											>
												<Sparkles className="size-3 text-[rgba(0,153,255,0.75)]" />
												{t.title}
											</button>
										))}
									</div>
								</div>
							</div>

							<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
								<div className="flex flex-col gap-1.5">
									<label className="text-[13px] font-medium text-ink-800">技能沉淀</label>
									<label className="mt-1.5 flex items-center gap-2 text-[13px] text-ink-800">
										<Switch
											checked={skillSedimentation}
											onCheckedChange={setSkillSedimentation}
										/>
										<span>开启</span>
										<span className="text-xs text-muted-foreground">运行中沉淀可复用技能</span>
									</label>
								</div>
								<div className="flex flex-col gap-1.5">
									<label className="text-[13px] font-medium text-ink-800">Plan 模式</label>
									<label className="mt-1.5 flex items-center gap-2 text-[13px] text-ink-800">
										<Switch checked={planEnabled} onCheckedChange={setPlanEnabled} />
										<span>开启</span>
										<span className="text-xs text-muted-foreground">先规划再执行</span>
									</label>
								</div>
							</div>

						</div>
					</section>

					{/* 02 能力装配 */}
					<section className="rounded-2xl bg-card p-6 shadow-1">
						{sectionTitle('02', '能力装配', '技能与工具点选装配；子 Agent 在下方现配（增删即生效）')}
						<div className="pl-9">
							<div className="mb-4 flex items-center gap-2.5">
								<div className="flex flex-1 items-center gap-2 rounded-sm bg-card px-3 shadow-1">
									<svg className="size-3.5 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
										<circle cx="11" cy="11" r="7" />
										<path d="m21 21-4.3-4.3" strokeLinecap="round" />
									</svg>
									<input
										value={capQuery}
										onChange={(e) => setCapQuery(e.target.value)}
										placeholder="搜索技能 / 工具 / 子 Agent…"
										className="h-8 flex-1 bg-transparent text-[13px] outline-none"
									/>
								</div>
							<div className="inline-flex h-[30px] rounded-sm bg-ink-100 p-0.5">
								{(['all', 'skill', 'tool', 'sub'] as CapTab[]).map((tab) => (
									<button
										key={tab}
										onClick={() => setCapTab(tab)}
										className={cn(
											'rounded-[4px] px-3 text-xs transition-all duration-150',
											capTab === tab
												? 'bg-card text-ink-900 shadow-1'
												: 'text-ink-500',
										)}
									>
										{{
											all: '全部',
											skill: '技能',
											tool: '工具',
											sub: '子 Agent',
										}[tab]}
									</button>
								))}
							</div>
							</div>

							<div className="space-y-4">
								{capGroups
									.filter((g) => capTab === 'all' || g.tab === capTab)
									.map((g) => (
										<div key={g.tab}>
											<div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-ink-800">
												{g.title}
												<span
													className={cn(
														'grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold',
														g.selected.length ? 'bg-ink-800 text-white dark:bg-ink-200 dark:text-white' : 'bg-ink-100 text-ink-600',
													)}
												>
													{g.selected.length}
												</span>
											</div>
											<CapList
												items={filterCap(g.items)}
												selected={g.selected}
												onToggle={g.onToggle}
												emptyText={g.emptyText}
											/>
										</div>
									))}

								{(capTab === 'all' || capTab === 'sub') && (
									<div>
										<div className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-ink-800">
											子 Agent
											<span
												className={cn(
													'grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold',
													subagents.length ? 'bg-ink-800 text-white dark:bg-ink-200 dark:text-white' : 'bg-ink-100 text-ink-600',
												)}
											>
												{subagents.length}
											</span>
											<span className="ml-auto text-[11px] font-normal text-muted-foreground">
												点击卡片编辑 · 保存后生效
											</span>
										</div>
										<SubagentCards
											items={subagents}
											query={capQuery}
											onEdit={(draft) => setSubEditor({ draft })}
											onDelete={(key) => setSubagents((prev) => prev.filter((it) => it.key !== key))}
										/>
									</div>
								)}
							</div>

							{/* 子 Agent 编辑抽屉：表单 + Markdown 在线预览 */}
							<SubagentEditorSheet
								open={!!subEditor}
								draft={subEditor?.draft ?? null}
								isNew={subEditor ? !subagents.some((it) => it.key === subEditor.draft.key) : false}
								existingNames={subagents
									.filter((it) => it.key !== subEditor?.draft.key)
									.map((it) => it.name.trim())}
								onClose={() => setSubEditor(null)}
								onSave={(item) => {
									setSubagents((prev) =>
										prev.some((it) => it.key === item.key)
											? prev.map((it) => (it.key === item.key ? item : it))
											: [...prev, item],
									);
									setSubEditor(null);
								}}
								onDelete={(key) => {
									setSubagents((prev) => prev.filter((it) => it.key !== key));
									setSubEditor(null);
								}}
							/>
						</div>
					</section>

					{/* 03 表单 */}
					<section className="rounded-2xl bg-card p-6 shadow-1">
						{sectionTitle('03', '表单', '由运行时按触发时机自动发起表单')}
						<div className="space-y-4 pl-9">
							<div className="flex flex-col gap-1.5">
								<label className="text-[13px] font-medium text-ink-800">
									触发时机
								</label>
								<select
									className="h-9 w-full max-w-[260px] rounded-sm border border-ink-200 bg-card px-2 text-[13px] dark:border-ink-700"
									value={formTrigger}
									disabled={!agentForm}
									onChange={(e) => setFormTrigger(e.target.value as FormTrigger)}
								>
									{FORM_TRIGGER_VALUES.map((v) => (
										<option key={v} value={v}>
											{FORM_TRIGGER_LABELS[v]}
										</option>
									))}
								</select>
								{!agentForm && (
									<span className="text-[11px] text-muted-foreground">
										先创建表单才能设置触发时机
									</span>
								)}
							</div>

							{agentForm ? (
								<div className="space-y-2 rounded-md border border-ink-200 p-3 dark:border-ink-700">
									<div className="flex items-center justify-between">
										<div className="space-y-0.5">
											<div className="text-[13.5px] font-semibold">
												{agentForm.title || '（未命名表单）'}
											</div>
											{agentForm.description && (
												<div className="text-xs text-muted-foreground">
													{agentForm.description}
												</div>
											)}
											<div className="text-[11px] text-muted-foreground">
												{formPageCount} 页 · {formItemCount} 字段
											</div>
										</div>
										<div className="flex gap-1.5">
											<Button
												variant="outline"
												size="sm"
												onClick={() => setBuilderOpen(true)}
											>
												编辑
											</Button>
											<Button
												variant="ghost"
												size="sm"
												onClick={() => handleBuilderChange(null)}
												title="移除表单"
												aria-label="移除表单"
											>
												<Trash2 className="size-3.5" />
											</Button>
										</div>
									</div>
									{agentForm.pages?.[0]?.items?.slice(0, 4).map((it: { label?: string; kind?: string }, i: number) => (
										<div
											key={i}
											className="flex items-center justify-between text-[12px]"
										>
											<span className="truncate text-muted-foreground">
												{it.label}
											</span>
											<span className="text-[11px] text-ink-400">{it.kind}</span>
										</div>
									))}
									{(agentForm.pages?.[0]?.items?.length ?? 0) > 4 && (
										<div className="text-[11px] text-muted-foreground">
											… 共 {agentForm.pages?.[0]?.items?.length} 个字段
										</div>
									)}
								</div>
							) : (
								<Button
									variant="outline"
									size="sm"
									onClick={() => {
										setAgentForm({
											id: crypto.randomUUID(),
											title: '',
											description: '',
											pages: [{ key: 'p1', title: '第 1 页', items: [] }],
										});
										setBuilderOpen(true);
									}}
								>
									<Plus className="size-4" />
									创建表单
								</Button>
							)}
						</div>
					</section>
				</main>

				{/* 右侧概览栏 */}
				<aside className="flex flex-col gap-4 lg:sticky lg:top-6">
					<div className="rounded-2xl bg-card p-[18px] shadow-1">
						<h3 className="mb-3 text-[13px] font-bold">配置概览</h3>
						<div className="divide-y divide-dashed divide-ink-200">
							<OvRow k="名称" v={name || '未命名'} />
							<OvRow k="模型" v={model} />
							<OvRow k="技能" v={String(skillIds.length)} />
							<OvRow k="工具" v={String(toolIds.length)} />
							<OvRow k="子 Agent" v={String(subagents.length)} />
							<OvRow
								k="表单"
								v={
									agentForm
										? `${formPageCount} 页 · ${formItemCount} 字段`
										: '未配置'
								}
							/>
							<OvRow k="Plan 模式" v={planEnabled ? '开启' : '未开启'} />
							<OvRow k="技能沉淀" v={skillSedimentation ? '开启' : '未开启'} />
						</div>
					</div>

					<div className="rounded-2xl bg-card p-[18px] shadow-1">
						<h3 className="mb-3 text-[13px] font-bold">完成度</h3>
						<div className="flex flex-col gap-2.5">
							<CheckItem ok={nameOk}>名称已填写 <small className="text-ink-300 dark:text-ink-500">必填</small></CheckItem>
							<CheckItem ok>模型已选择 <small className="text-ink-300 dark:text-ink-500">默认 qwen-plus</small></CheckItem>
							<CheckItem ok={promptOk}>系统提示词 <small className="text-ink-300 dark:text-ink-500">建议填写</small></CheckItem>
							<CheckItem ok={capsOk}>已装配 {capsCount} 项能力 <small className="text-ink-300 dark:text-ink-500">≥1 项</small></CheckItem>
							<CheckItem ok={formOk}>
								表单 {agentForm ? `已配置（${formPageCount} 页 · ${formItemCount} 字段）` : '未配置'}
								<small className="text-ink-300 dark:text-ink-500">可选</small>
							</CheckItem>
						</div>
					</div>

					<div className="rounded-2xl bg-card p-[18px] shadow-1">
						<div className="flex flex-col gap-2">
							<Button onClick={() => void save()} disabled={!canSave || saving}>
								{saving ? '保存中…' : '保存并发布'}
							</Button>
							<Button variant="outline" onClick={() => void save()} disabled={!canSave || saving}>
								仅保存
							</Button>
							<Button variant="ghost" onClick={() => navigate('/admin/agents')}>
								取消
							</Button>
						</div>
						<p className="mt-3 text-[11.5px] leading-relaxed text-ink-300 dark:text-ink-500">
							发布后立即在智能体广场对终端用户可见；仅保存则保留为草稿。
						</p>
					</div>
				</aside>
			</div>

			{/* FormBuilder 全屏 Dialog */}
			<Dialog open={builderOpen} onOpenChange={setBuilderOpen}>
				<DialogContent
					className="!w-screen !max-w-none h-screen max-h-none rounded-none p-0"
					showCloseButton={false}
				>
					<div className="flex h-full flex-col">
						<header className="flex items-center justify-between border-b border-ink-200 px-4 py-2 dark:border-ink-700">
							<h2 className="flex items-center gap-1.5 text-sm font-semibold">
								<FileText className="size-4" />
								表单编辑器
							</h2>
							<Button
								variant="ghost"
								size="icon-sm"
								title="关闭"
								aria-label="关闭"
								onClick={() => setBuilderOpen(false)}
							>
								<X className="size-4" />
							</Button>
						</header>
						<div className="flex-1 overflow-hidden">
							{agentForm && (
								<FormBuilder
									initialValue={agentForm}
									onChange={(next) => handleBuilderChange(next)}
								/>
							)}
						</div>
					</div>
				</DialogContent>
			</Dialog>
		</div>
	);
}
