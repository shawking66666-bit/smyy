/**
 * 平台适配层：对接 agent-platform-java（Spring Boot :8080）。
 *
 * 认证：只用 JWT（Bearer token，登录接口 /api/auth/login 签发），不发送任何身份头兜底。
 * access token 过期
 * 返回 401 时自动尝试 refresh 换新后重试一次。
 */

import { toast } from 'sonner';

import { ensureFreshToken, isAccessTokenExpired } from './client';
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
	/** 标签（精简视图 id/name）。 */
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
	/** 当前发布版本号：每次发布 +1（首次发布 = 1）。 */
	version: number;
	/** 已发布智能体存在待发布草稿（广场仍展示当前发布版本）。 */
	hasDraft?: boolean;
	/** 待发布草稿内容（AgentConfigRequest 形状）；仅管理端详情返回，编辑页据此切到草稿态。 */
	draft?: Record<string, unknown> | null;
}

/** 文件驱动智能体重载结果（POST /agents/reload-files）。 */
export interface FileReloadResult {
	total: number;
	added: number;
	removed: number;
}

/** 文件驱动智能体编辑视图（草稿优先，无草稿读磁盘定义区）。 */
export interface FileAgentEditView {
	agentsMd: string;
	subagents: Record<string, string> | null;
	hasDraft: boolean;
	/** 当前发布版本号（来自版本存档，从未发布过为 null）。 */
	version: number | null;
	updatedBy?: string | null;
	updatedAt?: string | null;
}

/** 文件驱动智能体发布结果。 */
export interface FilePublishResult {
	version: number;
}

/** 发布版本历史条目（/agents/{id}/revisions）。 */
export interface PlatformAgentRevision {
	agentId: string;
	version: number;
	/** 发布时点（ISO 字符串）。 */
	publishedAt: string;
	publishedBy?: string | null;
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

/**
 * 框架 `pendingInterruptsByThread` 里仍活着的一条会话中断（只读快照投影）。
 *
 * <p>与 {@link PlatformFormInterrupt} 的区别：这是框架**权威事实源**，覆盖全部中断
 * 类型（不止 ui_gate / ui_form_advanced），且不依赖前端上报。用于 send 前置解锁时
 * 枚举线程上真正的 open 集合——平台登记表漏登记时它是唯一能看见的通道。</p>
 */
export interface PlatformLiveInterrupt {
	/** AG-UI interrupt 完整 id：`{replyId}:{toolCallId}`，即 resume/cancel 的键。 */
	interruptId: string;
	/** 触发该中断的工具调用 id。 */
	toolCallId?: string;
	/** 工具名（框架元数据缺失时为 null）。 */
	toolName?: string | null;
}

/** 会话转录响应。 */
export interface PlatformSessionTranscript {
	sessionId: string;
	messages: PlatformTranscriptMessage[];
	/** 服务端全量转录条数（分页/增量游标判定用）。 */
	total: number;
	/**
	 * 请求游标失效（after/before 指定的 id 在服务端当前全量列表中不存在——
	 * 典型原因是 Compaction 重写了历史）。true 时客户端应丢弃游标、重新全量恢复。
	 */
	stale: boolean;
	/**
	 * 会话 run 在跑标志（与 /run-status 同源）。run 启动无推送信号、idle 期
	 * 又没有 run-status 轮询——后台 run（wakeup 续跑 / 其他标签页发起）启动
	 * 后，本字段是前端发现「在跑」的唯一常态通道：发现 true 且本地空闲即
	 * 进入后台跟随态。旧后端无此字段时为 undefined，按 false 处理。
	 */
	running?: boolean;
}

/**
 * 一个用户轮次锚点（对话区左侧导航条的刻度）。
 *
 * <p>锚点由服务端独立下发而非前端从已加载消息推导：转录分批加载后前端只持有
 * 尾部若干条消息，推导出的轮次会随加载窗口一起缩水（长会话里少到不足两个时
 * 整条导航条就不显示）。`id` 与 `/transcript` 的消息 id 同源，可直接在 DOM 里
 * 按 `[data-message-id]` 定位。</p>
 */
export interface PlatformSessionTurn {
	id: string;
	/** 用户发言摘要（服务端已截断，仅供悬停提示）。 */
	userText: string;
	/** 该轮次首条可见助手正文摘要；无正文时为空串。 */
	replyText: string;
}

/** 会话用户轮次索引响应。 */
export interface PlatformSessionTurns {
	sessionId: string;
	turns: PlatformSessionTurn[];
}

/** 一条已落库的 AG-UI 协议事件。 */
export interface PlatformAguiEvent {
	/** 会话内单调递增序号（跨 run 连续）。 */
	eventSequence: number;
	eventType: string;
	runId?: string | null;
	recordedAt?: string | null;
	/** 事件线上 JSON 原样（含 type/delta/messageId/toolCallId 等），与 SSE 载荷同形。 */
	payload: Record<string, unknown>;
}

/** `GET /api/agui-events` 的响应（增量分页与水位线共用）。 */
export interface PlatformAguiEventPage {
	sessionId: string;
	count: number;
	/** 本次返回的最后一条序号；直接作为下一次请求的 afterSequence。 */
	nextAfterSequence: number;
	/** 仅水位线查询返回：本会话最后一条 RUN_STARTED 的序号（0 = 尚无）。 */
	lastRunStartSequence?: number;
	/** 仅水位线查询返回的能力标记，详见 `platformApi.aguiEventsWatermark`。 */
	latest?: boolean;
	events: PlatformAguiEvent[];
}

export interface PlatformSkill {
	id: string;
	name: string;
	description?: string;
	implementationType?: string;
	status: 'active' | 'inactive';
	createdBy?: string;
	/** 归属范围：PLATFORM 平台库 / PERSONAL 个人库（V54 个人/平台分离）。 */
	scope?: 'PLATFORM' | 'PERSONAL';
	/** 个人库归属人；平台库为 null。 */
	ownerUserId?: string | null;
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
	// 本地预检：access token 已过期时先静默刷新再发请求，避免带着必 401 的旧 token
	// 打出去（浏览器会在控制台记一条可见的 401 网络错误）。与 client.ts streamRequest
	// 的预检同口径；本文件不含登录/刷新等公开 auth 端点，无需路径排除。
	if (!retried && isAccessTokenExpired()) {
		if (!(await ensureFreshToken())) {
			throw new Error('登录已过期，请重新登录');
		}
	}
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
		params: { search?: string; status?: string; size?: number; tag?: string; includeDrafts?: boolean } = {},
	) => {
		const q = new URLSearchParams();
		if (params.search) q.set('search', params.search);
		if (params.status) q.set('status', params.status);
		if (params.tag) q.set('tag', params.tag);
		// 草稿仅管理端可见（后端对非管理员强制忽略该参数）：广场/对话选择器不带它
		if (params.includeDrafts) q.set('includeDrafts', 'true');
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

	saveTag: (body: { name: string; sort?: number; enabled?: boolean }, id?: string) =>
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

	listAgentRevisions: (id: string) =>
		request<PlatformAgentRevision[]>(`/agents/${id}/revisions`),

	/** 回滚到历史发布版本：恢复为待发布草稿，确认后手动发布（version+1）。 */
	rollbackAgent: (id: string, version: number) =>
		request<PlatformAgent>(`/agents/${id}/revisions/${version}/rollback`, { method: 'POST' }),

	// ── 在线调试（2026-09-24） ────────────────────────────────────────

	/** 登记试运行草稿（编辑页「试运行」）：表单当前内容存服务端内存仓库，
	 * 其后本人携带 debug 标志的 run 在装配期用它覆盖发布配置。 */
	saveAgentDebugDraft: (id: string, body: Record<string, unknown>) =>
		request<void>(`/agents/${id}/debug-draft`, {
			method: 'PUT',
			body: JSON.stringify(body),
		}),

	/** 清除本人对该智能体的试运行草稿。 */
	clearAgentDebugDraft: (id: string) =>
		request<void>(`/agents/${id}/debug-draft`, { method: 'DELETE' }),

	/** 文件驱动智能体免重载：重扫 workspace/agents，改动无需重启即生效。 */
	reloadFileAgents: () =>
		request<FileReloadResult>('/agents/reload-files', { method: 'POST' }),

	// ── 文件驱动智能体在线编辑（2026-09-24） ──────────────────────────

	/** 编辑视图：有草稿回草稿，无草稿读磁盘定义区。 */
	getFileAgentDefinition: (id: string) =>
		request<FileAgentEditView>(`/agents/${id}/file-definition`),

	/** 保存草稿（subagents = 全量期望状态，文件名 → 内容；不动磁盘）。 */
	saveFileAgentDraft: (
		id: string,
		body: { agentsMd: string; subagents: Record<string, string> },
	) =>
		request<FileAgentEditView>(`/agents/${id}/file-draft`, {
			method: 'PUT',
			body: JSON.stringify(body),
		}),

	/** 放弃草稿：回到磁盘现状。 */
	discardFileAgentDraft: (id: string) =>
		request<void>(`/agents/${id}/file-draft`, { method: 'DELETE' }),

	/** 发布：草稿落盘定义目录并生成新版本（version = 历史最大 + 1）。 */
	publishFileAgent: (id: string) =>
		request<FilePublishResult>(`/agents/${id}/file-publish`, { method: 'POST' }),

	removeAgent: (id: string) =>
		request<void>(`/agents/${id}`, { method: 'DELETE' }),

	/**
	 * 技能列表（V54 个人/平台分离）：scope=PERSONAL 返回当前用户个人库，
	 * 缺省/PLATFORM 返回平台库。列表对登录用户开放。
	 */
	listSkills: (
		params: { search?: string; status?: string; size?: number; scope?: 'PLATFORM' | 'PERSONAL' } = {},
	) => {
		const q = new URLSearchParams();
		if (params.search) q.set('search', params.search);
		if (params.status) q.set('status', params.status);
		if (params.scope) q.set('scope', params.scope);
		q.set('size', String(params.size ?? 100));
		return request<PlatformPage<PlatformSkill>>(`/skills?${q.toString()}`).then((p) => p.content);
	},

	/**
	 * 新建/编辑技能。scope 仅在新建时生效：PERSONAL 走 /skills/personal
	 * （登录即可建，归属人=当前用户）；PLATFORM 走 /skills（需 skill:create）。
	 * 编辑统一走 PUT /skills/{id}，后端按技能自身 scope 分流鉴权。
	 */
	saveSkill: (body: Record<string, unknown>, id?: string, scope?: 'PLATFORM' | 'PERSONAL') =>
		id
			? request<PlatformSkill>(`/skills/${id}`, { method: 'PUT', body: JSON.stringify(body) })
			: request<PlatformSkill>(scope === 'PERSONAL' ? '/skills/personal' : '/skills', {
					method: 'POST',
					body: JSON.stringify(body),
				}),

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
	 * 会话 run 在跑状态（轻量探针）。{@code running}=服务端仍有 run 在执行
	 * （AG-UI SSE 断开后转后台的 run、wakeup 续跑轮均计入）。供前端断流后
	 * 探测与「后台跟随」轮询；懒创建会话（首个 run 前未落库）后端 404，
	 * 调用方按 not-running 处理。
	 */
	sessionRunStatus: (agentId: string, sessionId: string) =>
		request<{ sessionId: string; running: boolean }>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/run-status`,
		),

	/**
	 * 会话已落库的 AG-UI 事件（`GET /api/agui-events`）增量分页。
	 *
	 * 前端只对自己发起的 run 持有 SSE；服务端自行发起的 run（看护补醒、子任务
	 * 回件续跑）没有流式通道，内容要等整轮 run 收尾才随转录落盘——页面在 run
	 * 存续期看不到任何推进。事件落库是逐条实时的，本接口把它作为后台跟随态的
	 * 内容来源（与 SSE 走同一个渲染管线 {@link PlatformAguiEventPage}）。
	 *
	 * @param afterSequence 只取 eventSequence 严格大于它的记录（0 = 从头，勿用于跟随）
	 */
	aguiEvents: (sessionId: string, afterSequence: number, limit = 1000) =>
		request<PlatformAguiEventPage>(
			`/agui-events?sessionId=${encodeURIComponent(sessionId)}`
			+ `&afterSequence=${afterSequence}&limit=${limit}`,
		),

	/**
	 * 事件水位线（`?latest=true`）：不返回事件，只回起点游标。
	 *
	 * 调用方必须校验响应 `latest === true`——忽略该参数的旧版本后端会按普通
	 * 查询返回最早的一页事件，误用会把历史事件当增量重放。
	 */
	aguiEventsWatermark: (sessionId: string) =>
		request<PlatformAguiEventPage>(
			`/agui-events?sessionId=${encodeURIComponent(sessionId)}&latest=true`,
		),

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
	 *
	 * 分批加载（2026-09-30）：超长会话全量响应可达十几 MB，每次轮询都整棵
	 * JSON.parse 会把浏览器内存/主线程打爆。可选游标参数：
	 * - `after`：增量轮询——只回该服务端消息 id 之后的部分；
	 * - `limit`：尾部 N 条（打开会话先拉尾部）；
	 * - `before`（与 limit 连用）：向上翻页——该 id 之前的 N 条。
	 * 响应带 `total`（服务端全量条数）与 `stale`（游标失效，需全量重恢复）。
	 */
	transcript: (
		agentId: string,
		sessionId: string,
		params?: { after?: string; limit?: number; before?: string },
	) => {
		const qs = new URLSearchParams();
		if (params?.after != null) qs.set('after', params.after);
		if (params?.before != null) qs.set('before', params.before);
		if (params?.limit != null) qs.set('limit', String(params.limit));
		const query = qs.toString();
		return request<PlatformSessionTranscript>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/transcript${query ? `?${query}` : ''}`,
			// 后台轮询：加超时防止 send() 前的同步等待挂起
			{ signal: AbortSignal.timeout(10_000) },
		);
	},

	/**
	 * 会话用户轮次索引（导航条锚点）。
	 *
	 * <p>只在「打开会话」与「新增用户轮次」时拉取，不参与轮询：服务端要构建一次
	 * 全量转录列表才能产出（受转换缓存吸收），响应本身只有几 KB。超时给得比转录
	 * 宽松些——首屏并发时它可能排在转录后面。</p>
	 */
	sessionTurns: (agentId: string, sessionId: string) =>
		request<PlatformSessionTurns>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/turns`,
			{ signal: AbortSignal.timeout(15_000) },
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

	/**
	 * 列出该会话在**框架** `pendingInterruptsByThread` 里仍活着的全部中断（只读快照）。
	 *
	 * <p>平台登记表只含 ui_gate / ui_form_advanced 且依赖上报/巡检回灌，框架持锁而
	 * 登记表为空的窗口里，send 前置会因枚举不到中断而无法 cancel 解锁，新消息被
	 * AG-UI 契约以 "unresolved interrupts" 打死。本接口补上框架这路权威来源。</p>
	 */
	listLiveInterrupts: (agentId: string, sessionId: string) =>
		request<PlatformLiveInterrupt[]>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/interrupts`,
		),

	/** run 正常收尾后清空该会话登记。 */
	clearFormInterrupts: (agentId: string, sessionId: string) =>
		request<void>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/form-interrupts`,
			{ method: 'DELETE' },
		),

	/**
	 * 精确移除一条已提交的表单中断登记（按 toolCallId）。
	 *
	 * 闸门提交成功后立即调用：内存 Set 刷新即清，而 tool_result 要等 run 收尾才落
	 * 转录，这段窗口内刷新会让 form-interrupts 仍答「这个闸门还待答」→ 已答闸门
	 * 重复弹出（2026-10-06 实测，提交后 120ms 刷新必现）。不用全会话 clearFormInterrupts
	 * 是因为它会误删同会话其它待答闸门。
	 */
	removeFormInterrupt: (agentId: string, sessionId: string, toolCallId: string) =>
		request<void>(
			`/agents/${agentId}/sessions/${encodeURIComponent(sessionId)}/form-interrupts/${encodeURIComponent(toolCallId)}`,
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
