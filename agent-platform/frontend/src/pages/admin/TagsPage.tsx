import { Pencil, Plus, Tag as TagIcon, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

import { platformApi } from '@/api/platform';
import type { PlatformTag } from '@/api/platform';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

/**
 * 标签管理（2026-09-20 标签系统）：管理员统一定义的封闭标签集。
 *
 * 数据走 `/api/admin/tags`（权限码 admin:access）；支持建/改/停用/排序/删除，
 * 计数展示两侧挂载量。删除前需确认（关联行随 FK CASCADE 清理）。
 */
export function TagsPage() {
	const [tags, setTags] = useState<PlatformTag[]>([]);
	const [loading, setLoading] = useState(true);
	/** 编辑态：null=关闭；id 为空 = 新建。 */
	const [editor, setEditor] = useState<{ id?: string; name: string; color: string; sort: string; enabled: boolean } | null>(null);
	const [saving, setSaving] = useState(false);
	const [deleting, setDeleting] = useState<PlatformTag | null>(null);

	const reload = () =>
		platformApi
			.listAdminTags()
			.then(setTags)
			.catch(() => setTags([]))
			.finally(() => setLoading(false));

	useEffect(() => {
		reload();
	}, []);

	const openCreate = () =>
		setEditor({ name: '', color: '', sort: '0', enabled: true });

	const openEdit = (tag: PlatformTag) =>
		setEditor({
			id: tag.id,
			name: tag.name,
			color: tag.color ?? '',
			sort: String(tag.sort ?? 0),
			enabled: tag.enabled ?? true,
		});

	const save = async () => {
		if (!editor || !editor.name.trim() || saving) return;
		setSaving(true);
		try {
			const body = {
				name: editor.name.trim(),
				color: editor.color.trim() || undefined,
				sort: Number(editor.sort) || 0,
				enabled: editor.enabled,
			};
			await platformApi.saveTag(body, editor.id);
			setEditor(null);
			reload();
		} finally {
			setSaving(false);
		}
	};

	const remove = async () => {
		if (!deleting) return;
		await platformApi.removeTag(deleting.id);
		setDeleting(null);
		reload();
	};

	const toggleEnabled = async (tag: PlatformTag, enabled: boolean) => {
		await platformApi.saveTag(
			{ name: tag.name, color: tag.color ?? undefined, sort: tag.sort ?? 0, enabled },
			tag.id,
		);
		reload();
	};

	return (
		<div className="w-full p-6">
			<div className="mb-5 flex items-center gap-3">
				<TagIcon className="size-5" />
				<h1 className="text-lg font-semibold">标签管理</h1>
				<span className="text-xs text-muted-foreground">
					统一运营智能体与知识库标签；改名全平台生效，停用标签不再出现在筛选里
				</span>
				<Button size="sm" className="ml-auto" onClick={openCreate}>
					<Plus className="size-4" />
					新建标签
				</Button>
			</div>

			<div className="rounded-2xl bg-card shadow-1">
				{loading ? (
					<div className="flex justify-center py-12">
						<Spinner />
					</div>
				) : tags.length === 0 ? (
					<p className="py-12 text-center text-[13px] text-muted-foreground">
						还没有标签，点右上角「新建标签」创建第一个。
					</p>
				) : (
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>标签</TableHead>
								<TableHead>排序</TableHead>
								<TableHead>智能体</TableHead>
								<TableHead>知识库</TableHead>
								<TableHead>启用</TableHead>
								<TableHead className="text-right">操作</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{tags.map((tag) => (
								<TableRow key={tag.id} className={cn(!tag.enabled && 'opacity-50')}>
									<TableCell>
										<span className="inline-flex items-center gap-2">
											{tag.color && (
												<span
													className="size-2.5 rounded-full"
													style={{ backgroundColor: tag.color }}
												/>
											)}
											<span className="font-medium">{tag.name}</span>
										</span>
									</TableCell>
									<TableCell className="text-muted-foreground">{tag.sort ?? 0}</TableCell>
									<TableCell className="text-muted-foreground">{tag.agentCount ?? 0}</TableCell>
									<TableCell className="text-muted-foreground">{tag.kbCount ?? 0}</TableCell>
									<TableCell>
										<Switch
											checked={tag.enabled ?? true}
											onCheckedChange={(v) => toggleEnabled(tag, v)}
										/>
									</TableCell>
									<TableCell className="text-right">
										<Button variant="ghost" size="icon" onClick={() => openEdit(tag)}>
											<Pencil className="size-4" />
										</Button>
										<Button
											variant="ghost"
											size="icon"
											className="text-destructive"
											onClick={() => setDeleting(tag)}
										>
											<Trash2 className="size-4" />
										</Button>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				)}
			</div>

			{/* 新建 / 编辑 */}
			<Dialog open={!!editor} onOpenChange={(open) => !open && setEditor(null)}>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{editor?.id ? '编辑标签' : '新建标签'}</DialogTitle>
					</DialogHeader>
					<div className="space-y-4 py-2">
						<div className="flex flex-col gap-1.5">
							<label className="text-[13px] font-medium text-ink-800">
								名称 <span className="text-destructive">*</span>
							</label>
							<Input
								value={editor?.name ?? ''}
								onChange={(e) =>
									setEditor((prev) => (prev ? { ...prev, name: e.target.value } : prev))
								}
								placeholder="例如：数据分析"
								maxLength={64}
							/>
						</div>
						<div className="grid grid-cols-2 gap-3">
							<div className="flex flex-col gap-1.5">
								<label className="text-[13px] font-medium text-ink-800">颜色（可选）</label>
								<Input
									value={editor?.color ?? ''}
									onChange={(e) =>
										setEditor((prev) => (prev ? { ...prev, color: e.target.value } : prev))
									}
									placeholder="#0F6E56"
								/>
							</div>
							<div className="flex flex-col gap-1.5">
								<label className="text-[13px] font-medium text-ink-800">排序（小在前）</label>
								<Input
									value={editor?.sort ?? '0'}
									onChange={(e) =>
										setEditor((prev) =>
											prev ? { ...prev, sort: e.target.value.replace(/\D/g, '') } : prev,
										)
									}
									inputMode="numeric"
								/>
							</div>
						</div>
						<label className="flex items-center gap-2 whitespace-nowrap text-[13px] text-ink-800">
							<Switch
								checked={editor?.enabled ?? true}
								onCheckedChange={(v) =>
									setEditor((prev) => (prev ? { ...prev, enabled: v } : prev))
								}
							/>
							启用（停用后不在筛选与下拉中出现，已有挂载保留）
						</label>
					</div>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setEditor(null)}>
							取消
						</Button>
						<Button onClick={save} disabled={saving || !editor?.name.trim()}>
							保存
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* 删除确认 */}
			<Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
				<DialogContent className="max-w-sm">
					<DialogHeader>
						<DialogTitle>删除标签</DialogTitle>
					</DialogHeader>
					<p className="py-2 text-[13px] text-muted-foreground">
						确定删除标签「{deleting?.name}」？它与
						{deleting?.agentCount ?? 0} 个智能体、{deleting?.kbCount ?? 0} 个知识库的关联将一并移除，不可恢复。
					</p>
					<DialogFooter>
						<Button variant="ghost" onClick={() => setDeleting(null)}>
							取消
						</Button>
						<Button variant="destructive" onClick={remove}>
							删除
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
