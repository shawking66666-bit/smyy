import { useCallback, useEffect, useRef, useState } from 'react';

import { platformApi } from '@/api/platform';
import type { PlatformAgent, PlatformSession } from '@/api/platform';
import { SESSIONS_CHANGED_EVENT } from '@/lib/chat-nav';

/** 一个智能体的分组：agent 元信息 + 未归档会话（按最近活跃降序）。 */
export interface TreeGroup {
	agent: PlatformAgent;
	active: PlatformSession[];
	archived: PlatformSession[];
}

/**
 * SpaceLayout「对话」区的数据源。
 *
 * 规则（2026-09-05 对齐需求）：
 * - 只列「有未归档会话」的启用智能体；从没用过的 agent 不出现在树里，
 *   由市场卡片承担入口。
 * - sessions 一次带 includeArchived=true，本地拆 active / archived：
 *   未归档进分组列表，「已归档 · n」折叠行复用同一份数据，避免重复请求。
 * - 监听 SESSIONS_CHANGED_EVENT：聊天内消息落库后只增量刷新对应 agent
 *   的一组；若该 agent 尚未入树（首次有会话）则整树重拉。
 */
export function useConversationTree() {
	const [groups, setGroups] = useState<TreeGroup[]>([]);
	const [loading, setLoading] = useState(true);
	/** agentId → 该组会话的最近一次拉取结果，用于「整树刷新时尽量复用」。 */
	const reloadTimer = useRef<number | null>(null);

	const loadAll = useCallback(async () => {
		try {
			const agents = await platformApi.listAgents();
			const rows = await Promise.all(
				agents.map(async (agent): Promise<TreeGroup | null> => {
					try {
						const sessions = (await platformApi.sessions(agent.id, true)) ?? [];
						const active = sessions
							.filter((s) => !s.archivedAt && !s.sessionId.startsWith('sub-'))
							.sort(byUpdatedAt);
						const archived = sessions
							.filter((s) => s.archivedAt)
							.sort(byUpdatedAt);
						if (active.length === 0) return null; // 无用过 → 不入树
						return { agent, active, archived };
					} catch {
						return null;
					}
				}),
			);
			setGroups(rows.filter((g): g is TreeGroup => g !== null));
		} catch {
			setGroups([]);
		} finally {
			setLoading(false);
		}
	}, []);

	const loadOne = useCallback(async (agent: PlatformAgent) => {
		try {
			const sessions = (await platformApi.sessions(agent.id, true)) ?? [];
			const active = sessions.filter((s) => !s.archivedAt && !s.sessionId.startsWith('sub-')).sort(byUpdatedAt);
			const archived = sessions.filter((s) => s.archivedAt).sort(byUpdatedAt);
			setGroups((prev) => {
				if (active.length === 0 && archived.length === 0) {
					// 全部清空（删除 / 归档到空）→ 该组离开树
					return prev.filter((g) => g.agent.id !== agent.id);
				}
				const rest = prev.filter((g) => g.agent.id !== agent.id);
				const next: TreeGroup = { agent, active, archived };
				return active.length > 0 ? [...rest, next].sort(byGroupName) : rest;
			});
		} catch {
			// 拉取失败保持现状，不因瞬时错误把整组从树上抹掉
		}
	}, []);

	// 挂载拉一次 + 监听聊天会话变化事件做增量刷新
	useEffect(() => {
		void loadAll();

		const onChanged = (e: Event) => {
			const { agentId } = (e as CustomEvent<{ agentId?: string }>).detail ?? {};
			if (!agentId) return;
			// 防抖：一场 run 会广播多次（send 一次 + 每块刷新一次）
			if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
			reloadTimer.current = window.setTimeout(() => {
				reloadTimer.current = null;
				setGroups((prev) => {
					const existing = prev.find((g) => g.agent.id === agentId);
					if (existing) {
						void loadOne(existing.agent);
						return prev; // loadOne 以函数式更新真正落盘
					}
					void loadAll(); // 新 agent 首次有会话 → 全量重拉
					return prev;
				});
			}, 400);
		};
		window.addEventListener(SESSIONS_CHANGED_EVENT, onChanged);
		return () => {
			window.removeEventListener(SESSIONS_CHANGED_EVENT, onChanged);
			if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
		};
	}, [loadAll, loadOne]);

	// smyy 等外部页面也会创建会话；当前窗口收不到它们的 SESSIONS_CHANGED_EVENT。
	// 可见时定时刷新，切回管理端时立即刷新，避免必须手动重载页面。
	useEffect(() => {
		const refreshIfVisible = () => {
			if (document.visibilityState === 'visible') void loadAll();
		};
		const timer = window.setInterval(refreshIfVisible, 30_000);
		window.addEventListener('focus', refreshIfVisible);
		document.addEventListener('visibilitychange', refreshIfVisible);
		return () => {
			window.clearInterval(timer);
			window.removeEventListener('focus', refreshIfVisible);
			document.removeEventListener('visibilitychange', refreshIfVisible);
		};
	}, [loadAll]);

	return { groups, loading, reloadOne: loadOne, reloadAll: loadAll };
}

function byUpdatedAt(a: PlatformSession, b: PlatformSession): number {
	return (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0);
}

function byGroupName(a: TreeGroup, b: TreeGroup): number {
	return a.agent.name.localeCompare(b.agent.name, 'zh-Hans-CN');
}
