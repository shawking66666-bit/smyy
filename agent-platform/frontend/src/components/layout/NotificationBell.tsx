import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, Inbox } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { notificationApi, type PlatformNotificationItem } from '@/api/notification';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { subscribeSessionAlerts, type SessionAlert } from '@/hooks/useNotifyStream';
import { useTranslation } from '@/i18n/useI18n';
import { chatPath } from '@/lib/chat-nav';
import { cn } from '@/lib/utils';

/**
 * 通知铃铛：主动告知闭环的入口。
 *
 * <p>后端把「会话停摆 / run 静默判死」等事件推给在线用户——此前这些事件只落
 * 在服务日志里，服务端知道「它停了」而用户毫无感知（教材会话曾静默空转 3.5
 * 小时无人发现）。本组件负责最后一步：弹 Toast、亮角标、给一个能直接跳过去
 * 处理的入口。</p>
 *
 * <p>数据源两条：SSE 推来的实时告警（即时）与落库列表（补齐离线期间错过的）。
 * 两者共用同一份数据，因此收到 SSE 后只需重拉列表。</p>
 *
 * <p>已读语义（2026-09-16 修订）：级别色点只表达「这条是什么级别」，不表达
 * 「读没读」——此前 error 级通知已读后色点依旧鲜红，被误读为未读标记，点了
 * 「没反应」。现在未读行有左侧竖条 + 浅底 + 色点常亮，已读行整体降饱和，
 * 一眼可分。</p>
 */

/**
 * 级别色点。注意：项目主题只映射了 destructive 一个语义色，
 * `*-foreground` 与 `warning` 均**未定义**（写了会静默变透明，见 index.css
 * 对 text-muted-fg 的历史注释），因此 warn 走 Tailwind 内置 amber、
 * 角标文字用 text-white 而不是 text-destructive-foreground。
 */
const LEVEL_DOT: Record<string, string> = {
	error: 'bg-destructive',
	warn: 'bg-amber-500',
	info: 'bg-muted-foreground',
};

function formatTime(value?: string | null): string {
	if (!value) return '';
	const d = new Date(value);
	if (Number.isNaN(d.getTime())) return '';
	return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function NotificationBell() {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const [items, setItems] = useState<PlatformNotificationItem[]>([]);
	const [unreadCount, setUnreadCount] = useState(0);
	const [open, setOpen] = useState(false);

	const refresh = useCallback(async () => {
		try {
			const res = await notificationApi.list(20, false);
			setItems(res.notifications);
			setUnreadCount(res.unreadCount);
		} catch {
			// 通知是辅助能力：拉取失败静默，不打扰用户
		}
	}, []);

	// 进站补齐 + SSE 断连期间的兜底（60s）
	useEffect(() => {
		void refresh();
		const timer = window.setInterval(() => void refresh(), 60_000);
		return () => window.clearInterval(timer);
	}, [refresh]);

	// 实时告警：弹 Toast + 刷新列表
	useEffect(
		() =>
			subscribeSessionAlerts((alert: SessionAlert) => {
				const body = alert.body ?? '';
				if (alert.level === 'error') {
					toast.error(alert.title, { description: body, duration: 10_000 });
				} else {
					toast.warning(alert.title, { description: body, duration: 8_000 });
				}
				notifyDesktop(alert.title, body);
				void refresh();
			}),
		[refresh],
	);

	const openSession = async (item: PlatformNotificationItem) => {
		if (!item.readAt) {
			try {
				await notificationApi.markRead(item.id);
				setItems((prev) =>
					prev.map((n) =>
						n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n,
					),
				);
				setUnreadCount((c) => Math.max(0, c - 1));
			} catch {
				// 标记失败保持未读态，等下一轮 refresh 用服务端状态纠正——
				// 不能本地伪已读（此前吞异常导致假成功）
			}
		}
		if (item.sessionId) {
			setOpen(false);
			navigate(item.agentId ? chatPath(item.agentId, item.sessionId) : '/space');
		}
	};

	const markAllRead = async () => {
		try {
			await notificationApi.markAllRead();
			setUnreadCount(0);
			setItems((prev) =>
				prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })),
			);
		} catch {
			// 同上：失败保留现状，等 refresh 纠正
		}
	};

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					variant="ghost"
					size="icon-sm"
					className={cn(
						'relative transition-colors',
						unreadCount > 0 && 'text-foreground',
					)}
					aria-label={t('notify.title')}
				>
					<Bell className="size-4" />
					{unreadCount > 0 && (
						<span className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium leading-4 text-white ring-2 ring-background">
							{unreadCount > 99 ? '99+' : unreadCount}
						</span>
					)}
				</Button>
			</PopoverTrigger>
			<PopoverContent side="top" align="end" className="w-96 overflow-hidden p-0 shadow-lg">
				{/* 头部：标题 + 未读计数 + 全部已读 */}
				<div className="flex items-center justify-between border-b border-border/60 bg-muted/40 px-4 py-2.5">
					<div className="flex items-center gap-2">
						<span className="text-sm font-semibold">{t('notify.title')}</span>
						{unreadCount > 0 && (
							<Badge variant="secondary" className="h-5 px-1.5 text-[10px] tabular-nums">
								{unreadCount}
							</Badge>
						)}
					</div>
					{unreadCount > 0 && (
						<Button
							variant="ghost"
							size="sm"
							className="h-7 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground"
							onClick={markAllRead}
						>
						<Check className="size-3.5" />
						{t('notify.mark_all_read')}
						</Button>
					)}
				</div>

				{/* 列表 */}
				<div className="max-h-[22rem] overflow-y-auto">
					{items.length === 0 ? (
						<div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
							<Inbox className="size-6 text-muted-foreground/40" />
							<p className="text-xs text-muted-foreground">{t('notify.empty')}</p>
						</div>
					) : (
						<ul>
							{items.map((item) => {
								const unread = !item.readAt;
								return (
									<li key={item.id} className="relative border-b border-border/40 last:border-b-0">
										<button
											type="button"
											className={cn(
												'group flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-accent/60',
												unread && 'bg-accent/30',
											)}
											onClick={() => void openSession(item)}
										>
											{/* 未读竖条：明确的「没读过」信号 */}
											{unread && (
												<span className="absolute left-0 top-1/2 h-9 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" />
											)}
											<span
												className={cn(
													'mt-[7px] size-1.5 shrink-0 rounded-full transition-opacity',
													LEVEL_DOT[item.level] ?? LEVEL_DOT.info,
													!unread && 'opacity-35',
												)}
											/>
											<div className="min-w-0 flex-1">
												<div className="flex items-baseline justify-between gap-2">
													<span
														className={cn(
															'truncate text-[13px] leading-5',
															unread
																? 'font-medium text-foreground'
																: 'text-muted-foreground',
														)}
													>
														{item.title}
													</span>
													<span className="shrink-0 text-[10px] tabular-nums text-muted-foreground/70">
														{formatTime(item.createdAt)}
													</span>
												</div>
												{item.body && (
													<p
														className={cn(
															'mt-0.5 line-clamp-2 text-xs leading-5',
															unread ? 'text-foreground/70' : 'text-muted-foreground/70',
														)}
													>
														{item.body}
													</p>
												)}
												{item.sessionId && (
													<span className="mt-1 inline-flex items-center gap-1 text-[11px] text-muted-foreground/80 transition-colors group-hover:text-foreground">
														{t('notify.open_session')}
														<span aria-hidden>→</span>
													</span>
												)}
											</div>
										</button>
									</li>
								);
							})}
						</ul>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}

/** 浏览器桌面通知：仅在用户已授予权限时发送，不主动申请（避免打扰）。 */
function notifyDesktop(title: string, body: string) {
	if (typeof Notification === 'undefined') return;
	if (Notification.permission !== 'granted') return;
	try {
		new Notification(title, { body });
	} catch {
		// 部分浏览器要求 service worker；失败即降级为页面内 Toast
	}
}
