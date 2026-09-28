import { useCallback, useEffect, useRef, useState } from 'react';

import { platformApi } from '@/api/platform';
import type { PlatformSkillRepoCard, PlatformSkillRepoInfo } from '@/api/platform';
import type { HubInfo, SkillCard } from '@/api';

/** 仓库条目 id 在前端寻址时使用的固定来源标识（与 URL 中的 hubId 一致）。 */
export const SKILL_REPO_HUB_ID = 'skill-repository';

/** 仓库类型的展示名：clawhub / skillhub 是品牌名，git / http 走 i18n。 */
export function repoDisplayName(type: string, t: (key: string) => string): string {
	switch (type) {
		case 'clawhub':
			return 'ClawHub';
		case 'skillhub':
			return 'SkillHub';
		case 'git':
			return t('skill.repoNameGit');
		default:
			return t('skill.repoNameHttp');
	}
}

/**
 * 技能仓库来源（Java 后端 `/api/skill-repositories`）。
 *
 * 后端配置里只有一个仓库，因此来源要么是一个（enabled=true），要么没有
 * （enabled=false —— 正常状态，不是错误）。HTTP 失败才置 error。
 */
export function useSkillRepoSource() {
	const [info, setInfo] = useState<PlatformSkillRepoInfo | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<Error | null>(null);

	const refetch = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			setInfo(await platformApi.getSkillRepoInfo());
		} catch (e) {
			setError(e as Error);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		refetch();
	}, [refetch]);

	return { info, loading, error, refetch };
}

/** 仓库条目 → 技能广场卡片（SkillCard 形状，复用既有列表 UI）。 */
function toCard(item: PlatformSkillRepoCard): SkillCard {
	return {
		hub_id: SKILL_REPO_HUB_ID,
		id: item.id,
		name: item.name,
		display_name: null,
		description: item.description ?? '',
		tags: item.tags,
		version: item.version ?? null,
		author: item.author ?? null,
		updated_at: item.updatedAt ? Math.floor(Date.parse(item.updatedAt) / 1000) : null,
		icon_url: null,
		installs: null,
		downloads: null,
		url: item.url ?? null,
		markdown: item.markdown ?? null,
		metadata: {},
	};
}

const PAGE_SIZE = 20;

/**
 * 浏览技能仓库目录（关键词搜索 + 页码翻页）。
 *
 * 与旧 hub 的 cursor 分页不同，这里是 page/total 语义：已取条数够到 total
 * 就没有下一页。页累积追加；响应按请求序号对账，慢的旧页不会覆盖新搜索。
 */
export function useSkillRepoCards(query: string) {
	const [cards, setCards] = useState<SkillCard[]>([]);
	const [total, setTotal] = useState(0);
	const [loading, setLoading] = useState(true);
	const [loadingMore, setLoadingMore] = useState(false);
	const [error, setError] = useState<Error | null>(null);

	const requestId = useRef(0);
	const pageRef = useRef(0);

	const load = useCallback(async (append: boolean, page: number) => {
		const id = append ? requestId.current : ++requestId.current;
		pageRef.current = page;
		if (append) setLoadingMore(true);
		else setLoading(true);
		setError(null);
		try {
			const result = await platformApi.pageSkillRepoSkills({
				search: query || undefined,
				page,
				size: PAGE_SIZE,
			});
			if (id !== requestId.current) return;
			setTotal(result.totalElements ?? 0);
			const mapped = result.content.map(toCard);
			setCards((prev) => (append ? [...prev, ...mapped] : mapped));
		} catch (e) {
			if (id !== requestId.current) return;
			setError(e as Error);
		} finally {
			if (id === requestId.current) {
				if (append) setLoadingMore(false);
				else setLoading(false);
			}
		}
	}, [query]);

	useEffect(() => {
		load(false, 0);
	}, [load]);

	const loadMore = useCallback(() => {
		if (loading || loadingMore) return;
		load(true, pageRef.current + 1);
	}, [loading, loadingMore, load]);

	return {
		cards,
		loading,
		loadingMore,
		error,
		hasMore: cards.length < total,
		loadMore,
		refetch: () => load(false, 0),
	};
}

/** 已同步的仓库来源映射成侧边栏的 HubInfo；未启用时为 null。 */
export function repoHubInfo(
	info: PlatformSkillRepoInfo | null,
	t: (key: string) => string,
): HubInfo | null {
	if (!info?.enabled) return null;
	return {
		hub_id: SKILL_REPO_HUB_ID,
		display_name: repoDisplayName(info.type, t),
		description: info.url ?? info.type,
		icon_url: null,
	};
}
