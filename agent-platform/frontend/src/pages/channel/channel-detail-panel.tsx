import {
	Check,
	Minus,
	Pencil,
	SendHorizonal,
	Loader2,
	Trash2,
	X,
} from 'lucide-react';
import * as React from 'react';
import { toast } from 'sonner';

import type { ChannelRecord, ChannelStatus, ChannelTypeSchema } from '@/api';
import { channelApi } from '@/api';
import { ErrorBanner } from '@/components/ui/error-banner';
import { Button } from '@/components/ui/button';
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table';
import { useTranslation } from '@/i18n/useI18n';
import { ChannelStatusBadge } from '@/pages/channel/channel-status';
import { TypeAvatar } from '@/pages/channel/type-avatar';

/** Uppercase muted header cell, matching the credential-page tables. */
function HeadCell({ children, className }: { children?: React.ReactNode; className?: string }) {
	return (
		<TableHead
			className={`h-auto bg-muted px-3 py-2 font-mono text-[9.5px] font-normal uppercase tracking-widest text-text-tertiary ${className ?? ''}`}
		>
			{children}
		</TableHead>
	);
}

interface Props {
	channel: ChannelRecord;
	type?: ChannelTypeSchema;
	status?: ChannelStatus | null;
	onEdit: () => void;
	onDelete: () => void;
	onClose: () => void;
}

/**
 * 渠道详情（只读）：配置表 + 发送测试。出站 webhook 型渠道没有入站绑定与
 * bot 会话（那两块是后续批次的入站能力），凭据不回显只看状态。
 */
export function ChannelDetailPanel({
	channel,
	type,
	status,
	onEdit,
	onDelete,
	onClose,
}: Props) {
	const { t } = useTranslation();
	const [testing, setTesting] = React.useState(false);

	const typeName = type?.display_name ?? channel.channel_type;
	const name = channel.name?.trim() || typeName;

	const bool = (v: boolean) =>
		v ? (
			<Check className="size-4 text-semantic-success" />
		) : (
			<Minus className="size-4 text-muted-foreground/40" />
		);
	const text = (v: React.ReactNode) => <span className="font-mono">{v}</span>;

	// Config rows: label + a value node, all one size.
	const configRows: { label: string; value: React.ReactNode }[] = [
		{ label: t('channel.create.channelType'), value: text(typeName) },
	];
	// Platform options（min_level 等）按类型 schema 展开，与新建表单同源。
	const cfgProps =
		(
			type?.config_schema as
				| { properties?: Record<string, Record<string, unknown>> }
				| undefined
		)?.properties ?? {};
	for (const [key, def] of Object.entries(cfgProps)) {
		const raw = channel.platform_config[key] ?? def.default;
		configRows.push({
			label: (def.title as string) || key,
			value: typeof raw === 'boolean' ? bool(raw) : text(String(raw ?? '')),
		});
	}

	const handleTest = async () => {
		if (testing) return;
		setTesting(true);
		try {
			const result = await channelApi.test(channel.id);
			if (result.ok) {
				toast.success(t('channel.test.success'));
			} else {
				toast.error(t('channel.test.failed'), {
					description: String(result.error ?? ''),
				});
			}
		} catch (e) {
			toast.error(t('channel.test.failed'), {
				description: e instanceof Error ? e.message : String(e),
			});
		} finally {
			setTesting(false);
		}
	};

	return (
		<div className="flex h-full flex-col overflow-hidden rounded-[22px] bg-card shadow-panel">
			<div className="flex items-start justify-between gap-3 px-5 pt-5 pb-4">
				<div className="flex min-w-0 items-center gap-3">
					<TypeAvatar type={type} className="size-10 rounded-lg" />
					<div className="min-w-0">
						<div className="truncate text-base font-semibold">{name}</div>
						<div className="mt-0.5 flex items-center gap-2">
							<ChannelStatusBadge enabled={channel.enabled} status={status} />
							<span className="font-mono text-[11px] text-muted-foreground">
								{channel.id.slice(0, 8)}
							</span>
						</div>
					</div>
				</div>
				<div className="flex items-center gap-1">
					<Button
						size="icon-sm"
						variant="ghost"
						onClick={onEdit}
						tooltip={t('common.edit')}
					>
						<Pencil className="size-3.5" />
					</Button>
					<Button
						size="icon-sm"
						variant="ghost"
						onClick={onClose}
						tooltip={t('common.close')}
					>
						<X className="size-3.5" />
					</Button>
				</div>
			</div>

			<div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 pb-5">
				{status?.last_error && (
					<ErrorBanner title={t('channel.test.failed')} description={status.last_error} />
				)}

				<section>
					<div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						{t('channel.detail.config')}
					</div>
					<p className="mt-1 mb-3 text-[11px] text-muted-foreground">
						{t('channel.detail.configDesc')}
					</p>
					<div className="overflow-hidden rounded-lg border">
						<Table>
							<TableHeader>
								<TableRow>
									<HeadCell>{t('channel.detail.configItem')}</HeadCell>
									<HeadCell>{t('channel.detail.configValue')}</HeadCell>
								</TableRow>
							</TableHeader>
							<TableBody>
								{configRows.map((row, i) => (
									<TableRow key={i}>
										<TableCell className="px-3 py-2 text-xs">
											{row.label}
										</TableCell>
										<TableCell className="px-3 py-2 text-xs">
											{row.value}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
				</section>
			</div>

			<div className="flex flex-col gap-1 px-5 pt-2 pb-5">
				<Button
					variant="secondary"
					className="w-full"
					onClick={handleTest}
					disabled={testing || !channel.enabled}
					title={channel.enabled ? undefined : t('channel.test.disabledHint')}
				>
					{testing ? (
						<Loader2 className="size-3.5 animate-spin" />
					) : (
						<SendHorizonal className="size-3.5" />
					)}
					{testing ? t('channel.test.sending') : t('channel.test.send')}
				</Button>
				<Button
					variant="ghost"
					className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive"
					onClick={onDelete}
				>
					<Trash2 className="size-3.5" />
					{t('channel.detail.deleteChannel')}
				</Button>
			</div>
		</div>
	);
}
