import {
	Database,
	Globe,
	Pencil,
	Plus,
	Search,
	ServerCog,
	Trash2,
	Type as TypeIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';

import type {
	ExternalProvider,
	KnowledgeBaseScope,
	KnowledgeBaseType,
	KnowledgeBaseView,
	PlatformTagLite,
} from '@/api';
import { platformApi } from '@/api/platform';
import { CreateKnowledgeBaseDialog } from '@/components/dialog/CreateKnowledgeBaseDialog.tsx';
import { DeleteDialog } from '@/components/dialog/DeleteDialog.tsx';
import { EditKnowledgeBaseDialog } from '@/components/dialog/EditKnowledgeBaseDialog.tsx';
import { KnowledgeSearchDrawer } from '@/components/drawer/KnowledgeSearchDrawer.tsx';
import { KnowledgeDocumentsPanel } from '@/components/knowledge/KnowledgeDocumentsPanel.tsx';
import { KnowledgeGrantsPanel } from '@/components/knowledge/KnowledgeGrantsPanel.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Card, CardContent } from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { Sheet, SheetContent } from '@/components/ui/sheet.tsx';
import { Spinner } from '@/components/ui/spinner.tsx';
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table.tsx';
import { cn } from '@/lib/utils';
import { useKnowledgeBases } from '@/hooks/useKnowledgeBases.ts';

/* ------------------------------------------------------------------ */
/* Type visual language                                                */
/* ------------------------------------------------------------------ */

/** Icon + tinted tile per knowledge-base type. */
const TYPE_META: Record<
	KnowledgeBaseType,
	{ key: string; icon: typeof Database; tile: string }
> = {
	rag: { key: 'rag', icon: Database, tile: 'bg-primary/10 text-primary' },
	external: {
		key: 'external',
		icon: Globe,
		tile: 'bg-semantic-info/10 text-semantic-info',
	},
	text: {
		key: 'text',
		icon: TypeIcon,
		tile: 'bg-ink-100 text-ink-600',
	},
};

/** Mono kind label shown inside the tile, mirroring KbRow's `kind`. */
const TYPE_KIND: Record<KnowledgeBaseType, string> = {
	rag: 'RAG',
	external: 'EXT',
	text: 'TXT',
};

const EXTERNAL_PROVIDER_LABEL: Record<ExternalProvider, string> = {
	ragflow: 'knowledge.external.provider.ragflow',
	dify: 'knowledge.external.provider.dify',
	bailian: 'knowledge.external.provider.bailian',
};

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

function TypeTile({ type, size = 'md' }: { type: KnowledgeBaseType; size?: 'md' | 'lg' }) {
	const meta = TYPE_META[type];
	const Icon = meta.icon;
	return (
		<div
			className={cn(
				'grid shrink-0 place-items-center rounded-[10px] font-mono tracking-tight',
				meta.tile,
				size === 'lg' ? 'size-11 text-[10px] font-semibold' : 'size-9 text-[9px] font-semibold',
			)}
			aria-hidden
		>
			{size === 'lg' ? (
				<span className="flex flex-col items-center gap-0.5">
					<Icon className="size-4" />
					{TYPE_KIND[type]}
				</span>
			) : (
				TYPE_KIND[type]
			)}
		</div>
	);
}

/** Small bordered mono chip for spec values (embedding model, endpoint…). */
function SpecChip({ children }: { children: ReactNode }) {
	return (
		<span className="inline-flex max-w-full items-center gap-1 truncate rounded-md border border-border bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-ink-600">
			{children}
		</span>
	);
}

/* ------------------------------------------------------------------ */
/* Detail drawer                                                       */
/* ------------------------------------------------------------------ */

interface DetailPanelProps {
	knowledgeBase?: KnowledgeBaseView;
	onTest?: () => void;
	onEdit?: () => void;
}

function DetailPanel({ knowledgeBase, onTest, onEdit }: DetailPanelProps) {
	const { t } = useTranslation();

	if (!knowledgeBase) {
		return (
			<div className="flex h-full items-center justify-center">
				<span className="text-sm text-muted-foreground">{t('knowledge.selectHint')}</span>
			</div>
		);
	}

	// The server only returns `externalProvider` / `externalEndpoint`
	// for the owner / an admin — `null` otherwise. Gating the display on
	// these fields therefore also enforces the visibility rule.
	const isExternalVisible =
		knowledgeBase.type === 'external' &&
		knowledgeBase.externalEndpoint !== null &&
		knowledgeBase.externalProvider !== null;
	const embeddingModel =
		knowledgeBase.type === 'rag' && knowledgeBase.embeddingModelConfig
			? ((knowledgeBase.embeddingModelConfig.model as string | undefined) ?? null)
			: null;
	const chunkSize =
		knowledgeBase.type === 'rag' ? knowledgeBase.chunkSize : null;
	const chunkOverlap =
		knowledgeBase.type === 'rag' ? knowledgeBase.chunkOverlap : null;
	const canManage = knowledgeBase.permission === 'WRITE' || knowledgeBase.editable;

	return (
		<div className="flex h-full flex-col">
			{/* ── Workspace header ─────────────────────────────────── */}
			{/* pr-14 keeps the action buttons clear of the Sheet's built-in
			    close button (absolute top-3 right-3). */}
			<div className="flex shrink-0 items-start gap-x-4 border-b border-border pb-5 pl-6 pr-14 pt-6">
				<TypeTile type={knowledgeBase.type} size="lg" />
				<div className="flex min-w-0 flex-1 flex-col gap-y-1">
					<div className="flex items-center gap-x-2">
						<h2 className="truncate font-heading text-lg font-medium tracking-[-0.015em] text-ink-900">
							{knowledgeBase.name}
						</h2>
						{!knowledgeBase.editable && (
							<Badge variant="secondary" title={t('common.readOnlyTooltip')}>
								{t('common.readOnly')}
							</Badge>
						)}
					</div>
					{knowledgeBase.description ? (
						<p className="text-sm leading-relaxed text-muted-foreground">
							{knowledgeBase.description}
						</p>
					) : null}
					<div className="mt-1.5 flex flex-wrap items-center gap-1.5">
						<Badge variant="outline">{t(`knowledge.type.${knowledgeBase.type}`)}</Badge>
						<Badge variant={canManage ? 'outline' : 'secondary'}>
							{t(`knowledge.permission.${knowledgeBase.permission.toLowerCase()}`)}
						</Badge>
						{(knowledgeBase.tags ?? []).map((tg) => (
							<Badge
								key={tg.id}
								variant="outline"
								style={
									tg.color
										? { borderColor: tg.color, color: tg.color }
										: undefined
								}
							>
								{tg.name}
							</Badge>
						))}
						<span className="text-xs text-muted-foreground">
							{t('knowledge.detail.owner')}
							<span className="text-foreground">{knowledgeBase.owner.name}</span>
						</span>
					</div>
					{(embeddingModel || isExternalVisible || chunkSize != null) && (
						<div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
							{embeddingModel && (
								<SpecChip>
									<ServerCog className="size-3" />
									{embeddingModel}
								</SpecChip>
							)}
							{isExternalVisible && (
								<SpecChip>
									{t(EXTERNAL_PROVIDER_LABEL[knowledgeBase.externalProvider as ExternalProvider])}
									<span className="text-ink-300">·</span>
									{knowledgeBase.externalEndpoint}
								</SpecChip>
							)}
							{chunkSize != null && (
								<SpecChip>
									{t('knowledge.detail.chunking', {
										size: chunkSize,
										overlap: chunkOverlap ?? 0,
									})}
								</SpecChip>
							)}
						</div>
					)}
				</div>
				<div className="flex shrink-0 items-center gap-x-2 pt-0.5">
					{onEdit && canManage && (
						<Button size="sm" variant="ghost" onClick={onEdit}>
							<Pencil className="size-3.5" />
							{t('common.edit')}
						</Button>
					)}
					{onTest && (
						<Button size="sm" variant="outline" onClick={onTest}>
							<Search className="size-3.5" />
							{t('knowledge.test.button')}
						</Button>
					)}
				</div>
			</div>

			{/* ── Sections ─────────────────────────────────────────── */}
			<div className="min-h-0 w-full flex-1 overflow-y-auto px-6 py-6">
				<section className="flex flex-col gap-y-3.5">
					<KnowledgeDocumentsPanel
						knowledgeBaseId={knowledgeBase.id}
						type={knowledgeBase.type}
					/>
				</section>
				<Separator className="my-7" />
				<section className="flex flex-col gap-y-3.5">
					<KnowledgeGrantsPanel
						knowledgeBaseId={knowledgeBase.id}
						canManage={canManage}
					/>
				</section>
			</div>
		</div>
	);
}

/* ------------------------------------------------------------------ */
/* List page                                                           */
/* ------------------------------------------------------------------ */

type TypeFilter = 'all' | KnowledgeBaseType;

interface KnowledgePageProps {
	/** 归属范围过滤：PLATFORM=平台库（管理端入口）/ PERSONAL=个人库（工作台入口）。缺省 = 全部可见。 */
	scope?: KnowledgeBaseScope;
	/** 页内跳转基路径（列表 ⇄ 详情抽屉），须与路由表一致。 */
	basePath?: string;
}

export const KnowledgePage = ({ scope, basePath = '/admin/knowledge' }: KnowledgePageProps) => {
	const navigate = useNavigate();
	const { kbId: urlKbId } = useParams<{ kbId?: string }>();
	const { t } = useTranslation();

	const { knowledgeBases, remove, refetch, loading } = useKnowledgeBases(scope);
	const [search, setSearch] = useState('');
	const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
	// 标签筛选（2026-09-20）：纯前端过滤（列表已全量拉取），chips 数据源 = 公开标签池
	const [tags, setTags] = useState<PlatformTagLite[]>([]);
	const [activeTagId, setActiveTagId] = useState<string | null>(null);
	const [createDialogOpen, setCreateDialogOpen] = useState(false);
	const [editTarget, setEditTarget] = useState<KnowledgeBaseView | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<KnowledgeBaseView | null>(null);
	const [testOpen, setTestOpen] = useState(false);
	const [detailOpen, setDetailOpen] = useState(Boolean(urlKbId));

	useEffect(() => {
		setDetailOpen(Boolean(urlKbId));
	}, [urlKbId]);

	const selectedKb = useMemo(
		() => knowledgeBases.find((kb) => kb.id === urlKbId),
		[knowledgeBases, urlKbId],
	);

	const filtered = useMemo(() => {
		const q = search.trim().toLowerCase();
		return knowledgeBases.filter((kb) => {
			if (typeFilter !== 'all' && kb.type !== typeFilter) return false;
			if (activeTagId && !(kb.tags ?? []).some((tg) => tg.id === activeTagId)) return false;
			if (!q) return true;
			return (
				kb.name.toLowerCase().includes(q) ||
				(kb.description ?? '').toLowerCase().includes(q)
			);
		});
	}, [knowledgeBases, search, typeFilter, activeTagId]);

	useEffect(() => {
		platformApi
			.listTags()
			.then(setTags)
			.catch(() => setTags([]));
	}, []);

	const handleCreated = async (knowledgeBaseId: string) => {
		await refetch();
		navigate(`${basePath}/${knowledgeBaseId}`);
	};

	const handleConfirmDelete = async () => {
		if (!deleteTarget) return;
		const id = deleteTarget.id;
		await remove(id);
		await refetch();
		if (selectedKb?.id === id) {
			navigate(basePath);
		}
	};

	const FILTERS: { value: TypeFilter; label: string }[] = [
		{ value: 'all', label: t('knowledge.list.filterAll') },
		{ value: 'rag', label: t('knowledge.type.rag') },
		{ value: 'external', label: t('knowledge.type.external') },
		{ value: 'text', label: t('knowledge.type.text') },
	];

	// 工作台「知识库」（/space/knowledge）与其他工作台页一致，自带 h-14 页头导航条；
	// 管理端「平台知识库」由 AppLayout 提供面包屑顶栏，直接复用不再叠加。
	const page = (
		<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
			{/* ── Toolbar: search + type filter + tag chips ───────── */}
			<div className="flex flex-wrap items-center gap-2">
				<div className="relative w-full max-w-xs">
					<Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
					<Input
						placeholder={t('knowledge.list.searchPlaceholder')}
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						className="pl-8"
					/>
				</div>
				<div className="flex items-center gap-1 rounded-lg bg-surface-muted p-0.5">
					{FILTERS.map((f) => (
						<button
							key={f.value}
							type="button"
							onClick={() => setTypeFilter(f.value)}
							className={cn(
								'rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-colors',
								typeFilter === f.value
									? 'bg-card text-foreground shadow-1'
									: 'text-muted-foreground hover:text-foreground',
							)}
						>
							{f.label}
						</button>
					))}
				</div>
				{tags.length > 0 && (
					<div className="flex flex-wrap items-center gap-1.5">
						<button
							type="button"
							onClick={() => setActiveTagId(null)}
							className={cn(
								'inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] transition-colors',
								activeTagId === null
									? 'border-ink-800 bg-ink-800 text-white'
									: 'border-border bg-card text-muted-foreground hover:text-foreground',
							)}
						>
							{t('knowledge.list.filterAll')}
						</button>
						{tags.map((tg) => (
							<button
								key={tg.id}
								type="button"
								onClick={() => setActiveTagId((prev) => (prev === tg.id ? null : tg.id))}
								className={cn(
									'inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] transition-colors',
									activeTagId === tg.id
										? 'border-ink-800 bg-ink-800 text-white'
										: 'border-border bg-card text-muted-foreground hover:text-foreground',
								)}
								style={
									activeTagId === tg.id && tg.color
										? { backgroundColor: tg.color, borderColor: tg.color, color: '#fff' }
										: undefined
								}
							>
								{tg.name}
							</button>
						))}
					</div>
				)}
				{!loading && (
					<span className="ml-auto font-mono text-[11px] text-text-data">
						{t('knowledge.list.count', { count: filtered.length })}
					</span>
				)}
			</div>

			{/* ── Resource table（与其他资源页一致） ────────────────── */}
			<Card>
				<CardContent className="p-0">
					<Table>
						<TableHeader>
							<TableRow>
								<TableHead>名称</TableHead>
								<TableHead>类型</TableHead>
								<TableHead>所有者</TableHead>
								<TableHead>权限</TableHead>
								<TableHead className="text-right">操作</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{filtered.length === 0 && (
								<TableRow>
									<TableCell colSpan={5} className="py-8 text-center text-muted-fg">
										{loading ? (
											<span className="inline-flex items-center justify-center">
												<Spinner className="size-4" />
											</span>
										) : knowledgeBases.length === 0 ? (
											t('knowledge.list.emptyTitle')
										) : (
											t('knowledge.list.noMatch')
										)}
									</TableCell>
								</TableRow>
							)}
							{filtered.map((kb) => (
								<TableRow
									key={kb.id}
									className="cursor-pointer"
									onClick={() => navigate(`${basePath}/${kb.id}`)}
								>
									<TableCell>
										<div className="flex items-center gap-2.5">
											<TypeTile type={kb.type} />
											<div className="min-w-0">
												<div className="font-medium">{kb.name}</div>
												<div className="max-w-[300px] truncate text-xs text-muted-fg">
													{kb.description || t('knowledge.list.noDescription')}
												</div>
											</div>
										</div>
									</TableCell>
									<TableCell>
										<Badge variant="outline">{t(`knowledge.type.${kb.type}`)}</Badge>
									</TableCell>
									<TableCell className="text-sm">{kb.owner.name}</TableCell>
									<TableCell>
										<Badge
											variant={kb.permission === 'WRITE' || kb.editable ? 'outline' : 'secondary'}
										>
											{t(`knowledge.permission.${kb.permission.toLowerCase()}`)}
										</Badge>
										{!kb.editable && (
											<Badge
												variant="secondary"
												className="ml-1"
												title={t('common.readOnlyTooltip')}
											>
												{t('common.readOnly')}
											</Badge>
										)}
									</TableCell>
									<TableCell className="text-right">
										<div className="flex items-center justify-end gap-0.5">
											<Button
												variant="ghost"
												size="icon-sm"
												title={t('common.edit')}
												aria-label={t('common.edit')}
												onClick={(e) => {
													e.stopPropagation();
													setEditTarget(kb);
												}}
											>
												<Pencil className="size-3.5" />
											</Button>
											<Button
												variant="ghost"
												size="icon-sm"
												title={t('common.delete')}
												aria-label={t('common.delete')}
												onClick={(e) => {
													e.stopPropagation();
													setDeleteTarget(kb);
												}}
											>
												<Trash2 className="size-3.5" />
											</Button>
										</div>
									</TableCell>
								</TableRow>
							))}
						</TableBody>
					</Table>
				</CardContent>
			</Card>

			{/* ── Detail drawer ────────────────────────────────────── */}
			<Sheet
				open={detailOpen}
				onOpenChange={(open) => {
					if (!open) navigate(basePath);
				}}
			>
				<SheetContent className="w-full gap-0 p-0 sm:!max-w-[680px]">
					<DetailPanel
						knowledgeBase={selectedKb}
						onTest={() => setTestOpen(true)}
						onEdit={() => selectedKb && setEditTarget(selectedKb)}
					/>
				</SheetContent>
			</Sheet>

			<CreateKnowledgeBaseDialog
				open={createDialogOpen}
				onOpenChange={setCreateDialogOpen}
				onCreated={handleCreated}
			/>
			<EditKnowledgeBaseDialog
				open={editTarget !== null}
				onOpenChange={(open) => {
					if (!open) setEditTarget(null);
				}}
				knowledgeBase={editTarget}
				onUpdated={() => refetch()}
			/>
			<DeleteDialog
				open={deleteTarget !== null}
				onOpenChange={(open) => {
					if (!open) setDeleteTarget(null);
				}}
				title={t('dialog-knowledge-base-delete.title')}
				description={t('dialog-knowledge-base-delete.description', {
					name: deleteTarget?.name ?? '',
				})}
				onConfirm={handleConfirmDelete}
			/>
			{selectedKb && (
				<KnowledgeSearchDrawer
					open={testOpen}
					onOpenChange={setTestOpen}
					knowledgeBaseId={selectedKb.id}
					knowledgeBaseName={selectedKb.name}
				/>
			)}
		</div>
	);

	if (scope === 'PLATFORM') return page;
	return (
		<div className="flex h-full flex-col bg-canvas">
			<header className="flex h-14 shrink-0 items-center justify-between px-6 shadow-[inset_0_-1px_0_rgba(34,42,53,0.08)]">
				<h1 className="text-lg font-semibold">{t('spaceNav.knowledge')}</h1>
				<div className="flex items-center gap-3">
					<span className="text-sm text-muted-foreground">
						{t('knowledge.subtitle_personal')}
					</span>
					<Button onClick={() => setCreateDialogOpen(true)}>
						<Plus className="size-4" />
						{t('knowledge.list.createButton')}
					</Button>
				</div>
			</header>
			{page}
		</div>
	);
};
