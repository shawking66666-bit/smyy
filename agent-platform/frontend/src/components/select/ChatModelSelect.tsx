import { Check, ChevronDown, Sparkles, SquarePen } from 'lucide-react';
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

import type { ChatModelConfig, CredentialView, ModelCard } from '@/api';
import { Button } from '@/components/ui/button';
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAvailableModels } from '@/hooks/useAvailableModels';
import { useTranslation } from '@/i18n/useI18n.ts';
import { cn } from '@/lib/utils';

interface Props {
	value?: ChatModelConfig | null;
	/** 选择模型或清除（null = 智能体默认模型）。 */
	onChange: (value: ChatModelConfig | null) => void;
	className?: string;
}

/** 目录模型平铺项：模型所属凭证 + 供应商类型。 */
interface FlatModel {
	type: string;
	credential: CredentialView;
	model: ModelCard;
}

/** 供应商首字母小圆标（暂无品牌 logo 资源时的代位）。 */
function ProviderBadge({ type }: { type: string }) {
	return (
		<span className="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-ink-200 text-[9px] font-bold text-ink-600">
			{(type || '?').charAt(0).toUpperCase()}
		</span>
	);
}

/**
 * 对话页「选择模型」下拉（2026-09-19 需求，2026-09-20 按参考设计调整）：
 * - 平台共享凭证的目录模型平铺直选：供应商圆标 + 模型名，右侧标注凭证名，
 *   选中打勾；
 * - 「自定义模型」分区 = 个人凭证（/space/models「我的模型」，归属 USER）
 *   下的模型；底部「配置自定义模型」跳转该页添加/管理；
 * - 选中值随每个 run 的 forwardedProps 发给后端；不选 = 智能体默认模型
 *   （会话级，切会话/新建会话自动重置）。
 */
export function ChatModelSelect({ value, onChange, className }: Props) {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const { groups, loading, refetch } = useAvailableModels();

	const credName = (credential: CredentialView) =>
		(credential.data.name as string | undefined) || credential.id.slice(0, 8);

	// 按归属拆分：平台共享 → 主列表；个人凭证 → 「自定义模型」分区
	const { platformModels, customModels } = useMemo(() => {
		const platform: FlatModel[] = [];
		const custom: FlatModel[] = [];
		for (const [type, items] of Object.entries(groups)) {
			for (const { credential, models } of items) {
				const bucket = credential.scope === 'PLATFORM' ? platform : custom;
				for (const model of models) {
					bucket.push({ type, credential, model });
				}
			}
		}
		return { platformModels: platform, customModels: custom };
	}, [groups]);

	const hasOptions = platformModels.length + customModels.length > 0;
	const isSelected = (credentialId: string, model: string) =>
		value?.credential_id === credentialId && value?.model === model;

	const handleSelect = (type: string, credentialId: string, model: string) => {
		onChange({ type, credential_id: credentialId, model, parameters: {} });
	};

	const displayLabel = value?.model
		? value.model
		: loading
			? t('chat-model-select.loading')
			: t('chat-model-select.placeholder');

	/** 目录模型项：图标 + 名称 + 所属凭证 + 选中勾。 */
	const renderModel = ({ type, credential, model }: FlatModel) => (
		<DropdownMenuItem
			key={`${credential.id}:${model.name}`}
			onSelect={() => handleSelect(type, credential.id, model.name)}
		>
			<ProviderBadge type={type} />
			{/* min-w-0 + truncate：模型名过长时省略，把空间优先让给名称、两侧不被挤爆 */}
			<span className="min-w-0 flex-1 truncate" title={model.label || model.name}>
				{model.label || model.name}
			</span>
			{/* 凭证名列定宽（过长省略）：保证右列既对齐又不挤压模型名 */}
			<span
				className="max-w-28 shrink-0 truncate pl-3 text-xs text-muted-foreground"
				title={credName(credential)}
			>
				{credName(credential)}
			</span>
			{/* 常驻占位保证右列对齐：未选中时透明，避免 ml-auto 标签横向跳动 */}
			<Check
				className={cn(
					'size-3.5 shrink-0',
					isSelected(credential.id, model.name) ? 'text-emerald-600' : 'invisible',
				)}
			/>
		</DropdownMenuItem>
	);

	return (
		<DropdownMenu onOpenChange={(open) => open && void refetch()}>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					size="sm"
					title={t('chat-model-select.tooltip')}
					className={cn(
						'h-7 max-w-40 gap-1.5 rounded-full bg-ink-100 px-2.5 text-xs font-normal text-ink-500 hover:bg-ink-200 hover:text-ink-800',
						className,
					)}
				>
					<Sparkles className="size-3 shrink-0" />
					<span className="min-w-0 truncate">{displayLabel}</span>
					<ChevronDown className="size-3 shrink-0" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-80 max-h-80 overflow-y-auto">
				{!loading && !hasOptions ? (
					<div className="px-2 py-3 text-center text-sm text-muted-foreground">
						<p className="font-medium">{t('chat-model-select.empty.title')}</p>
						<p className="mt-1 text-xs">{t('chat-model-select.empty.description')}</p>
					</div>
				) : (
					<DropdownMenuGroup>{platformModels.map(renderModel)}</DropdownMenuGroup>
				)}

				{customModels.length > 0 && (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
							{t('chat-model-select.customSection')}
						</DropdownMenuLabel>
						<DropdownMenuGroup>{customModels.map(renderModel)}</DropdownMenuGroup>
					</>
				)}

				<DropdownMenuSeparator />
				{/* 添加/管理自定义模型 = 个人「我的模型」页（复用系统模型凭证页面，归属个人） */}
				<DropdownMenuItem onSelect={() => navigate('/space/models')}>
					<SquarePen className="size-3.5" />
					<span>{t('chat-model-select.configureCustom')}</span>
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
