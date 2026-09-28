/**
 * 会话 ID 前缀与构造工具（全前端唯一入口）。
 *
 * 会话 ID 形如 `main-{uuid}`，与子智能体会话 `sub-{uuid}` 的命名对应。
 * 此前缀由前端在生成 AG-UI threadId 时拼上，后端将 threadId 原样当作
 * sessionId 透传使用（不生成、不校验）。需要调整前缀命名时只改本文件的
 * {@link SESSION_ID_PREFIX}，勿在业务代码里内联字符串。
 */
export const SESSION_ID_PREFIX = 'main-';

/** 生成一条全新会话 ID（AG-UI threadId，URL 可直达、可刷新、可分享）。 */
export function createSessionId(): string {
	return `${SESSION_ID_PREFIX}${crypto.randomUUID()}`;
}