import { createSessionId } from '@/lib/session-id';

/**
 * 聊天导航工具：市场 / 任务记录 / 会话树共用一套「进入会话」规则。
 *
 * 之前各页面各自拼 `/space/launchpad/...` 路径，launchpad 移除后统一收敛：
 * - 新会话：URL 直接带 `main-${uuid}`（可刷新、可分享，避免无 session 刷新即丢）
 * - 会话树事件：聊天内消息落库后广播，树据此增量刷新（同一 agent 新增会话时
 *   树不用整页重拉）
 */

/** 开一条全新会话的路径。 */
export function newChatPath(agentId: string): string {
	return `/space/chat/${agentId}/${createSessionId()}`;
}

/** 进入已有会话的路径。 */
export function chatPath(agentId: string, sessionId: string): string {
	return `/space/chat/${agentId}/${encodeURIComponent(sessionId)}`;
}

/** 会话树刷新信号：usePlatformMessages 在会话列表落库后 dispatch。 */
export const SESSIONS_CHANGED_EVENT = 'wb:space-sessions-changed';
/** 当前会话运行状态变化信号：供 SpaceLayout 会话树显示进行中的 spinner。 */
export const SESSION_RUN_STATE_EVENT = 'wb:space-session-run-state';

/** 广播某个智能体的会话有变化（新增 / 归档 / 删除 / 摘要更新）。 */
export function notifySessionsChanged(agentId: string): void {
	if (typeof window === 'undefined') return;
	window.dispatchEvent(new CustomEvent(SESSIONS_CHANGED_EVENT, { detail: { agentId } }));
}

export function notifySessionRunState(sessionId: string, running: boolean): void {
	if (typeof window === 'undefined') return;
	window.dispatchEvent(
		new CustomEvent(SESSION_RUN_STATE_EVENT, { detail: { sessionId, running } }),
	);
}
