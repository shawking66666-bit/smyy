import { Blocks, FilePlus2, Maximize2, Minimize2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { platformApi } from '@/api/platform';
import type { PlatformSkill } from '@/api/platform';
import { AdminTableActions } from '@/components/admin/AdminTableActions';
import { PermissionGuard } from '@/components/auth/PermissionGuard';
import { Markdown } from '@/components/markdown';
import { SkillRepoImportDialog } from '@/components/dialog/SkillRepoImportDialog';
import { Button } from '@/components/ui/button.tsx';
import {
	Card,
	CardContent,
} from '@/components/ui/card.tsx';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog.tsx';
import { FieldLabel } from '@/components/ui/field.tsx';
import { Input } from '@/components/ui/input.tsx';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select.tsx';
import { StatusDot } from '@/components/ui/status-dot';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table.tsx';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/i18n/useI18n';

export function SkillsPage() {
	const { t } = useTranslation();
	const [skills, setSkills] = useState<PlatformSkill[]>([]);
	const [loading, setLoading] = useState(true);
	const [open, setOpen] = useState(false);
	const [importOpen, setImportOpen] = useState(false);
	const [editing, setEditing] = useState<PlatformSkill | null>(null);
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [implementationType, setImplementationType] = useState('skill');
	const [content, setContent] = useState('');
	const [contentView, setContentView] = useState<'edit' | 'preview'>('edit');
	const [fullscreen, setFullscreen] = useState(false);
	const [resources, setResources] = useState<Array<{ path: string; body: string }>>([]);
	const [active, setActive] = useState(true);

	const load = useCallback(() => {
		setLoading(true);
		platformApi
			.listSkills({ size: 100 })
			.then(setSkills)
			.catch(() => setSkills([]))
			.finally(() => setLoading(false));
	}, []);

	useEffect(() => {
		load();
	}, [load]);

	// 全屏编辑模式：Esc 退出
	useEffect(() => {
		if (!fullscreen) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') setFullscreen(false);
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [fullscreen]);

	const openCreate = () => {
		setEditing(null);
		setName('');
		setDescription('');
		setImplementationType('skill');
		setContent('');
		setContentView('edit');
		setFullscreen(false);
		setResources([]);
		setActive(true);
		setOpen(true);
	};

	const openEdit = (s: PlatformSkill) => {
		setEditing(s);
		setName(s.name);
		setDescription(s.description ?? '');
		setImplementationType(s.implementationType ?? 'skill');
		setContent(s.content ?? '');
		setContentView('edit');
		setFullscreen(false);
		setResources(
			Object.entries(s.resources ?? {}).map(([path, body]) => ({ path, body })),
		);
		setActive(s.status === 'active');
		setOpen(true);
	};

	const save = async () => {
		if (!name.trim()) return;
		const resourceMap: Record<string, string> = {};
		for (const r of resources) {
			const p = r.path.trim();
			if (p) resourceMap[p] = r.body;
		}
		await platformApi.saveSkill(
			{
				name: name.trim(),
				description: description.trim() || undefined,
				implementationType: implementationType || undefined,
				status: active ? 'active' : 'inactive',
				content: content.trim() || undefined,
				resources: resourceMap,
			},
			editing?.id,
		);
		setOpen(false);
		load();
	};

	const updateResource = (index: number, patch: Partial<{ path: string; body: string }>) => {
		setResources((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
	};

	const toggleStatus = async (s: PlatformSkill) => {
		await platformApi.updateSkillStatus(s.id, s.status === 'active' ? 'inactive' : 'active');
		load();
	};

	const remove = async (s: PlatformSkill) => {
		await platformApi.removeSkill(s.id);
		load();
	};

	return (
		// 与其他工作台页（定时任务/我的模型/知识库）同构：自带 h-14 页头导航条
		<div className="flex h-full flex-col bg-canvas">
			<header className="flex h-14 shrink-0 items-center justify-between px-6 shadow-[inset_0_-1px_0_rgba(34,42,53,0.08)]">
				<h1 className="text-lg font-semibold">{t('spaceNav.skills')}</h1>
				<div className="flex items-center gap-3">
					<span className="text-sm text-muted-foreground">平台技能库</span>
					<div className="flex gap-2">
						<Button variant="outline" size="icon" onClick={load} disabled={loading}>
							<RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
						</Button>
						<PermissionGuard permissions={['skill:new']}>
							<Button variant="outline" onClick={() => setImportOpen(true)}>
								<Blocks className="size-4" />
								从技能仓库导入
							</Button>
						</PermissionGuard>
						<PermissionGuard permissions={['skill:new']}>
							<Button onClick={openCreate}>
								<Plus className="size-4" />
								新建技能
							</Button>
						</PermissionGuard>
					</div>
				</div>
			</header>
			<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
			<Card>
				<CardContent className="p-0">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>名称</TableHead>
								<TableHead>描述</TableHead>
								<TableHead>类型</TableHead>
								<TableHead>状态</TableHead>
								<TableHead className="text-right">操作</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{skills.length === 0 && (
								<TableRow>
									<TableCell colSpan={5} className="text-center text-muted-fg py-8">
										{loading ? '加载中…' : '暂无技能'}
									</TableCell>
								</TableRow>
							)}
							{skills.map((s) => (
								<TableRow key={s.id}>
									<TableCell className="font-medium">{s.name}</TableCell>
									<TableCell className="text-xs text-muted-fg max-w-[320px] truncate">
										{s.description || '—'}
									</TableCell>
									<TableCell className="text-xs">
									<span>{s.implementationType}</span>
									{(s.content || Object.keys(s.resources ?? {}).length > 0) && (
										<span className="ml-2 inline-flex items-center gap-1 text-muted-fg">
											{s.content && <span title="含正文">📄</span>}
											{Object.keys(s.resources ?? {}).length > 0 && (
												<span title="含资源文件">📎{Object.keys(s.resources ?? {}).length}</span>
											)}
										</span>
									)}
								</TableCell>
									<TableCell>
									<div className="flex items-center gap-2">
										<StatusDot state={s.status === 'active' ? 'success' : 'idle'} />
										<span className="text-sm">
											{s.status === 'active' ? '启用' : '停用'}
										</span>
									</div>
									</TableCell>
									<TableCell className="text-right">
										<AdminTableActions
											onEdit={() => openEdit(s)}
											editPermissions={['skill:edit']}
											isActive={s.status === 'active'}
											onToggle={() => void toggleStatus(s)}
											togglePermissions={['skill:switch']}
											onRemove={() => void remove(s)}
											removePermissions={['skill:remove']}
											removeConfirm={`确认删除技能「${s.name}」？`}
										/>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</CardContent>
			</Card>

			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="flex h-[90vh] flex-col gap-3 overflow-hidden sm:max-w-3xl">
					<DialogHeader className="shrink-0 gap-1">
						<DialogTitle>{editing ? '编辑技能' : '新建技能'}</DialogTitle>
						<DialogDescription>
							技能 = 名称 + 描述（模型判断何时使用）+ 正文（Markdown 操作指引，技能本体）
						</DialogDescription>
					</DialogHeader>
					<div className="flex min-h-0 flex-1 flex-col gap-3">
						<div className="grid shrink-0 grid-cols-2 gap-3">
							<div className="flex flex-col gap-1.5">
								<FieldLabel>名称</FieldLabel>
								<Input value={name} onChange={(e) => setName(e.target.value)} placeholder="如 pdf-report" />
							</div>
							<div className="flex flex-col gap-1.5">
								<FieldLabel>实现类型</FieldLabel>
								<Select value={implementationType} onValueChange={setImplementationType}>
									<SelectTrigger>
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="skill">skill</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
						<div className="flex shrink-0 flex-col gap-1.5">
							<FieldLabel>描述</FieldLabel>
							<Textarea
								rows={2}
								className="field-sizing-fixed"
								value={description}
								onChange={(e) => setDescription(e.target.value)}
								placeholder="一句话说明技能做什么、什么场景下使用——模型靠它判断何时触发"
							/>
						</div>
						<div className="flex min-h-0 flex-1 flex-col gap-1.5">
							<div className="flex shrink-0 items-center justify-between">
								<FieldLabel>技能正文（Markdown）</FieldLabel>
								<div className="flex items-center gap-1">
									<Tabs value={contentView} onValueChange={(v) => setContentView(v as 'edit' | 'preview')}>
										<TabsList className="h-7">
											<TabsTrigger value="edit" className="text-xs px-2.5">编辑</TabsTrigger>
											<TabsTrigger value="preview" className="text-xs px-2.5">预览</TabsTrigger>
										</TabsList>
									</Tabs>
									<Button
										type="button"
										variant="ghost"
										size="icon"
										className="size-7"
										title="全屏编辑"
										onClick={() => setFullscreen(true)}
									>
										<Maximize2 className="size-3.5" />
									</Button>
								</div>
							</div>
							{contentView === 'preview' ? (
								<div className="min-h-0 flex-1 overflow-y-auto rounded-md border p-3">
									{content.trim() ? (
										<Markdown>{content}</Markdown>
									) : (
										<p className="text-xs text-muted-fg">暂无正文，切回「编辑」填写</p>
									)}
								</div>
							) : (
								<Textarea
									className="field-sizing-fixed min-h-0 flex-1 resize-none font-mono text-xs"
									value={content}
									onChange={(e) => setContent(e.target.value)}
									placeholder={'# 步骤\n\n1. 第一步怎么做\n2. 第二步怎么做\n\n> 相对路径可直接引用下方资源文件，如 scripts/render.py'}
								/>
							)}
						</div>
						<div className="flex shrink-0 flex-col gap-1.5">
							<div className="flex items-center justify-between">
								<FieldLabel>资源文件（脚本 / 参考文档，文本）</FieldLabel>
								<Button
									type="button"
									variant="outline"
									size="sm"
									className="h-7"
									onClick={() => setResources((prev) => [...prev, { path: '', body: '' }])}
								>
									<FilePlus2 className="size-3.5" />
									添加文件
								</Button>
							</div>
							{resources.length === 0 ? (
								<p className="text-xs text-muted-fg">
									可选。可附带 scripts/*.py、references/*.md 等文本文件，随技能加载进会话工作区。
								</p>
							) : (
								<div className="max-h-[24vh] space-y-2 overflow-y-auto">
									{resources.map((r, i) => (
										<div key={i} className="space-y-2 rounded-md border p-2">
											<div className="flex items-center gap-2">
												<Input
													value={r.path}
													onChange={(e) => updateResource(i, { path: e.target.value })}
													placeholder="相对路径，如 scripts/render.py"
													className="font-mono text-xs"
												/>
												<Button
													type="button"
													variant="ghost"
													size="icon"
													className="size-7 shrink-0"
													onClick={() => setResources((prev) => prev.filter((_, j) => j !== i))}
												>
													<Trash2 className="size-4 text-destructive" />
												</Button>
											</div>
											<Textarea
												rows={2}
												className="field-sizing-fixed font-mono text-xs"
												value={r.body}
												onChange={(e) => updateResource(i, { body: e.target.value })}
												placeholder="文件内容"
											/>
										</div>
									))}
								</div>
							)}
						</div>
						{editing?.originDir && (
							<div className="flex shrink-0 items-center gap-2 text-xs text-muted-fg">
								<span className="shrink-0">磁盘源目录（导入快照，只读）：</span>
								<span className="truncate font-mono" title={editing.originDir}>
									{editing.originDir}
								</span>
							</div>
						)}
						<label className="flex shrink-0 items-center gap-2 text-sm">
							<Switch checked={active} onCheckedChange={setActive} />
							启用
						</label>
					</div>
					<DialogFooter className="shrink-0">
						<Button variant="outline" onClick={() => setOpen(false)}>
							取消
						</Button>
						<PermissionGuard permissions={[editing ? 'skill:edit' : 'skill:new']}>
							<Button onClick={() => void save()} disabled={!name.trim()}>
								保存
							</Button>
						</PermissionGuard>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{fullscreen &&
				open &&
				createPortal(
					<div className="fixed inset-0 z-[70] flex flex-col bg-background">
						<div className="flex items-center justify-between border-b px-4 py-2.5">
							<div className="text-sm font-medium">
								技能正文（Markdown）
								{name && <span className="ml-2 text-muted-fg">{name}</span>}
							</div>
							<div className="flex items-center gap-1">
								<Tabs value={contentView} onValueChange={(v) => setContentView(v as 'edit' | 'preview')}>
									<TabsList className="h-7">
										<TabsTrigger value="edit" className="text-xs px-2.5">编辑</TabsTrigger>
										<TabsTrigger value="preview" className="text-xs px-2.5">预览</TabsTrigger>
									</TabsList>
								</Tabs>
								<Button
									variant="ghost"
									size="icon"
									title="退出全屏（Esc）"
									onClick={() => setFullscreen(false)}
								>
									<Minimize2 className="size-4" />
								</Button>
							</div>
						</div>
						<div className="min-h-0 flex-1 p-4">
							{contentView === 'preview' ? (
								<div className="h-full overflow-y-auto rounded-md border p-4">
									{content.trim() ? (
										<Markdown>{content}</Markdown>
									) : (
										<p className="text-xs text-muted-fg">暂无正文，切回「编辑」填写</p>
									)}
								</div>
							) : (
								<Textarea
									className="field-sizing-fixed h-full resize-none font-mono text-sm"
									value={content}
									onChange={(e) => setContent(e.target.value)}
									placeholder={'# 步骤\n\n1. 第一步怎么做\n2. 第二步怎么做\n\n> 相对路径可直接引用下方资源文件，如 scripts/render.py'}
								/>
							)}
						</div>
					</div>,
					document.body,
				)}

			<SkillRepoImportDialog
				open={importOpen}
				onOpenChange={setImportOpen}
				installedNames={new Set(skills.map((s) => s.name))}
				onImported={load}
			/>
			</div>
		</div>
	);
}
