import { Bell, BellOff, BellRing } from 'lucide-react';
import * as React from 'react';

import { channelApi } from '@/api';
import type { ChannelRecord } from '@/api';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { useTranslation } from '@/i18n/useI18n';

/**
 * 对话页「告警推送」面板（输入区铃铛 chip）。
 *
 * <p>展示当前用户启用的出站渠道（钉钉/飞书/企微/通用 webhook）供用户<b>主动
 * 勾选</b>，外加会话级总开关：只有勾选的渠道才会收到本会话的告警/任务完成
 * 通知（后端 session_alert_push 渠道白名单，opt-in 语义；未勾选 = 只走站内
 * 铃铛）。总开关与勾选任一变化都即时保存。</p>
 */
export function SessionAlertPushMenu({ sessionId }: { sessionId?: string | null }) {
	const { t } = useTranslation();
	const [open, setOpen] = React.useState(false);
	const [enabled, setEnabled] = React.useState<boolean | null>(null);
	const [channels, setChannels] = React.useState<ChannelRecord[]>([]);
	const [selected, setSelected] = React.useState<string[]>([]);
	const [saving, setSaving] = React.useState(false);

	// 挂载即拉取订阅状态（chip 要在未打开面板时就反映开启与否），打开面板时再刷一次
	React.useEffect(() => {
		if (!sessionId) return;
		let cancelled = false;
		void (async () => {
			try {
				const [sub, list] = await Promise.all([
					channelApi.getAlertPush(sessionId),
					channelApi.list(),
				]);
				if (cancelled) return;
				setEnabled(sub.enabled);
				setSelected(sub.channelIds ?? []);
				setChannels(list.filter((c) => c.enabled));
			} catch {
				if (!cancelled) setEnabled(null);
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [open, sessionId]);

	if (!sessionId) return null;

	const active = enabled === true;

	const toggleSwitch = async (next: boolean) => {
		setSaving(true);
		try {
			// 切总开关时保持勾选不变（channelIds 原样带回，后端保持原值也可）
			const resp = await channelApi.setAlertPush(sessionId, next, selected);
			setEnabled(resp.enabled);
			setSelected(resp.channelIds ?? selected);
		} catch {
			// 保存失败回滚 UI，下一轮打开面板会重新拉真实状态
			setEnabled((prev) => (prev === null ? null : !next));
		} finally {
			setSaving(false);
		}
	};

	const toggleChannel = async (channelId: string, checked: boolean) => {
		const next = checked
			? [...selected, channelId]
			: selected.filter((id) => id !== channelId);
		const prevSelected = selected;
		setSelected(next);
		setSaving(true);
		try {
			// 勾选变化时若总开关未开则一并打开：勾选本身就是「想收到推送」的意图
			const resp = await channelApi.setAlertPush(
				sessionId,
				enabled === true || (enabled !== null && next.length > 0),
				next,
			);
			setEnabled(resp.enabled);
			setSelected(resp.channelIds ?? next);
		} catch {
			setSelected(prevSelected); // 失败回滚，重新打开面板会拉真实状态
		} finally {
			setSaving(false);
		}
	};

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<button
					type="button"
					title={
						active
							? t('chat.alertPush.titleActive')
							: t('chat.alertPush.title')
					}
					className={
						active
							? 'inline-flex h-7 items-center gap-1.5 rounded-full bg-ink-800 px-2.5 text-xs text-ink-050 transition-[background-color,color] duration-150 ease-out-quart hover:bg-ink-700'
							: 'inline-flex h-7 items-center gap-1.5 rounded-full bg-ink-100 px-2.5 text-xs text-ink-500 transition-[background-color,color] duration-150 ease-out-quart hover:bg-ink-200 hover:text-ink-800'
					}
				>
					{active ? <BellRing className="size-3" /> : <Bell className="size-3" />}
					{t('chat.alertPush.title')}
				</button>
			</PopoverTrigger>
			<PopoverContent align="start" className="w-80 p-4">
				<div className="flex items-start justify-between gap-3">
					<div className="min-w-0">
						<p className="text-sm font-medium">{t('chat.alertPush.title')}</p>
						<p className="mt-0.5 text-xs text-muted-foreground">
							{t('chat.alertPush.description')}
						</p>
					</div>
					<Switch
						checked={enabled === true}
						disabled={saving || enabled === null}
						onCheckedChange={(v) => void toggleSwitch(v)}
					/>
				</div>

				<div className="mt-3 border-t pt-3">
					<p className="text-xs font-medium text-muted-foreground">
						{t('chat.alertPush.channels')}
					</p>
					{channels.length === 0 ? (
						<p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
							<BellOff className="size-3.5 shrink-0" />
							{t('chat.alertPush.noChannels')}
						</p>
					) : (
						<ul className="mt-2 space-y-1.5">
							{channels.map((c) => {
								const minLevel = String(
									(c.platform_config as Record<string, unknown> | null)
										?.min_level ?? 'warn',
								);
								const name =
									c.name?.trim() ||
									t(`channel.types.${c.channel_type}`, {
										defaultValue: c.channel_type,
									});
								return (
									<li key={c.id} className="flex items-center gap-2.5 text-xs">
										<Checkbox
											checked={selected.includes(c.id)}
											disabled={saving || enabled === null}
											onCheckedChange={(v) =>
												void toggleChannel(c.id, v === true)
											}
										/>
										<span className="min-w-0 flex-1 truncate">{name}</span>
										<span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
											≥{minLevel}
										</span>
									</li>
								);
							})}
						</ul>
					)}
					{channels.length > 0 && enabled === true && selected.length === 0 ? (
						<p className="mt-2.5 text-[11px] leading-relaxed text-amber-600">
							{t('chat.alertPush.noSelectionHint')}
						</p>
					) : (
						<p className="mt-2.5 text-[11px] leading-relaxed text-muted-foreground">
							{t('chat.alertPush.minLevelHint')}
						</p>
					)}
				</div>
			</PopoverContent>
		</Popover>
	);
}
