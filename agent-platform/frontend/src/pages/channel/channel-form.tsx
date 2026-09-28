import type {
	ChannelRecord,
	ChannelTypeSchema,
	CreateChannelRequest,
	UpdateChannelRequest,
} from '@/api';
import {
	Field,
	FieldDescription,
	FieldGroup,
	FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/i18n/useI18n';
import * as React from 'react';

/**
 * 渠道表单（告警渠道轻量版）。
 *
 * <p>旧表单按「双向 bot 渠道」设计，强依赖模型选择（credential hub 的旧 A 路
 * 接口，Java 后端未提供）与入站绑定编辑器。本期渠道是出站 webhook 型告警
 * 渠道，没有模型/绑定概念——按类型元数据（credentials_schema / config_schema）
 * 动态渲染凭据与配置字段即可。</p>
 *
 * <p>字段标题优先走 i18n（{@code channel.fields.<key>.title}），缺 key 时回退到
 * 后端 schema 里的 {@code title}/{@code description}（中文），不发生「key 字面量
 * 上页面」。</p>
 */

export interface ChannelFormValue {
	channelType: string;
	name: string;
	credentials: Record<string, string>;
	platformConfig: Record<string, unknown>;
	/** 编辑态用户是否改动了凭据（改动才随 PATCH 提交整体覆盖）。 */
	credentialsDirty: boolean;
}

export function defaultChannelForm(channelType = ''): ChannelFormValue {
	return {
		channelType,
		name: '',
		credentials: {},
		platformConfig: {},
		credentialsDirty: false,
	};
}

export function channelFormFromRecord(record: ChannelRecord): ChannelFormValue {
	return {
		channelType: record.channel_type,
		name: record.name ?? '',
		credentials: {},
		platformConfig: record.platform_config ?? {},
		credentialsDirty: false,
	};
}

export function toCreateRequest(v: ChannelFormValue): CreateChannelRequest {
	return {
		channel_type: v.channelType,
		name: v.name.trim() || null,
		credentials: v.credentials,
		platform_config: v.platformConfig,
		routing: { bindings: [] },
		enabled: true,
	};
}

export function toUpdateRequest(v: ChannelFormValue): UpdateChannelRequest {
	const body: UpdateChannelRequest = {
		name: v.name.trim() || null,
		platform_config: v.platformConfig,
	};
	// 凭据仅在用户实际改动时提交（整体覆盖语义，不回显所以无法回填旧值）
	if (v.credentialsDirty && Object.keys(v.credentials).length > 0) {
		body.credentials = v.credentials;
	}
	return body;
}

interface Props {
	value: ChannelFormValue;
	onChange: (value: ChannelFormValue) => void;
	channelTypes: ChannelTypeSchema[];
	/** Create mode exposes type + credential fields; edit mode locks them. */
	mode: 'create' | 'edit';
}

export function ChannelForm({ value, onChange, channelTypes, mode }: Props) {
	const { t } = useTranslation();

	const set = <K extends keyof ChannelFormValue>(key: K, v: ChannelFormValue[K]) =>
		onChange({ ...value, [key]: v });

	const typeSchema = React.useMemo(
		() => channelTypes.find((ct) => ct.channel_type === value.channelType),
		[channelTypes, value.channelType],
	);

	const credentialFields = React.useMemo(() => {
		const schema = typeSchema?.credentials_schema as
			| { properties?: Record<string, Record<string, unknown>>; required?: string[] }
			| undefined;
		if (!schema?.properties) return [];
		const required = schema.required ?? [];
		return Object.entries(schema.properties).map(([key, def]) => ({
			key,
			title: t(`channel.fields.${key}.title`, {
				defaultValue: (def.title as string) || key,
			}),
			description:
				t(`channel.fields.${key}.description`, {
					defaultValue: (def.description as string) || '',
				}) || undefined,
			format: def.format as string | undefined,
			required: required.includes(key),
		}));
	}, [t, typeSchema]);

	const configFields = React.useMemo(() => {
		const schema = typeSchema?.config_schema as
			| { properties?: Record<string, Record<string, unknown>> }
			| undefined;
		if (!schema?.properties) return [];
		return Object.entries(schema.properties).map(([key, def]) => ({
			key,
			title: t(`channel.fields.${key}.title`, {
				defaultValue: (def.title as string) || key,
			}),
			description:
				t(`channel.fields.${key}.description`, {
					defaultValue: (def.description as string) || '',
				}) || undefined,
			type: def.type as string | undefined,
			default: def.default,
		}));
	}, [t, typeSchema]);

	return (
		<FieldGroup>
			{mode === 'edit' && (
				<Field orientation="horizontal">
					<FieldLabel>{t('channel.create.channelType')}</FieldLabel>
					<span className="text-sm">{typeSchema?.display_name ?? value.channelType}</span>
				</Field>
			)}

			{/* 纵向布局：弹窗窄，横向 label 列会被压成竖排文字 */}
			<Field>
				<FieldLabel>{t('channel.create.nameLabel')}</FieldLabel>
				<FieldDescription className="text-xs">
					{t('channel.create.nameDesc')}
				</FieldDescription>
				<Input
					className="text-sm"
					value={value.name}
					onChange={(e) => set('name', e.target.value)}
					placeholder={t('channel.create.namePlaceholder')}
				/>
			</Field>

			{credentialFields.map((field) => (
				<Field key={field.key}>
					<FieldLabel>
						{field.title}
						{field.required && ' *'}
					</FieldLabel>
					<Input
						className="text-sm"
						type={field.format === 'password' ? 'password' : 'text'}
						value={value.credentials[field.key] || ''}
						onChange={(e) =>
							set('credentials', {
								...value.credentials,
								[field.key]: e.target.value,
							})
						}
						placeholder={field.description || field.title}
					/>
					{field.description && mode === 'edit' && (
						<FieldDescription className="text-xs">
							{field.description}
						</FieldDescription>
					)}
				</Field>
			))}
			{mode === 'edit' && (
				<FieldDescription className="text-xs">
					{t('channel.edit.credentialsHint')}
				</FieldDescription>
			)}

			{configFields.map((field) => (
				<Field key={field.key}>
					<div className="flex flex-row items-center justify-between gap-4">
						<div className="flex flex-col gap-y-0.5">
							<FieldLabel>{field.title}</FieldLabel>
							{field.description && (
								<span className="text-xs text-muted-foreground">
									{field.description}
								</span>
							)}
						</div>
						<Input
							className="h-8 w-48 text-sm"
							value={String(
								value.platformConfig[field.key] ?? field.default ?? '',
							)}
							onChange={(e) =>
								set('platformConfig', {
									...value.platformConfig,
									[field.key]: e.target.value,
								})
							}
						/>
					</div>
				</Field>
			))}
		</FieldGroup>
	);
}

/** create 模式校验必填凭据是否齐全；edit 模式凭据可选（留空 = 不改）。 */
export function isChannelFormValid(
	v: ChannelFormValue,
	mode: 'create' | 'edit',
	channelTypes: ChannelTypeSchema[] = [],
): boolean {
	if (!v.name.trim()) return false;
	if (mode === 'create') {
		if (!v.channelType) return false;
		const schema = channelTypes.find((ct) => ct.channel_type === v.channelType)
			?.credentials_schema as
			| { properties?: Record<string, Record<string, unknown>>; required?: string[] }
			| undefined;
		const required = schema?.required ?? [];
		return required.every((key) => (v.credentials[key] ?? '').trim() !== '');
	}
	return true;
}
