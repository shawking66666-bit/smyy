/**
 * 平台通知（主动告知闭环）。
 *
 * 后端告警会同时落库与推 SSE：SSE 负责在线即时感知，本模块的列表接口负责
 * 「进站时补齐离线期间错过的告警」。两者共用同一份数据，因此 SSE 收到新告警后
 * 只需重新拉一次列表，不需要把内容拼进事件里。
 */

import { client } from './client';

export type NotificationLevel = 'info' | 'warn' | 'error';

export interface PlatformNotificationItem {
	id: string;
	level: NotificationLevel;
	title: string;
	body?: string | null;
	sessionId?: string | null;
	agentId?: string | null;
	readAt?: string | null;
	createdAt?: string | null;
}

export interface NotificationListResponse {
	count: number;
	unreadCount: number;
	notifications: PlatformNotificationItem[];
}

export interface UnreadCountResponse {
	unreadCount: number;
}

export const notificationApi = {
	list: (limit = 20, unreadOnly = false) =>
		client.get<NotificationListResponse>(
			'/api/notifications',
			{ limit: String(limit), unreadOnly: String(unreadOnly) },
			{ silent: true },
		),
	unreadCount: () =>
		client.get<UnreadCountResponse>('/api/notifications/unread-count', undefined, {
			silent: true,
		}),
	markRead: (id: string) =>
		client.post<UnreadCountResponse>(`/api/notifications/${id}/read`, undefined, undefined, {
			silent: true,
		}),
	markAllRead: () =>
		client.post<UnreadCountResponse>('/api/notifications/read-all', undefined, undefined, {
			silent: true,
		}),
};
