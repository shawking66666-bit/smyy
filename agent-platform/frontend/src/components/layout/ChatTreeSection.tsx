import { MessageSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { platformApi } from '@/api/platform';
import type { PlatformSession } from '@/api/platform';
import { SessionTree } from '@/components/space/SessionTree';
import { Button } from '@/components/ui/button.tsx';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog.tsx';
import { useConversationTree, type TreeGroup } from '@/hooks/useConversationTree';
import { useTranslation } from '@/i18n/useI18n';
import { chatPath, newChatPath } from '@/lib/chat-nav';

/**
 * 从 /space/chat/:agentId/:sessionId? 解析当前打开的会话上下文。
 *
 * 两处坑（2026-09-06 修复「选中会话不高亮」）：
 * - pathname 是浏览器编码后的串（React Router 只解码 params，不解码 pathname），
 *   中文 agentId 会是 %E6%95%99…，必须 decode 才能和 agent.id / sessionId 比；
 *   畸形 % 序列解码会抛，回退原串。
 * - 不要过滤 `main-` 前缀：newChatPath 生成的 main-uuid 就是后端沿用的真实
 *   sessionId（usePlatformMessages 不做 URL 纠正），过滤掉的话新建会话发出
 *   首条消息后，树里已经有这条记录却永远匹配不上 → 不高亮。
 */
function matchChat(pathname: string): { agentId?: string; sessionId?: string } {
	const m = pathname.match(/^\/space\/chat\/([^/]+)(?:\/([^/]+))?$/);
	if (!m) return {};
	return { agentId: safeDecode(m[1]), sessionId: safeDecode(m[2]) };
}

function safeDecode(value?: string): string | undefined {
	if (!value) return undefined;
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

/**
 * 视口当前打开的会话（供删除路由联动判断）。与 matchChat 的差异：额外覆盖
 * `/space/task/:agentId/:sessionId?` —— 任务详情页同样内嵌会话视口，删掉的
 * 是它正在展示的会话时也要联动跳转。树高亮仍用 matchChat，行为不变。
 */
function matchViewportSession(pathname: string): { agentId?: string; sessionId?: string } {
	const m =
		pathname.match(/^\/space\/chat\/([^/]+)(?:\/([^/]+))?$/) ??
		pathname.match(/^\/space\/task\/([^/]+)(?:\/([^/]+))?$/);
	if (!m) return {};
	return { agentId: safeDecode(m[1]), sessionId: safeDecode(m[2]) };
}

/** 处于会话语境（chat 页 / 任务详情里的嵌入式会话），顶级「对话」据此高亮。 */
function isChatContext(pathname: string): boolean {
	return pathname.startsWith('/space/chat') || pathname.startsWith('/space/task/');
}

/**
 * 侧边栏「对话」分区：恒显示的会话树，按智能体分组展示可续接的
 * 会话（见 SessionTree）；chat / 任务详情等会话语境下高亮。
 *
 * 从原 SpaceLayout 整体迁移（逻辑不变）。抽成独立组件的原因：合并布局后
 * AppLayout 同时承载 /space 与 /admin 页面——条件渲染本组件即可让管理页
 * 不挂会话树的 hooks、不发会话列表 API。
 *
 * 2026-09-19：原「对话」可整体折叠（treeOpen 记忆在 localStorage，进会话
 * 语境才自动顶开），折叠后只剩标题、找不到会话入口；按需求改为恒显示，
 * 顶栏降级为纯分区标签（不可点），删掉 treeOpen 状态与自动展开 effect。
 */
export function ChatTreeSection() {
	const navigate = useNavigate();
	const { pathname } = useLocation();
	const { t } = useTranslation();
	const { groups, loading, reloadOne } = useConversationTree();
	const { agentId: activeAgentId, sessionId: activeSessionId } = matchChat(pathname);

	const chatActive = isChatContext(pathname);

	// 树行操作：归档/删除中的会话 id（防连点）
	const [busyId, setBusyId] = useState<string | null>(null);
	const [pendingDelete, setPendingDelete] = useState<{
		group: TreeGroup;
		session: PlatformSession;
	} | null>(null);
	const [deleting, setDeleting] = useState(false);

	/** 归档只打时间戳，产物与状态都保留；取消归档即恢复。 */
	const toggleArchive = async (group: TreeGroup, session: PlatformSession) => {
		setBusyId(session.sessionId);
		try {
			await platformApi.archiveSession(group.agent.id, session.sessionId, !session.archivedAt);
			await reloadOne(group.agent);
		} catch {
			toast.error(t('sessionTree.archive_failed'));
		} finally {
			setBusyId(null);
		}
	};

	/**
	 * 删除不可逆：后端连带清空状态行与产物目录。
	 *
	 * 删掉的若是视口正打开的会话，立即跳到同智能体的全新会话：会话是懒创建
	 * （URL 先落 `main-{uuid}`，首条消息才在后端落库），已删会话的 URL 必须
	 * 马上作废——否则视口继续渲染死会话，刷新 / 分享该 URL 并发消息还会以
	 * 同一 threadId「复活」会话。replace 避免后退回到死链；删除失败不动路由。
	 * 删其他会话（含归档区）不联动；归档同理不联动（会话仍存在，可恢复）。
	 */
	const confirmDelete = async () => {
		if (!pendingDelete) return;
		const { group, session } = pendingDelete;
		setDeleting(true);
		try {
			await platformApi.clearSession(group.agent.id, session.sessionId);
			setPendingDelete(null);
			if (session.sessionId === matchViewportSession(pathname).sessionId) {
				navigate(newChatPath(group.agent.id), { replace: true });
			}
			await reloadOne(group.agent);
		} catch {
			toast.error(t('sessionTree.delete_failed'));
		} finally {
			setDeleting(false);
		}
	};

	const openSession = (agentId: string, sessionId: string) => navigate(chatPath(agentId, sessionId));
	const openNewSession = (agentId: string) => navigate(newChatPath(agentId));

	// 离开会话语境时清掉 pending，避免删除确认悬在别的页面
	useEffect(() => {
		if (!chatActive) setPendingDelete(null);
	}, [chatActive]);

	return (
		<>
			<div className="flex min-h-0 flex-1 flex-col border-t border-ink-200/70">
				{/* 恒显示：分区标签不可点（原为可折叠 button，折叠后找不到会话入口） */}
				<div className="flex shrink-0 items-center gap-1.5 px-3 pb-1.5 pt-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-400">
					<MessageSquare className="size-3 shrink-0" />
					<span className="flex-1 text-left">{t('spaceNav.chat')}</span>
				</div>

				<div className="mt-1 flex min-h-0 flex-1 flex-col">
					<SessionTree
						groups={groups}
						loading={loading}
						activeAgentId={activeAgentId}
						activeSessionId={activeSessionId}
						busyId={busyId}
						onOpenSession={openSession}
						onNewSession={openNewSession}
						onToggleArchive={(g, s) => void toggleArchive(g, s)}
						onRequestDelete={(g, s) => setPendingDelete({ group: g, session: s })}
					/>
				</div>
			</div>

			<Dialog
				open={pendingDelete !== null}
				onOpenChange={(open) => {
					if (!open && !deleting) setPendingDelete(null);
				}}
			>
				<DialogContent className="!w-[420px] !max-w-[420px]">
					<DialogHeader>
						<DialogTitle>{t('sessionTree.delete_title')}</DialogTitle>
						<DialogDescription>{t('sessionTree.delete_desc')}</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button variant="outline" disabled={deleting} onClick={() => setPendingDelete(null)}>
							{t('common.cancel')}
						</Button>
						<Button variant="destructive" disabled={deleting} onClick={() => void confirmDelete()}>
							{deleting ? t('sessionTree.deleting') : t('common.delete')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}
