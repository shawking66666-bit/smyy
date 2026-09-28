import { Download, RefreshCw, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { platformApi } from '@/api/platform';
import type { PlatformSkillRepoCard, PlatformSkillRepoInfo } from '@/api/platform';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';

interface SkillRepoImportDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** 已存在于技能库的技能名集合，用于标记「已导入」。 */
	installedNames: Set<string>;
	/** 导入成功后回调（外层刷新技能列表）。 */
	onImported: () => void;
}

/**
 * 从外部技能仓库导入技能（数据源由后端 agent-platform.skill-repository 配置，
 * 支持 git 与 http 两种类型）。只读浏览 + 逐条导入，不做批量。
 */
export function SkillRepoImportDialog({
	open,
	onOpenChange,
	installedNames,
	onImported,
}: SkillRepoImportDialogProps) {
	const [info, setInfo] = useState<PlatformSkillRepoInfo | null>(null);
	const [cards, setCards] = useState<PlatformSkillRepoCard[]>([]);
	const [loading, setLoading] = useState(false);
	const [syncing, setSyncing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [importingId, setImportingId] = useState<string | null>(null);
	const [query, setQuery] = useState('');

	const load = useCallback(async (forceSync: boolean) => {
		forceSync ? setSyncing(true) : setLoading(true);
		setError(null);
		try {
			const nextInfo = forceSync
				? await platformApi.syncSkillRepo()
				: await platformApi.getSkillRepoInfo();
			setInfo(nextInfo);
			setCards(await platformApi.listSkillRepoSkills());
		} catch (e) {
			setError((e as Error).message || '加载技能仓库失败');
		} finally {
			setLoading(false);
			setSyncing(false);
		}
	}, []);

	useEffect(() => {
		if (open) void load(false);
	}, [open, load]);

	const needle = query.trim().toLowerCase();
	const shown = useMemo(
		() =>
			needle
				? cards.filter((c) =>
						[c.name, c.description ?? '', ...c.tags].some((f) =>
							f.toLowerCase().includes(needle),
						),
					)
				: cards,
		[cards, needle],
	);

	const importSkill = async (card: PlatformSkillRepoCard) => {
		setImportingId(card.id);
		try {
			await platformApi.importSkillRepoSkill(card.id);
			onImported();
		} finally {
			setImportingId(null);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>从技能仓库导入</DialogTitle>
					<DialogDescription>
						{info && info.enabled ? (
							<span className="flex flex-wrap items-center gap-x-2">
								<Badge variant="secondary" className="font-mono text-[10px]">
									{info.type}
								</Badge>
								<span className="truncate">{info.url}</span>
								{info.lastSyncedAt && (
									<span className="shrink-0 text-xs">
										同步于 {new Date(info.lastSyncedAt).toLocaleString()}
									</span>
								)}
								{info.lastError && (
									<span className="shrink-0 text-xs text-red-600">
										上次同步失败：{info.lastError}
									</span>
								)}
							</span>
						) : (
							'外部技能仓库的技能列表'
						)}
					</DialogDescription>
				</DialogHeader>

				{loading ? (
					<div className="flex justify-center py-10">
						<Spinner />
					</div>
				) : error ? (
					<EmptyState
						icon={<TriangleAlert />}
						title="技能仓库加载失败"
						description={error}
						action={
							<Button variant="outline" size="sm" onClick={() => void load(false)}>
								重试
							</Button>
						}
					/>
				) : info && !info.enabled ? (
					<EmptyState
						icon={<TriangleAlert />}
						title="技能仓库未启用"
						description='请在后端配置 agent-platform.skill-repository（enabled、type、url）后重启服务。'
					/>
				) : (
					<>
						<div className="flex items-center gap-2">
							<Input
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								placeholder="搜索技能名称、描述或标签"
							/>
							<Button
								variant="outline"
								size="icon"
								onClick={() => void load(true)}
								disabled={syncing}
								title="重新同步仓库"
							>
								<RefreshCw className={`size-4 ${syncing ? 'animate-spin' : ''}`} />
							</Button>
						</div>

						<div className="max-h-[50vh] overflow-y-auto rounded-md border">
							{shown.length === 0 ? (
								<div className="py-10 text-center text-sm text-muted-fg">
									{cards.length === 0 ? '仓库中没有技能' : '没有匹配的技能'}
								</div>
							) : (
								shown.map((card) => {
									const installed = installedNames.has(card.name);
									return (
										<div
											key={card.id}
											className="flex items-start gap-3 border-b px-4 py-3 last:border-b-0"
										>
											<div className="min-w-0 flex-1">
												<div className="flex flex-wrap items-center gap-x-2">
													<span className="text-sm font-medium">{card.name}</span>
													{card.version && (
														<span className="font-mono text-[10px] text-muted-fg">
															v{card.version}
														</span>
													)}
													{card.author && (
														<span className="text-xs text-muted-fg">@{card.author}</span>
													)}
													{card.tags.slice(0, 4).map((tag) => (
														<Badge
															key={tag}
															variant="secondary"
															className="rounded-full px-1.75 py-0.5 font-mono text-[10px] font-normal text-text-tertiary"
														>
															{tag}
														</Badge>
													))}
												</div>
												{card.description && (
													<p className="mt-0.5 line-clamp-1 text-xs text-muted-fg">
														{card.description}
													</p>
												)}
											</div>
											{installed ? (
												<span className="flex h-7 shrink-0 items-center rounded-full bg-surface-muted px-3 text-[11.5px] text-muted-fg">
													已导入
												</span>
											) : (
												<Button
													className="h-7 shrink-0 rounded-full px-3.5 text-xs"
													disabled={importingId === card.id}
													onClick={() => void importSkill(card)}
												>
													{importingId === card.id && <Spinner />}
													<Download className="size-3.5" />
													导入
												</Button>
											)}
										</div>
									);
								})
							)}
						</div>
					</>
				)}

				<DialogFooter>
					<Button variant="outline" onClick={() => onOpenChange(false)}>
						关闭
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
