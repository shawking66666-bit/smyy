import { Bot, MessageSquare, Plus, RefreshCw, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { platformApi } from '@/api/platform';
import type { PlatformAgent } from '@/api/platform';
import { AdminTableActions } from '@/components/admin/AdminTableActions';
import { PermissionGuard } from '@/components/auth/PermissionGuard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button.tsx';
import {
	Card,
	CardContent,
	CardFooter,
} from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { StatusDot } from '@/components/ui/status-dot';
import { newChatPath } from '@/lib/chat-nav';

/**
 * Agent 管理：卡片网格 / 搜索 / 启停 / 删除 / 创建与编辑入口。
 *
 * 布局改版（2026-09）：原 5 列表格信息密度低且大量列恒为「—」，改为响应式
 * 卡片网格，把数据模型里已有但未展示的维度（标签、子智能体数、技能/工具数、
 * 计划模式）收进卡片；操作区沿用 AdminTableActions，对话入口固定在卡底。
 */
export function AgentsPage() {
	const navigate = useNavigate();
	const [agents, setAgents] = useState<PlatformAgent[]>([]);
	const [loading, setLoading] = useState(true);
	const [search, setSearch] = useState('');

	const load = useCallback(() => {
		setLoading(true);
		platformApi
			.listAgents({ search: search || undefined, size: 100 })
			.then(setAgents)
			.catch(() => setAgents([]))
			.finally(() => setLoading(false));
	}, [search]);

	useEffect(() => {
		load();
	}, [load]);

	const toggleStatus = async (agent: PlatformAgent) => {
		await platformApi.updateAgentStatus(agent.id, agent.status === 'active' ? 'draft' : 'active');
		load();
	};

	const remove = async (agent: PlatformAgent) => {
		if (!window.confirm(`确认删除 Agent「${agent.name}」？`)) return;
		await platformApi.removeAgent(agent.id);
		load();
	};

	const stats = useMemo(() => {
		const active = agents.filter((a) => a.status === 'active').length;
		const fileBased = agents.filter((a) => a.fileBased).length;
		return { total: agents.length, active, fileBased };
	}, [agents]);

	return (
		<div className="p-6 space-y-4">
			<div className="flex items-center justify-between">
				<div>
					<h1 className="text-xl font-semibold">Agent 管理</h1>
					<p className="text-sm text-muted-fg">创建、配置、启停平台智能体</p>
				</div>
				<PermissionGuard permissions={['agent:create']}>
					<Button onClick={() => navigate('/admin/agents/new')}>
						<Plus className="size-4" />
						创建 Agent
					</Button>
				</PermissionGuard>
			</div>

			<div className="flex items-center justify-between gap-2">
				<div className="relative w-full max-w-xs">
					<Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-fg" />
					<Input
						placeholder="搜索名称 / 描述…"
						value={search}
						onChange={(e) => setSearch(e.target.value)}
						className="pl-8"
					/>
				</div>
				<div className="flex items-center gap-3">
					{!loading && stats.total > 0 && (
						<p className="text-xs text-muted-fg">
							共 {stats.total} 个 · 启用 {stats.active} 个
							{stats.fileBased > 0 && ` · 文件驱动 ${stats.fileBased} 个`}
						</p>
					)}
					<Button variant="outline" size="icon" onClick={load} disabled={loading} aria-label="刷新">
						<RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
					</Button>
				</div>
			</div>

			{agents.length === 0 && (
				<Card className="py-12">
					<CardContent className="flex flex-col items-center gap-2 text-center">
						<Bot className="size-8 text-ink-300" />
						<p className="text-sm text-muted-fg">{loading ? '加载中…' : '暂无 Agent'}</p>
						{!loading && (
							<p className="text-xs text-muted-fg">点击右上角「创建 Agent」开始配置</p>
						)}
					</CardContent>
				</Card>
			)}

			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
				{agents.map((agent) => (
					<AgentCard
						key={agent.id}
						agent={agent}
						onChat={() => navigate(newChatPath(agent.id))}
						onEdit={() => navigate(`/admin/agents/${agent.id}/edit`)}
						onToggle={() => void toggleStatus(agent)}
						onRemove={() => void remove(agent)}
					/>
				))}
			</div>
		</div>
	);
}

function AgentCard({
	agent,
	onChat,
	onEdit,
	onToggle,
	onRemove,
}: {
	agent: PlatformAgent;
	onChat: () => void;
	onEdit: () => void;
	onToggle: () => void;
	onRemove: () => void;
}) {
	const isActive = agent.status === 'active';
	return (
		<Card size="sm" className="gap-3">
			<CardContent className="flex flex-1 flex-col gap-3">
				{/* 头部：头像 + 名称/徽标 + 状态 */}
				<div className="flex items-start gap-2.5">
					<div
						aria-hidden
						className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ink-100 font-heading text-sm font-medium text-ink-700"
					>
						{agent.name.slice(0, 1)}
					</div>
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-1.5">
							<span className="truncate font-medium">{agent.name}</span>
							{agent.fileBased && (
								<Badge
									variant="outline"
									className="shrink-0 px-1 py-0 text-[10px] font-normal text-muted-fg"
									title="由工作区文件定义（AGENTS.md / skills / subagents），管理端只读"
								>
									文件驱动
								</Badge>
							)}
						</div>
						<div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-fg">
							<StatusDot state={isActive ? 'success' : 'idle'} />
							{isActive ? '启用' : '停用'}
						</div>
					</div>
				</div>

				{/* 描述：两行截断，空描述占位保持卡高对齐 */}
				<p className="min-h-8 text-xs leading-4 text-muted-fg line-clamp-2">
					{agent.description || '无描述'}
				</p>

				{/* 标签 */}
				{agent.tags && agent.tags.length > 0 && (
					<div className="flex flex-wrap gap-1">
						{agent.tags.map((tag) => (
							<span
								key={tag.id}
								className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-px text-[10px] text-muted-fg"
							>
								{tag.color && (
									<span
										aria-hidden
										className="inline-block size-1.5 rounded-full"
										style={{ backgroundColor: tag.color }}
									/>
								)}
								{tag.name}
							</span>
						))}
					</div>
				)}

				{/* 能力概览：子智能体 / 技能 / 工具 / 计划 */}
				<div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-fg">
					<span>子智能体 {agent.subagents?.length ?? 0}</span>
					<span>技能 {agent.skillIds.length}</span>
					<span>工具 {agent.toolIds.length}</span>
					{agent.planEnabled && <span>计划模式</span>}
				</div>
			</CardContent>

			<CardFooter className="justify-between gap-2 p-3">
				{agent.launchTemplates.length > 0 ? (
					<span className="truncate text-[11px] text-muted-fg" title={agent.launchTemplates.map((t) => t.title).join('、')}>
						启动任务 {agent.launchTemplates.length} 个
					</span>
				) : (
					<span />
				)}
				<div className="flex shrink-0 items-center gap-0.5">
					<PermissionGuard permissions={['agent:execute']}>
						<Button
							variant="ghost"
							size="icon-sm"
							title="使用"
							aria-label="使用"
							onClick={onChat}
						>
							<MessageSquare className="size-3.5" />
						</Button>
					</PermissionGuard>
					<AdminTableActions
						onEdit={onEdit}
						editPermissions={['agent:update']}
						isActive={isActive}
						onToggle={onToggle}
						togglePermissions={['agent:update']}
						onRemove={onRemove}
						removePermissions={['agent:delete']}
						readOnly={!!agent.fileBased}
					/>
				</div>
			</CardFooter>
		</Card>
	);
}
