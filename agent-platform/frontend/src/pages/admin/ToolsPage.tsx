import { Plus, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { platformApi } from '@/api/platform';
import type { PlatformTool } from '@/api/platform';
import { AdminTableActions } from '@/components/admin/AdminTableActions';
import { PermissionGuard } from '@/components/auth/PermissionGuard';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Card, CardContent } from '@/components/ui/card.tsx';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog.tsx';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field.tsx';
import { Input } from '@/components/ui/input.tsx';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { StatusDot } from '@/components/ui/status-dot';
import { Switch } from '@/components/ui/switch';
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

export function ToolsPage() {
	const { t } = useTranslation();
	const [tools, setTools] = useState<PlatformTool[]>([]);
	const [loading, setLoading] = useState(true);
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState<PlatformTool | null>(null);
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [toolType, setToolType] = useState('builtin');
	const [executionMode, setExecutionMode] = useState<'internal' | 'external'>('internal');
	const [askConfirmation, setAskConfirmation] = useState(false);
	const [inputSchema, setInputSchema] = useState('');
	const [active, setActive] = useState(true);

	const load = useCallback(() => {
		setLoading(true);
		platformApi
			.listTools({ size: 100 })
			.then(setTools)
			.catch(() => setTools([]))
			.finally(() => setLoading(false));
	}, []);

	useEffect(() => {
		load();
	}, [load]);

	const openCreate = () => {
		setEditing(null);
		setName('');
		setDescription('');
		setToolType('builtin');
		setExecutionMode('internal');
		setAskConfirmation(false);
		setInputSchema('');
		setActive(true);
		setOpen(true);
	};

	const openEdit = (t: PlatformTool) => {
		setEditing(t);
		setName(t.name);
		setDescription(t.description ?? '');
		setToolType(t.toolType ?? 'builtin');
		setExecutionMode(t.executionMode);
		setAskConfirmation(t.askConfirmation);
		setInputSchema(t.inputSchema ? JSON.stringify(t.inputSchema, null, 2) : '');
		setActive(t.status === 'active');
		setOpen(true);
	};

	const save = async () => {
		if (!name.trim()) return;
		let schema: Record<string, unknown> | null = null;
		if (inputSchema.trim()) {
			try {
				schema = JSON.parse(inputSchema) as Record<string, unknown>;
			} catch {
				schema = null;
			}
		}
		await platformApi.saveTool(
			{
				name: name.trim(),
				description: description.trim() || undefined,
				toolType,
				executionMode,
				askConfirmation,
				inputSchema: schema,
				status: active ? 'active' : 'inactive',
			},
			editing?.id,
		);
		setOpen(false);
		load();
	};

	const toggleStatus = async (t: PlatformTool) => {
		await platformApi.updateToolStatus(t.id, t.status === 'active' ? 'inactive' : 'active');
		load();
	};

	const remove = async (t: PlatformTool) => {
		await platformApi.removeTool(t.id);
		load();
	};

	return (
		<div className="p-6 space-y-4">
			<div className="flex items-center justify-between">
				<div>
					<h1 className="text-xl font-semibold">{t('adminNav.tools')}</h1>
					<p className="text-sm text-muted-fg">平台工具资源 CRUD（internal / external / HITL）</p>
				</div>
				<div className="flex gap-2">
					<Button variant="outline" size="icon" onClick={load} disabled={loading}>
						<RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
					</Button>
					<PermissionGuard permissions={['tool:new']}>
						<Button onClick={openCreate}>
							<Plus className="size-4" />
							新建工具
						</Button>
					</PermissionGuard>
				</div>
			</div>

			<Card>
				<CardContent className="p-0">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>名称</TableHead>
								<TableHead>描述</TableHead>
								<TableHead>类型</TableHead>
								<TableHead>执行模式</TableHead>
								<TableHead>确认</TableHead>
								<TableHead>状态</TableHead>
								<TableHead className="text-right">操作</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{tools.length === 0 && (
								<TableRow>
									<TableCell colSpan={7} className="text-center text-muted-fg py-8">
										{loading ? '加载中…' : '暂无工具'}
									</TableCell>
								</TableRow>
							)}
							{tools.map((t) => (
								<TableRow key={t.id}>
									<TableCell className="font-medium">{t.name}</TableCell>
									<TableCell className="text-xs text-muted-fg max-w-[260px] truncate">
										{t.description || '—'}
									</TableCell>
									<TableCell className="text-xs">{t.toolType}</TableCell>
									<TableCell>
										<Badge variant={t.executionMode === 'external' ? 'secondary' : 'outline'}>
											{t.executionMode}
										</Badge>
									</TableCell>
									<TableCell className="text-xs">{t.askConfirmation ? '是' : '否'}</TableCell>
									<TableCell>
									<div className="flex items-center gap-2">
										<StatusDot state={t.status === 'active' ? 'success' : 'idle'} />
										<span className="text-sm">
											{t.status === 'active' ? '启用' : '停用'}
										</span>
									</div>
									</TableCell>
									<TableCell className="text-right">
										<AdminTableActions
											onEdit={() => openEdit(t)}
											editPermissions={['tool:edit']}
											isActive={t.status === 'active'}
											onToggle={() => void toggleStatus(t)}
											togglePermissions={['tool:block']}
											onRemove={() => void remove(t)}
											removePermissions={['tool:remove']}
											removeConfirm={`确认删除工具「${t.name}」？`}
										/>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</CardContent>
			</Card>

			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="sm:max-w-xl">
					<DialogHeader>
						<DialogTitle>{editing ? '编辑工具' : '新建工具'}</DialogTitle>
						<DialogDescription>名称、执行模式与 JSON Schema 输入定义</DialogDescription>
					</DialogHeader>
					<FieldGroup>
						<Field>
							<FieldLabel>名称</FieldLabel>
							<Input value={name} onChange={(e) => setName(e.target.value)} />
						</Field>
						<Field>
							<FieldLabel>描述</FieldLabel>
							<Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
						</Field>
						<div className="grid grid-cols-2 gap-4">
							<Field>
								<FieldLabel>工具类型</FieldLabel>
								<Select value={toolType} onValueChange={setToolType}>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="builtin">builtin</SelectItem>
										<SelectItem value="mcp">mcp</SelectItem>
									</SelectContent>
								</Select>
							</Field>
							<Field>
								<FieldLabel>执行模式</FieldLabel>
								<Select value={executionMode} onValueChange={(v) => setExecutionMode(v as 'internal' | 'external')}>
									<SelectTrigger className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="internal">internal（内部执行）</SelectItem>
										<SelectItem value="external">external（外部挂起）</SelectItem>
									</SelectContent>
								</Select>
							</Field>
						</div>
						<Field>
							<FieldLabel>inputSchema（JSON，可选）</FieldLabel>
							<Textarea
								rows={5}
								className="font-mono text-xs max-h-60 overflow-y-auto"
								value={inputSchema}
								onChange={(e) => setInputSchema(e.target.value)}
								placeholder={'{"type":"object","properties":{...},"required":[]}'}
							/>
						</Field>
						<div className="flex gap-8">
							<label className="flex items-center gap-2 text-sm">
								<Switch checked={askConfirmation} onCheckedChange={setAskConfirmation} />
								调用前人工确认
							</label>
							<label className="flex items-center gap-2 text-sm">
								<Switch checked={active} onCheckedChange={setActive} />
								启用
							</label>
						</div>
					</FieldGroup>
					<DialogFooter>
						<Button variant="outline" onClick={() => setOpen(false)}>
							取消
						</Button>
						<PermissionGuard permissions={[editing ? 'tool:edit' : 'tool:new']}>
							<Button onClick={() => void save()} disabled={!name.trim()}>
								保存
							</Button>
						</PermissionGuard>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
