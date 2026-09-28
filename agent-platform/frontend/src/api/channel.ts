import { client } from './client';
import type {
	ChannelChatIdsResponse,
	ChannelRecord,
	ChannelSessionsResponse,
	ChannelStatus,
	ChannelTypeSchema,
	CreateChannelRequest,
	UpdateChannelRequest,
} from './types';

export const channelApi = {
	// ⚠️ 一律带 /api 前缀：Vite 只代理 /api → Spring Boot :8080，
	// 旧 A 路时代的无前缀路径会打到 dev server 自己（404），页面表现为「暂无渠道」。
	listTypes: () => client.get<ChannelTypeSchema[]>('/api/channels/types'),

	list: () => client.get<ChannelRecord[]>('/api/channels'),

	get: (channelId: string) => client.get<ChannelRecord>(`/api/channels/${channelId}`),

	create: (body: CreateChannelRequest) => client.post<ChannelRecord>('/api/channels', body),

	update: (channelId: string, body: UpdateChannelRequest) =>
		client.patch<ChannelRecord>(`/api/channels/${channelId}`, body),

	delete: (channelId: string) => client.delete(`/api/channels/${channelId}`),

	enable: (channelId: string) =>
		client.post<{ status: string }>(`/api/channels/${channelId}/enable`),

	disable: (channelId: string) =>
		client.post<{ status: string }>(`/api/channels/${channelId}/disable`),

	status: (channelId: string) => client.get<ChannelStatus>(`/api/channels/${channelId}/status`),

	/** 发送测试消息（同步返回 {ok, error?}，结果同时落渠道状态）。 */
	test: (channelId: string) =>
		client.post<{ ok: boolean; error?: string }>(`/api/channels/${channelId}/test`),

	/** 会话级告警推送订阅（对话页面板）：{enabled, explicit, channelIds}。 */
	getAlertPush: (sessionId: string) =>
		client.get<{ enabled: boolean; explicit: boolean; channelIds: string[] }>(
			`/api/sessions/${sessionId}/alert-push`,
		),

	/** enabled 总开关 + channelIds 勾选白名单；channelIds 传 null 保持原值。 */
	setAlertPush: (sessionId: string, enabled: boolean, channelIds?: string[] | null) =>
		client.put<{ enabled: boolean; explicit: boolean; channelIds: string[] }>(
			`/api/sessions/${sessionId}/alert-push`,
			{ enabled, channelIds: channelIds ?? null },
		),

	/** 入站能力预留（后端未实现，仅类型占位）。 */
	listSessions: (channelId: string) =>
		client.get<ChannelSessionsResponse>(`/api/channels/${channelId}/sessions`),

	/** 入站能力预留（后端未实现，仅类型占位）。 */
	listChatIds: (channelId: string) =>
		client.get<ChannelChatIdsResponse>(`/api/channels/${channelId}/chat_ids`),
};
