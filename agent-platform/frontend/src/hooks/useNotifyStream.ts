/**
 * 用户级实时通知流（useNotifyStream）。
 *
 * 背景：AG-UI 的 POST /agui/run SSE 只推送前端自己发起的 run；服务端自发的
 * run（后台子智能体完成 → wakeup 续跑、定时汇报、看门狗补投递、wakeup 轮
 * 中挂起的 HITL 闸门）前端收不到。此前靠 5s 轮询 transcript 兜底——时序错
 * （伪实时）、成本错（绝大多数轮询无新内容）、语义错（前端自己猜进度）。
 *
 * 本模块订阅后端 GET /api/notify/stream（user 级常驻 SSE）：通知只带游标
 * 信号 { sessionId, runId, eventSequence, reason }，不含消息内容。当前会话
 * 收到信号 → 立即触发一次转录同步（数据仍由 transcript 接口拉取，渲染走
 * 既有 mergeTranscript 去重合并）；其他会话的信号交由调用方做角标（MVP 未用）。
 *
 * 通道特性（与后端 NotifyStreamRegistry 契约对齐）：
 * - 尽力而为：SSE 不保交付不保序，丢失由 30s 兜底轮询覆盖，重复由
 *   mergeTranscript 内容签名去重吸收——因此本模块不做任何本地去重/缓冲。
 * - 全应用单例：无论多少组件挂 hook，只有一条物理连接（引用计数管理，
 *   最后一个订阅者离开时关闭）。
 * - 自动重连：断流后指数退避重连（1s 起、封顶 30s），重连成功不补发
 *   （落库 + 兜底轮询保证最终一致）。
 */

import { useEffect } from 'react';

import { parseAguiStream } from '@/api/agui';
import { client } from '@/api/client';

/** 一条会话活动信号（后端 run-activity 事件 payload）。 */
export interface SessionActivity {
	sessionId: string;
	runId: string;
	/** agui_events 水位线；wakeup/interrupt 路径不经落库时为 null。 */
	eventSequence: number | null;
	/** run-finished | wakeup | interrupt */
	reason: string;
}

type ActivityHandler = (activity: SessionActivity) => void;

/**
 * 一条告警信号（后端 session-alert 事件 payload）。
 *
 * 与 {@link SessionActivity} 共用同一条 SSE 连接，靠 payload 的 `kind` 字段分流：
 * SSE 的 `event:` 名在前端解析链路上会丢失（parseAguiStream 只按行解析 data），
 * 因此后端在 payload 里显式写了 `kind: 'alert'`。
 */
export interface SessionAlert {
	kind: 'alert';
	id: string;
	level: 'info' | 'warn' | 'error';
	title: string;
	body?: string | null;
	sessionId?: string | null;
	agentId?: string | null;
	createdAt?: string | null;
}

type AlertHandler = (alert: SessionAlert) => void;

const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;

// ── 模块级单例连接（引用计数） ────────────────────────────────────────────
let refCount = 0;
let abortController: AbortController | null = null;
/** 期望状态：false = 需要一条活连接（或有订阅者）。 */
let stopped = true;
/**
 * 实际状态：是否已有一条 runLoop 在运行（含退避 sleep 中）。
 *
 * ⚠️ 与 stopped 分离是修复连接泄漏的关键（2026-09-14 实证：连接涨到 7 条
 * 占满浏览器每域名 6 连接上限，页面全部请求挂死）。此前只有 stopped 一个
 * 状态位：「停止→立刻重订阅」时（React StrictMode 双挂载、页面切换），
 * startIfNeeded 会再起一条 runLoop，而旧循环从退避 sleep 醒来时看到
 * stopped 已被改回 false 就继续跑——两条循环并行，连接数单调上涨。
 * 现在 loopActive 表示「已有循环负责」，startIfNeeded 只复位 stopped 不再
 * 重复起循环；旧循环醒来后无论看到哪种 stopped 取值，全局都只有一条循环。
 */
let loopActive = false;
/** 当前是否有一条活着的物理连接（供调用方决定兜底轮询是否降频）。 */
let physicalConnected = false;
const handlers = new Set<ActivityHandler>();
const alertHandlers = new Set<AlertHandler>();

/**
 * 通知流当前是否健康（存在未断开的物理连接）。
 *
 * 仅供兜底轮询降频判断：true 表示信号主路径可用，30s 兜底定时器可以
 * 拉长周期；false（断开重连中 / 从未连上）时兜底轮询保持高频覆盖。
 */
export function isNotifyStreamConnected(): boolean {
	return physicalConnected;
}

/** 解析一条 session-alert payload；形状不对的信号静默丢弃。 */
function toAlert(raw: unknown): SessionAlert | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	if (obj.kind !== 'alert') return null;
	if (typeof obj.title !== 'string' || !obj.title) return null;
	return {
		kind: 'alert',
		id: typeof obj.id === 'string' ? obj.id : '',
		level:
			obj.level === 'error' || obj.level === 'warn'
				? obj.level
				: 'info',
		title: obj.title,
		body: typeof obj.body === 'string' ? obj.body : null,
		sessionId: typeof obj.sessionId === 'string' ? obj.sessionId : null,
		agentId: typeof obj.agentId === 'string' ? obj.agentId : null,
		createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : null,
	};
}

function notifyAll(activity: SessionActivity) {
	for (const handler of handlers) {
		try {
			handler(activity);
		} catch (e) {
			console.error('[useNotifyStream] handler 异常', e);
		}
	}
}

/** 解析一条 run-activity payload；形状不对的信号静默丢弃。 */
function toActivity(raw: unknown): SessionActivity | null {
	if (!raw || typeof raw !== 'object') return null;
	const obj = raw as Record<string, unknown>;
	if (typeof obj.sessionId !== 'string' || !obj.sessionId) return null;
	return {
		sessionId: obj.sessionId,
		runId: typeof obj.runId === 'string' ? obj.runId : '',
		eventSequence: typeof obj.eventSequence === 'number' ? obj.eventSequence : null,
		reason: typeof obj.reason === 'string' ? obj.reason : '',
	};
}

/**
 * 连接主循环：建立流 → 消费到断开 → 退避重连，直到最后一个订阅者离开。
 * silent（不弹 toast）：通知流断连是常态事件，由兜底轮询保证一致性，
 * 打扰用户反而制造「出事了」的假象。
 */
async function runLoop() {
	let backoffMs = RECONNECT_BASE_MS;
	while (!stopped) {
		abortController = new AbortController();
		try {
			const res = await client.stream('/api/notify/stream', {
				method: 'GET',
				silent: true,
				signal: abortController.signal,
			});
			// 响应头已到 = 物理连接建立；流关闭/异常时复位。
			// 通知流是长连接，这段「连接存活」窗口远大于断开窗口。
			physicalConnected = true;
			backoffMs = RECONNECT_BASE_MS;
			await parseAguiStream(res, (event) => {
				// 告警优先：两类 payload 可能有重叠字段（都有 sessionId），
				// 靠 kind 显式分流而不是靠字段形状猜。
				const alert = toAlert(event);
				if (alert) {
					for (const handler of [...alertHandlers]) {
						try {
							handler(alert);
						} catch (e) {
							console.error('[useNotifyStream] alert handler 异常', e);
						}
					}
					return;
				}
				const activity = toActivity(event);
				if (activity) notifyAll(activity);
			}, abortController.signal);
		} catch {
			// 静默：连接失败/中断/后端未部署（404），交给退避重试与兜底轮询
		} finally {
			physicalConnected = false;
			abortController = null;
		}
		if (stopped) break;
		await new Promise((r) => setTimeout(r, backoffMs));
		backoffMs = Math.min(RECONNECT_MAX_MS, backoffMs * 2);
	}
}

function startIfNeeded() {
	stopped = false;
	if (loopActive) return;
	loopActive = true;
	void runLoop().finally(() => {
		loopActive = false;
	});
}

function stopIfLast() {
	if (refCount > 0) return;
	stopped = true;
	abortController?.abort();
	abortController = null;
}

/**
 * 订阅会话活动通知（全应用共享一条物理连接）。
 *
 * @param handler 每条信号回调；形参为游标信号，不含消息内容
 * @returns 取消订阅函数（React effect cleanup 直接返回）
 */
export function subscribeSessionActivity(handler: ActivityHandler): () => void {
	handlers.add(handler);
	refCount += 1;
	startIfNeeded();
	return () => {
		handlers.delete(handler);
		refCount -= 1;
		stopIfLast();
	};
}

/**
 * 订阅告警通知（与会话活动信号共享同一条物理连接）。
 *
 * @param handler 每条告警回调
 * @returns 取消订阅函数（React effect cleanup 直接返回）
 */
export function subscribeSessionAlerts(handler: AlertHandler): () => void {
	alertHandlers.add(handler);
	refCount += 1;
	startIfNeeded();
	return () => {
		alertHandlers.delete(handler);
		refCount -= 1;
		stopIfLast();
	};
}

/**
 * React 封装：当前会话收到信号时触发 onActivity。
 *
 * 其他会话的信号此处直接忽略（未传 onForeignActivity 时）；MVP 不做跨会话
 * 角标——兜底轮询仍覆盖所有会话的最终一致。
 */
export function useSessionNotify(
	currentSessionId: string | undefined,
	onActivity?: (activity: SessionActivity) => void,
) {
	useEffect(() => {
		if (!currentSessionId) return;
		return subscribeSessionActivity((activity) => {
			if (activity.sessionId !== currentSessionId) return;
			onActivity?.(activity);
		});
	}, [currentSessionId, onActivity]);
}

// Vite HMR 守卫：热更新会重置模块状态（refCount/stopped 全部归零），但旧模块
// 闭包里的 runLoop 仍在跑、其连接无人再能关闭——每次 HMR 泄漏一条 SSE 连接。
// 模块被替换前显式终止旧循环。
if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		stopped = true;
		abortController?.abort();
		abortController = null;
		physicalConnected = false;
	});
}
