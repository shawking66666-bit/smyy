/**
 * 平台适配层：对接 agent-platform-java（Spring Boot :8080）。
 *
 * 认证：只用 JWT（Bearer token，登录接口 /api/auth/login 签发），不发送任何身份头兜底。
 * access token 过期
 * 返回 401 时自动尝试 refresh 换新后重试一次。
 */

import { toast } from 'sonner';

import { ensureFreshToken } from './client';
import type { FormTrigger } from './types';

/**
 * 进行中的会话列表请求（key = includeArchived:agentId）。
 *
 * 挂载期「侧栏树 loadAll」与「聊天列 refreshSessions」、以及 run 事件触发的
 * 多处刷新可能同参并发；同参请求合并为一次（后到者共享同一个 Promise），
 * 请求结束即移除——不做 TTL 缓存，避免吞掉刚创建/归档会话的新鲜数据。
 */
const sessionsInFlight = new Map<string, Promise<PlatformSession[]>>();

export interface PlatformLaunchTemplate {
	title: string;
	instruction: string;
	params?: Record<string, unknown>;
}

/** 子 Agent 现配项：保存时落盘为 workspace/agents/{agentId}/subagents/{name}.md（文件驱动）。 */
export interface PlatformSubagentInline {
	name: string;
	description?: string | null;
	/** 子 Agent 的 system prompt（即定义文件正文）。 */
	prompt?: string | null;
	/** 模型（frontmatter model）；空 = 跟随主 Agent。 */
	model?: string | null;
	/** 工具白名单（frontmatter tools）；空 = 平台默认基线。 */
	tools?: string[] | null;
	/** 迭代步数上限（frontmatter steps）；空 = 平台默认。 */
	steps?: number | null;
}

/**
 * 文件驱动智能体的定义区快照（只读）。
 * 真相源是 workspace/agents/{目录名}/ 下的 AGENTS.md + skills/ + subagents/，
 * 数据库里没有它的配置行，管理端禁止编辑。
 */
export interface PlatformFileDefinition {
	/** 定义区相对 workspace-root 的路径，如 agents/教材开发小助手。 */
	path: string;
	/** AGENTS.md 字节数（定义区主文件，编排契约与系统提示词）。 */
	agentsMdBytes: number;
	/** AGENTS.md 最后修改时间（ISO）；文件不存在时为 null。 */
	agentsMdUpdatedAt?: string | null;
	/** skills/ 下的技能目录数。 */
	skillsCount: number;
	/** subagents/ 下的子智能体文件数。 */
	subagentsCount: number;
}

/** 标签（2026-09-20 标签系统）：管理员统一定义的封闭集合，智能体/知识库消费。 */
export interface PlatformTag {
	id: string;
	name: string;
	/** #RRGGBB；空则前端用默认样式。 */
	color?: string | null;
	/** 管理端返回；消费端为 null。 */
	sort?: number | null;
	enabled?: boolean | null;
	/** 管理端返回的使用计数。 */
	agentCount?: number | null;
	kbCount?: number | null;
}

export interface PlatformAgent {
	id: string;
	name: string;
	/** 文件形式智能体（workspace/agents/<name>/AGENTS.md）不含模型配置，后端返回 null。 */
	description?: string | null;
	systemPrompt?: string | null;
	model: string | null;
	status: 'draft' | 'active';
	skillIds: string[];
	toolIds: string[];
	/** 标签（精简视图 id/name/color）。 */
	tags?: PlatformTag[];
	/** 子 Agent 现配列表（数据库存储于 agent_configs.inline_subagents，详情接口回显）。 */
	subagents?: PlatformSubagentInline[];
	launchTemplates: PlatformLaunchTemplate[];
	planEnabled: boolean;
	skillSedimentation: boolean;
	workspacePath?: string;
	fileBased?: boolean;
	/** 仅文件驱动 Agent 返回（fileBased=true 时），详情接口回显定义区快照。 */
	definition?: PlatformFileDefinition | null;
	/** 欢迎表单：进入空会话即渲染的预设表单；缺省则不使用欢迎表单。 */
	welcomeForm?: PlatformFormBlock;
	/** 配置驱动的偏好表单（由 formTrigger 决定注入时机）。 */
	form?: PlatformFormBlock;
	/** 偏好表单触发时机；缺省视为 'disabled'。 */
	formTrigger?: FormTrigger;
}

export interface PlatformPage<T> {
	content: T[];
	page: number;
	size: number;
	totalElements: number;
	totalPages: number;
}

export interface PlatformPendingToolCall {
	toolCallId: string;
	name: string;
	input?: Record<string, unknown>;
	inputSchema?: Record<string, unknown>;
}

/**
 * 一道独立题目（chat 流内嵌表单）。前端根据 `kind` 决定控件：
 * - `checkbox-group` 多选 + 计数（options 中可由后端控制 min/max）
 * - `radio-group`    单选
 * - `select`         下拉
 * - `text`           单行输入（可附 minLength/maxLength/pattern 校验）
 * - `textarea`       多行输入
 * - `number`         数字
 * - `other-text`     选项末尾始终打开「其他…」输入（用户可填自由文本）
 *
 * 字段命名沿用项目 JSONSchema 子集的轻量子集：每个 item 用 `key` 作为 values 字典的键。
 */
export type PlatformFormItem =
	| {
			kind: 'checkbox-group';
			key: string;
			label: string;
			options: string[];
			min?: number;
			max?: number;
			required?: boolean;
	  }
	| {
			kind: 'radio-group';
			key: string;
			label: string;
			options: string[];
			required?: boolean;
	  }
	| {
			kind: 'select';
			key: string;
			label: string;
			options: string[];
			placeholder?: string;
			required?: boolean;
	  }
	| {
			kind: 'text';
			key: string;
			label: string;
			placeholder?: string;
			minLength?: number;
			maxLength?: number;
			pattern?: string;
			required?: boolean;
	  }
	| {
			kind: 'textarea';
			key: string;
			label: string;
			placeholder?: string;
			maxLength?: number;
			required?: boolean;
	  }
	| {
			kind: 'number';
			key: string;
			label: string;
			min?: number;
			max?: number;
			step?: number;
			required?: boolean;
	  }
	| {
			kind: 'other-text';
			key: string;
			label: string;
			options: string[];
			required?: boolean;
	  };

export interface PlatformFormPage {
	key: string;
	title?: string;
	items: PlatformFormItem[];
}

/**
 * 一份完整表单：聊天流里的「产品级」交互（区别于 `ui_form` 的参数回填）。
 *
 * 提交时前端通过 `/agents/{agentId}/hitl/form/answer` 回传：
 *   { formId, replyId, values: Record<string, unknown> }
 * values 的形状为每个 item 的 `key` → 答案。
 *   - checkbox-group  → string[]（'__other__' 表示其他输入）
 *   - radio-group     → string | undefined
 *   - select          → string | undefined
 *   - text/textarea   → string
 *   - number          → number | undefined
 *   - other-text      → string（用户填写/未填为空字符串）
 */
export interface PlatformFormBlock {
	id: string;
	replyId?: string;
	title: string;
	description?: string;
	closeable?: boolean;
	pages: PlatformFormPage[];
	initialValues?: Record<string, unknown>;
	submitLabel?: string;
	cancelLabel?: string;
}

/**
 * 平台运行时事件（agent-platform-java Spring Boot 流式响应）。
 * `type` 是字符串联合：前端 switch 分派；后端扩展新事件时只需追加字面量。
 */
export type PlatformRuntimeEventType =
	| 'MODEL_CALL_START'
	| 'TEXT_BLOCK_START'
	| 'TEXT_BLOCK_DELTA'
	| 'THINKING_BLOCK_DELTA'
	| 'TOOL_CALL_START'
	| 'TOOL_CALL_DELTA'
	| 'TOOL_CALL_END'
	| 'TOOL_RESULT_START'
	| 'TOOL_RESULT_TEXT_DELTA'
	| 'TOOL_RESULT_END'
	| 'REQUIRE_USER_CONFIRM'
	| 'AGENT_RESULT'
	| 'DONE'
	| 'ERROR'
	/** Agent 主动向用户发起表单（产品级交互）：payload 在 `form`。 */
	| 'FORM_REQUEST'
	/** 之前发出的表单被服务端取消（如超时 / agent 强制结束）。 */
	| 'FORM_CANCELLED';

export interface PlatformRuntimeEvent {
	type: PlatformRuntimeEventType | string;
	id?: string;
	createdAt?: string;
	metadata?: Record<string, unknown>;
	replyId?: string;
	blockId?: string;
	delta?: string;
	toolCallId?: string;
	toolCallName?: string;
	state?: string;
	usage?: unknown;
	sessionId?: string;
	name?: string;
	role?: string;
	result?: string;
	toolCalls?: PlatformPendingToolCall[];
	inputSchema?: Record<string, unknown>;
	subagentId?: string;
	agentId?: string;
	label?: string;
	reason?: string;
	message?: string;
	planPending?: boolean;
	/**
	 * 当 `type === 'FORM_REQUEST'` 时携带的表单内容。`type === 'FORM_CANCELLED'`
	 * 时为空，事件本身已足够让前端收起当前表单。
	 */
	form?: PlatformFormBlock;
	/** 取消事件携带被取消表单的 id，让前端从 store 中清理值缓存。 */
	formId?: string;
}

export interface PlatformSession {
	sessionId: string;
	summary?: string;
	title?: string;
	updatedAt?: string;
	/** 归档时间；非 null 表示已归档（状态与产物目录均保留，可恢复）。 */
	archivedAt?: string | null;
}

/**
 * 会话转录中的单个内容块（与 AG-UI Msg 的 ContentBlock 形状对齐）。
 *
 * text：{type, id, text, createdAt}
 * thinking：{type, id, thinking, createdAt}
 * tool_call：{type, id, name, input(JSON 字符串), state, createdAt}
 * tool_result：{type, id, name, output(文本), state, createdAt}
 */
export interface PlatformTranscriptBlock {
	type: 'text' | 'thinking' | 'tool_call' | 'tool_result' | string;
	id?: string;
	name?: string;
	text?: string;
	thinking?: string;
	input?: string;
	state?: string;
	output?: string;
	createdAt?: string;
	/** thinking 块的思考耗时（秒），后端 transcript 计算后透传；缺省则不显示。 */
	durationSeconds?: number;
}

/** 会话转录中的一条消息（后端持久化上下文中的 AgentScope Msg）。 */
export interface PlatformTranscriptMessage {
	id: string;
	role: 'user' | 'assistant' | 'tool' | 'system' | string;
	name?: string;
	createdAt?: string;
	content: PlatformTranscriptBlock[];
	/** 后端透传的消息元数据（目前仅 synthetic 标记，用于静默渲染系统注入消息）。 */
	metadata?: { synthetic?: boolean };
}

/**
 * 一条待续填表单的 AG-UI pending interrupt 快照（M11）。
 * 字段名与后端 PendingFormInterruptStore.PendingFormInterrupt 对齐。
 */
export interface PlatformFormInterrupt {
	/** AG-UI interrupt 完整 id：`{replyId}:{toolCallId}`。 */
	interruptId: string;
	/** replyId（interruptId 前缀；常规 resume 需要，前端刷新后丢失）。 */
	replyId?: string;
	/** 关联的工具调用 id（= form.id）。 */
	toolCallId: string;
	toolName?: string;
	/** 工具入参 JSON 字符串（含表单 pages/title/description）。 */
	toolInput?: string;
	createdAt?: string;
}

/** 会话转录响应。 */
export interface PlatformSessionTranscript {
	sessionId: string;
	messages: PlatformTranscriptMessage[];
}

export interface PlatformSkill {
	id: string;
	name: string;
	description?: string;
	implementationType?: string;
	status: 'active' | 'inactive';
	createdBy?: string;
	createdAt?: string;
	updatedAt?: string;
	/** 技能正文（markdown，SKILL.md 去 frontmatter 后的 body）。 */
	content?: string;
	/** 文本资源（相对路径 → 文本内容，如 scripts/foo.py）。 */
	resources?: Record<string, string>;
	/** 磁盘源目录（绝对路径，git 型导入快照）；模型可 shell 直执行目录内脚本。 */
	originDir?: string;
}

/** 外部技能仓库状态概览（GET /api/skill-repositories）。 */
export interface PlatformSkillRepoInfo {
	enabled: boolean;
	type: 'git' | 'http' | string;
	url?: string | null;
	branch?: string | null;
	/** ISO 时间；尚未同步成功过时为 null。 */
	lastSyncedAt?: string | null;
	lastError?: string | null;
	skillCount: number;
}

/** 仓库内一个技能条目。id 不透明（无斜杠），导入时原样回传即可。 */
export interface PlatformSkillRepoCard {
	id: string;
	name: string;
	description?: string | null;
	version?: string | null;
	author?: string | null;
	tags: string[];
	updatedAt?: string | null;
	url?: string | null;
	/** 仅详情端点返回；列表端点省略（懒加载）。 */
	markdown?: string | null;
}

export interface PlatformTool {
	id: string;
	name: string;
	description?: string;
	toolType?: string;
	executionMode: 'internal' | 'external';
	askConfirmation: boolean;
	inputSchema?: Record<string, unknown> | null;
	mcpEndpoint?: string;
	status: 'active' | 'inactive';
	createdAt?: string;
	updatedAt?: string;
}

const BASE = '/api';

function accessToken(): string {
	return localStorage.getItem('access_token') ?? '';
}

/**
 * 认证头：只用 JWT。
 *
 * 后端已移除角色头兜底（RoleInterceptor / X-User-Role 一律不认），继续发
 * `X-User-Role` 只会让"无 token"的请求带着一个无效头去换 401，掩盖真实原因；
 * 与 attachments.ts 的 authHeaders 保持一致。
 */
function authHeaders(): Record<string, string> {
	const token = accessToken();
	return token ? { Authorization: `Bearer ${token}` } : {};
}

/**
 * GET 并发去重：同一资源的请求在未返回前被重复发起时共享同一个 Promise。
 *
 * 场景：React StrictMode 开发模式双挂载、多个组件挂载时各自拉同一份列表
 * （如 /space 下 SpacePage 与侧边栏会话树同时拉 /agents?size=100）。
 * 去重只在「并发窗口」内生效——请求 settle 后立刻移除，不影响后续轮询。
 */
const inflightGets = new Map<string, Promise<unknown>>();

function request<T>(path: string, options: RequestInit = {}, retried = false): Promise<T> {
	const method = (options.method ?? 'GET').toUpperCase();
	if (method === 'GET' && !retried) {
		const existing = inflightGets.get(path);
		if (existing) return existing as Promise<T>;
		const pending = doRequest<T>(path, options).finally(() => {
			inflightGets.delete(path);
		});
		inflightGets.set(path, pending);
		return pending;
	}
	return doRequest<T>(path, options, retried);
}

async function doRequest<T>(path: string, options: RequestInit = {}, retried = false): Promise<T> {
	const headers: Record<string, string> = {
		...authHeaders(),
		...((options.body as string | undefined) ? { 'Content-Type': 'application/json' } : {}),
		...((options.headers as Record<string, string>) ?? {}),
	};
	const res = await fetch(`${BASE}${path}`, { ...options, headers });

	// access token 过期：尝试刷新后重试一次（认证接口自身不重试）
	if (res.status === 401 && !retried && !path.startsWith('/api/auth/')) {
		if (await ensureFreshToken()) {
			return request<T>(path, options, true);
		}
		throw new Error('登录已过期，请重新登录');
	}

	if (!res.ok) {
		let message = `请求失败（${res.status}）`;
		try {
			const body = (await res.json()) as { message?: string };
			if (body.message) message = body.message;
		} catch {
			// ignore
		}

		// 403 表示登录有效但没有执行当前操作的权限。
		// 这里只显示提示，不刷新 Token、不清理缓存，也不跳转登录页。
		if (res.status === 403) {
			toast.error('无权限', {
				id: 'api-permission-denied',
				description:
					message || '当前账号没有执行此操作的权限。',
			});
		}

		const error = new Error(message) as Error & { status?: number };
		// 附加 HTTP 状态码：供转录轮询按 404（端点未部署）区分退避策略
		error.status = res.status;
		throw error;
	}
	if (res.status === 204) return undefined as T;
	return res.json() as Promise<T>;
}

async function streamRuntime(
	path: string,
	body: unknown,
	onEvent: (event: PlatformRuntimeEvent) => void,
): Promise<void> {
	let res = await fetch(`${BASE}${path}`, {
		method: 'POST',
		headers: {
			...authHeaders(),
			'Content-Type': 'application/json',
			Accept: 'text/event-stream',
		},
		body: JSON.stringify(body),
	});

	// access token 过期：刷新后重试一次（SSE 流尚未建立，可安全重试）
	if (res.status === 401 && (await ensureFreshToken())) {
		res = await fetch(`${BASE}${path}`, {
			method: 'POST',
			headers: {
				...authHeaders(),
				'Content-Type': 'application/json',
				Accept: 'text/event-stream',
			},
			body: JSON.stringify(body),
		});
	}

	if (!res.ok || !res.body) {
		let message = `请求失败（${res.status}）`;
		try {
			const bodyJson = (await res.json()) as { message?: string };
			if (bodyJson.message) message = bodyJson.message;
		} catch {
			// ignore
		}

		// SSE 建立失败并返回 403 时，只提示无权限，不尝试刷新 Token。
		if (res.status === 403) {
			toast.error('无权限', {
				id: 'api-permission-denied',
				description:
					message || '当前账号没有执行此操作的权限。',
			});
		}

		const error = new Error(message) as Error & { status?: number };
		// 保持普通请求与流式请求的错误结构一致。
		error.status = res.status;
		throw error;
	}
	const reader = res.body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		buffer += decoder.decode(value, { stream: true });
		let sep: number;
		while ((sep = buffer.indexOf('\n\n')) >= 0) {
			const chunk = buffer.slice(0, sep);
			buffer = buffer.slice(sep + 2);
			const dataLine = chunk.split('\n').find((line) => line.startsWith('data:'));
			if (!dataLine) continue;
			const data = dataLine.slice(5).trim();
			if (!data) continue;
			// 仅当内容看起来像 JSON（以 { 或 [ 开头）才解析。SSE 的 event: 行、
			// 注释行（:...）或其它控制行即使被误当成 data: 也不会被 JSON.parse
			// 抛出未捕获的 SyntaxError（例如 "Unexpected token 'e', "event:runt"..."）。
			const c = data.charCodeAt(0);
			if (c !== 123 /* { */ && c !== 91 /* [ */) continue;
			try {
				onEvent(JSON.parse(data) as PlatformRuntimeEvent);
			} catch {
				// ignore malformed frames
			}
		}
	}
}

export const platformApi = {
	listAgents: (
		params: { search?: string; status?: string; size?: number; tag?: string } = {},
	) => {
		const q = new URLSearchParams();
		if (params.search) q.set('search', params.search);
		if (params.status) q.set('status', params.status);
		if (params.tag) q.set('tag', params.tag);
		q.set('size', String(params.size ?? 100));
		const s = q.toString();
		return request<PlatformPage<PlatformAgent>>(`/agents${s ? `?${s}` : ''}`).then((p) => p.content);
	},

	// ── 标签（2026-09-20）──
	/** 公开标签池：只回启用标签（GET /api/tags），广场/知识库筛选与表单下拉共用。 */
	listTags: () =>
		request<{ tags: PlatformTag[]; total: number }>('/tags').then((r) => r.tags ?? []),

	/** 管理端全量清单：含停用标签与使用计数（GET /api/admin/tags）。 */
	listAdminTags: () =>
		request<{ tags: PlatformTag[]; total: number }>('/admin/tags').then((r) => r.tags ?? []),

	saveTag: (body: { name: string; color?: string; sort?: number; enabled?: boolean }, id?: string) =>
		id
			? request<PlatformTag>(`/admin/tags/${id}`, { method: 'PUT', body: JSON.stringify(body) })
			: request<PlatformTag>('/admin/tags', { method: 'POST', body: JSON.stringify(body) }),

	removeTag: (id: string) => request<void>(`/admin/tags/${id}`, { method: 'DELETE' }),

	getAgent: (id: string) => request<PlatformAgent>(`/agents/${id}`),

	saveAgent: (body: Record<string, unknown>, id?: string) =>
		id
			? request<PlatformAgent>(`/agents/${id}`, { method: 'PUT', body: JSON.stringify(body) })
			: request<PlatformAgent>('/agents', { method: 'POST', body: JSON.stringify(body) }),

	updateAgentStatus: (id: string, status: 'draft' | 'active') =>
		request<PlatformAgent>(`/agents/${id}/status`, {
			method: 'PATCH',
			body: JSON.stringify({ status }),
		}),

	removeAgent: (id: string) =>
		request<void>(`/agents/${id}`, { method: 'DELETE' }),

	listSkills: (params: { search?: string; status?: string; size?: number } = {}) => {
		const q = new URLSearchParams();
		if (params.search) q.set('search', params.search);
		if (params.status) q.set('status', params.status);
		q.set('size', String(params.size ?? 100));
		return request<PlatformPage<PlatformSkill>>(`/skills?${q.toString()}`).then((p) => p.content);
	},

	saveSkill: (body: Record<string, unknown>, id?: string) =>
		id
			? request<PlatformSkill>(`/skills/${id}`, { method: 'PUT', body: JSON.stringify(body) })
			: request<PlatformSkill>('/skills', { method: 'POST', body: JSON.stringify(body) }),

	updateSkillStatus: (id: string, status: 'active' | 'inactive') =>
		request<PlatformSkill>(`/skills/${id}/status`, {
			method: 'PATCH',
			body: JSON.stringify({ status }),
		}),

	removeSkill: (id: string) => request<void>(`/skills/${id}`, { method: 'DELETE' }),

	/** 平台技能详情（不含 SKILL.md 正文——skills 表不存正文）。 */
	getSkill: (id: string) => request<PlatformSkill>(`/skills/${id}`),

	// ── 外部技能仓库（agent-platform.skill-repository 配置的 git / http 源） ──

	/** 仓库状态概览：enabled=false 或 url 未配置时列表为空、导入会报错。 */
	getSkillRepoInfo: () => request<PlatformSkillRepoInfo>('/skill-repositories'),

	/** 强制重新同步（git 重新 fetch，http 重新拉索引）。 */
	syncSkillRepo: () => request<PlatformSkillRepoInfo>('/skill-repositories/sync', { method: 'POST' }),

	listSkillRepoSkills: (params: { search?: string; size?: number } = {}) => {
		const q = new URLSearchParams();
		if (params.search) q.set('search', params.search);
		q.set('size', String(params.size ?? 200));
		return request<PlatformPage<PlatformSkillRepoCard>>(`/skill-repositories/skills?${q.toString()}`)
			.then((p) => p.content);
	},

	/** 仓库目录分页浏览（page 从 0 起）；技能广场用，需要 total 判断翻页。 */
	pageSkillRepoSkills: (
		params: { search?: string; page?: number; size?: number } = {},
	) => {
		const q = new URLSearchParams();
		if (params.search) q.set('search', params.search);
		q.set('page', String(params.page ?? 0));
		q.set('size', String(params.size ?? 20));
		return request<PlatformPage<PlatformSkillRepoCard>>(`/skill-repositories/skills?${q.toString()}`);
	},

	/** 仓库条目详情（含 SKILL.md 正文；http/clawhub/skillhub 型按需懒加载）。 */
	getSkillRepoSkill: (id: string) =>
		request<PlatformSkillRepoCard>(`/skill-repositories/skills/${encodeURIComponent(id)}`),

	/** 导入到平台技能库；名称冲突时后端返回 409（request 已统一 toast 提示）。 */
	importSkillRepoSkill: (id: string) =>
		request<PlatformSkill>(`/skill-repositories/skills/${encodeURIComponent(id)}/import`, {
			method: 'POST',
		}),

	listTools: (params: { search?: string; status?: string; size?: number } = {}) => {
		const q = new URLSearchParams();
		if (params.search) q.set('search', params.search);
		if (params.status) q.set('status', params.status);
		q.set('size', String(params.size ?? 100));
		return request<PlatformPage<PlatformTool>>(`/tools?${q.toString()}`).then((p) => p.content);
	},

	saveTool: (body: Record<string, unknown>, id?: string) =>
		id
			? request<PlatformTool>(`/tools/${id}`, { method: 'PUT', body: JSON.stringify(body) })
			: request<PlatformTool>('/tools', { method: 'POST', body: JSON.stringify(body) }),

	updateToolStatus: (id: string, status: 'active' | 'inactive') =>
		request<PlatformTool>(`/tools/${id}/status`, {
			method: 'PATCH',
			body: JSON.stringify({ status }),
		}),

	removeTool: (id: string) => request<void>(`/tools/${id}`, { method: 'DELETE' }),

	/**
	 * 会话列表。
	 *
	 * @param includeArchived 默认 false（只返回未归档）；传 true 时一并返回已归档会话，
	 *   由调用方按 `archivedAt` 分组渲染「最近 / 已归档」。
	 */
	sessions: (agentId: string, includeArchived = false) => {
		const key = `${includeArchived ? 'a' : 'n'}:${agentId}`;
		const pending = sessionsInFlight.get(key);
		if (pending) return pending;
		const p = request<PlatformSession[]>(
			`/agents/${agentId}/sessions${includeArchived ? '?includeArchived=true' : ''}`,
		).finally(() => sessionsInFlight.delete(key));
		sessionsInFlight.set(key, p);
		return p;
	},

	/**
	 * 删除会话（不可逆）：后端会连带清空状态行、删除产物目录
	 * runtimes/{agentId}/{sessionId} 与归属记录。
	 */
	clearSession: (agentId: string, sessionId: string) =>
		request<void>(`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/clear`, {
			method: 'POST',
		}),

	/** 解卡会话：清除遗留 ASKING/interrupt 状态，但保留会话归属和产物。 */
	recoverSession: (agentId: string, sessionId: string) =>
		request<void>(`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/recover`, {
			method: 'POST',
		}),

	/**
	 * 会话进度台账（L3 看护快照）。{@code hitlStuck}=存在无法应答的权限确认残留
	 * （ASKING 且非表单/闸门类，resume 送达不了后台任务）——前端据此显示"恢复会话"。
	 */
	sessionProgress: (agentId: string, sessionId: string) =>
		request<{
			sessionId: string;
			phase: string | null;
			nextAction: string | null;
			progressLine: string | null;
			lastText: string | null;
			lastActiveAt: string | null;
			updatedAt: string | null;
			stallNow: boolean;
			hitlStuck: boolean;
		}>(`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/progress`),

	/**
	 * 归档 / 取消归档会话（幂等、可逆）。
	 *
	 * 只打 archived_at 时间戳，状态行与产物目录原样保留，取消归档后完全一致；
	 * 与 clearSession 的区别是「不删任何东西」。
	 */
	archiveSession: (agentId: string, sessionId: string, archived: boolean) =>
		request<void>(`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/archive`, {
			method: 'PATCH',
			body: JSON.stringify({ archived }),
		}),
	setSessionTitle: (agentId: string, sessionId: string, title: string) =>
		request<void>(`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/title`, {
			method: 'PATCH', body: JSON.stringify({ title }),
		}),

	/**
	 * 会话转录：拉取后端持久化的消息上下文，用于同步「子智能体完成 → 后端唤醒续跑」
	 * 这类非 AG-UI 推送路径产生的新段落（AG-UI SSE 只推送前端自己发起的 run）。
	 */
	transcript: (agentId: string, sessionId: string) =>
		request<PlatformSessionTranscript>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/transcript`,
			// 后台轮询：加超时防止 send() 前的同步等待挂起
			{ signal: AbortSignal.timeout(10_000) },
		),

	// ---------- M11: 未提交表单中断登记 ----------
	// ui_form_advanced 挂起后 AG-UI 的 pending interrupt 只存在后端进程内存，
	// replyId 不出现在 transcript / state store，前端刷新即丢。前端在收到
	// RUN_FINISHED(interrupt) 时上报 interruptId，刷新/回访后查回走标准 resume。

	/** 上报该会话的一条 pending form interrupt（按 toolCallId 覆盖）。 */
	putFormInterrupt: (
		agentId: string,
		sessionId: string,
		body: PlatformFormInterrupt,
	) =>
		request<void>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/form-interrupts`,
			{ method: 'PUT', body: JSON.stringify(body) },
		),

	/** 列出该会话全部待续填表单中断（无则空数组）。 */
	listFormInterrupts: (agentId: string, sessionId: string) =>
		request<PlatformFormInterrupt[]>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/form-interrupts`,
		),

	/** run 正常收尾后清空该会话登记。 */
	clearFormInterrupts: (agentId: string, sessionId: string) =>
		request<void>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/form-interrupts`,
			{ method: 'DELETE' },
		),

	// ---------- 会话知识库关联（需求 2） ----------
	// 字段名与后端 CamelCase 约定一致（同 /api/knowledge-bases 模块）。
	/** 查询会话关联的知识库 ID。 */
	getSessionKnowledge: (agentId: string, sessionId: string) =>
		request<{ knowledgeBaseIds: string[] }>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/knowledge`,
		).then((r) => r.knowledgeBaseIds ?? []),

	/** 覆盖式设置会话关联的知识库（空数组 = 解除全部）。 */
	setSessionKnowledge: (agentId: string, sessionId: string, knowledgeBaseIds: string[]) =>
		request<{ knowledgeBaseIds: string[] }>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/knowledge`,
			{ method: 'PUT', body: JSON.stringify({ knowledgeBaseIds }) },
		).then((r) => r.knowledgeBaseIds ?? []),

	approvePlan: (
		agentId: string,
		sessionId: string,
		onEvent: (e: PlatformRuntimeEvent) => void,
	) => streamRuntime(`/agents/${agentId}/plan/approve`, { sessionId }, onEvent),

	/**
	 * 提交对话流内 ui_form_advanced 答案（HITL 回传）。后端 `/hitl/form/answer` 返回的是
	 * SSE 流（TEXT_EVENT_STREAM），需用 streamRuntime 消费，绝不能用 request<void>
	 * 去 res.json()——否则会把 "event:runtime\ndata:..." 当成 JSON 解析而抛出
	 * "Unexpected token 'e', "event:runt"..."。这与 submitWelcomeForm 共用同一套
	 * SSE 推流机制，恢复后 agent 的回应会经 onEvent 直接渲染到对话流。
	 */
	submitForm: (
		agentId: string,
		body: {
			formId: string;
			replyId?: string;
			sessionId: string;
			values: Record<string, unknown>;
		},
		onEvent: (e: PlatformRuntimeEvent) => void,
	) => streamRuntime(`/agents/${agentId}/hitl/form/answer`, body, onEvent),

	/**
	 * M10 欢迎表单静默提交：以 SSE 推流启动对话（无用户气泡），复用 streamRuntime
	 * 让 agent 的回应直接渲染到对话流。
	 */
	submitWelcomeForm: (
		agentId: string,
		body: {
			formId: string;
			sessionId: string;
			values: Record<string, unknown>;
		},
		onEvent: (e: PlatformRuntimeEvent) => void,
	) => streamRuntime(`/agents/${agentId}/welcome-form/answer`, body, onEvent),
};
