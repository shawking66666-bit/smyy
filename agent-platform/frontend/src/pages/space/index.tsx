import { Bot, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { platformApi } from '@/api/platform';
import type { PlatformAgent, PlatformTag } from '@/api/platform';
import { AgentCard } from '@/components/hub/agent-card';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input.tsx';
import { Spinner } from '@/components/ui/spinner.tsx';
import { useTranslation } from '@/i18n/useI18n';
import { Stagger, StaggerItem } from '@/components/motion/Stagger';
import { toMark } from '@/lib/agent-mark';
import { newChatPath } from '@/lib/chat-nav';

/**
 * Space 首页 — 终端用户智能体广场（石墨 Hub 风格，对齐原型 II）。
 *
 * 数据来自 `GET /api/agents`（启用智能体）；卡片底部区域展示后端真实 tags
 *（无标签时该行不渲染），顶部标签 chips 走 `GET /api/tags`
 * 公开标签池，选中后按 tag 过滤。
 */
export function SpacePage() {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const [agents, setAgents] = useState<PlatformAgent[]>([]);
	const [tags, setTags] = useState<PlatformTag[]>([]);
	const [activeTag, setActiveTag] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);
	const [search, setSearch] = useState('');

	useEffect(() => {
		platformApi
			.listTags()
			.then(setTags)
			.catch(() => setTags([]));
	}, []);

	useEffect(() => {
		setLoading(true);
		platformApi
			.listAgents(activeTag ? { tag: activeTag } : {})
			.then(setAgents)
			.catch(() => setAgents([]))
			.finally(() => setLoading(false));
	}, [activeTag]);

	const filtered = agents.filter(
		(a) =>
			!search ||
			a.name.toLowerCase().includes(search.toLowerCase()) ||
			(a.description ?? '').toLowerCase().includes(search.toLowerCase()),
	);

	return (
		<div className="h-full flex flex-col bg-canvas">
			<header className="flex h-14 items-center px-6 shadow-[inset_0_-1px_0_rgba(34,42,53,0.08)]">
				<div className="flex items-center gap-2">
					<Bot className="size-5" />
					{/* 页头标题与侧边栏「智能体广场」导航一致；此页是广场而非聊天页，
					    不能再用 common.chat（已无其他调用方，该 key 保留给真正的聊天场景）。 */}
					<h1 className="text-lg font-semibold">{t('spaceNav.market')}</h1>
				</div>
			</header>

			<main className="flex-1 overflow-auto p-6">
				<div className="mx-auto mb-4 max-w-lg">
					<div className="relative">
						<Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
						<Input
							placeholder="搜索智能体..."
							value={search}
							onChange={(e) => setSearch(e.target.value)}
							className="pl-10"
						/>
					</div>
				</div>

				{/* 标签筛选 chips（无标签时整排隐藏） */}
				{tags.length > 0 && (
					<div className="mx-auto mb-6 flex max-w-3xl flex-wrap items-center justify-center gap-2">
						<button
							type="button"
							onClick={() => setActiveTag(null)}
							className={cnTagChip(activeTag === null)}
						>
							全部
						</button>
						{tags.map((tag) => (
							<button
								key={tag.id}
								type="button"
								onClick={() => setActiveTag((prev) => (prev === tag.id ? null : tag.id))}
								className={cnTagChip(activeTag === tag.id)}
								style={
									activeTag === tag.id && tag.color
										? { backgroundColor: tag.color, borderColor: tag.color, color: '#fff' }
										: undefined
								}
							>
								{tag.name}
							</button>
						))}
					</div>
				)}

					{loading ? (
						<div className="flex justify-center py-12">
							<Spinner />
						</div>
					) : filtered.length === 0 ? (
						<EmptyState
							icon={<Bot />}
							title={search ? '未找到匹配的智能体' : '暂无可用智能体'}
							description={
								search
									? '换个关键词试试，或清除搜索条件查看全部。'
									: '还未发布任何智能体，稍后再来看看。'
							}
						/>
					) : (
						<Stagger className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
						{filtered.map((agent) => {
							// 底部区域只展示后端真实 tags；无标签时整行不渲染（不再用「任务/对话」占位）
							const cardTags = agent.tags?.length
								? agent.tags.map((tag) => tag.name)
								: undefined;
							return (
								<StaggerItem key={agent.id}>
									<AgentCard
										mark={toMark(agent.name)}
										name={agent.name}
										version="v1.0 · 官方"
										description={agent.description || '暂无描述'}
										tags={cardTags}
										onClick={() => navigate(newChatPath(agent.id))}
									/>
								</StaggerItem>
							);
						})}
						</Stagger>
					)}
			</main>
		</div>
	);
}

/** 筛选 chip 样式：选中态高亮（有 color 的标签选中时由内联 style 覆盖为标签色）。 */
function cnTagChip(active: boolean): string {
	return [
		'inline-flex h-7 items-center rounded-full border px-3 text-xs transition-colors',
		active
			? 'border-ink-800 bg-ink-800 text-white'
			: 'border-border bg-card text-ink-600 hover:border-ink-400 hover:text-ink-900',
	].join(' ');
}
