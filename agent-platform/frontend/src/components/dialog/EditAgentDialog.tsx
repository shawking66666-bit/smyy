import { CircleAlert, FileText, Loader2, Plus, Save, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type {
	AgentView,
	ContextConfig,
	FormTrigger,
	InviteConfig,
	ReActConfig,
} from '@/api';
import { FORM_TRIGGER_LABELS } from '@/api';
import type { PlatformFormBlock } from '@/api/platform';
import {
	AgentFormFields,
	defaultAgentFormValues,
	type AgentFormValues,
	type AgentSection,
} from '@/components/form/AgentFormFields';
import type { SchemaFormValue } from '@/components/form/SchemaForm';
import { FormBuilder } from '@/components/form/FormBuilder';
import { Alert, AlertDescription } from '@/components/ui/alert.tsx';
import { Button } from '@/components/ui/button';
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogDescription,
} from '@/components/ui/dialog';
import { useAgents } from '@/hooks/useAgents';
import { useAgentSchema } from '@/hooks/useAgentSchema';
import { formatApiErrorForAlert } from '@/lib/api-error';

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	agent: AgentView;
	onUpdated?: () => void;
}

const FORM_TRIGGER_VALUES: FormTrigger[] = [
	'disabled',
	'on_session_start',
	'on_round_start',
	'once',
];

export function EditAgentDialog({ open, onOpenChange, agent, onUpdated }: Props) {
	const { update } = useAgents();
	const { t } = useTranslation();
	const { schema } = useAgentSchema();
	const [submitting, setSubmitting] = useState(false);
	const [values, setValues] = useState<AgentFormValues | null>(null);
	const [errorMsg, setErrorMsg] = useState('');

	// 表单配置（仅存在于本会话的草稿态，关闭时清空）
	const [agentForm, setAgentForm] = useState<PlatformFormBlock | null>(null);
	const [formTrigger, setFormTrigger] = useState<FormTrigger>('disabled');
	const [builderOpen, setBuilderOpen] = useState(false);

	useEffect(() => {
		if (!open || !schema) {
			if (!open) {
				setValues(null);
				setErrorMsg('');
				setAgentForm(null);
				setFormTrigger('disabled');
				setBuilderOpen(false);
			}
			return;
		}
		// Start from schema defaults, then overlay the existing agent's data so
		// any unset fields fall back to defaults rather than empty.
		const base = defaultAgentFormValues(schema);
		const d = agent.data;
		setValues({
			identity: {
				...base.identity,
				name: d.name,
				system_prompt: d.system_prompt,
			},
			context_config: { ...base.context_config, ...(d.context_config ?? {}) },
			react_config: { ...base.react_config, ...(d.react_config ?? {}) },
			invite_config: { ...base.invite_config, ...(d.invite_config ?? {}) },
		});
		setAgentForm(d.form ?? null);
		setFormTrigger(d.formTrigger ?? (d.form ? 'on_session_start' : 'disabled'));
		setErrorMsg('');
	}, [open, schema, agent]);

	const handleChange = (section: AgentSection, key: string, value: SchemaFormValue) => {
		setErrorMsg('');
		setValues((prev) =>
			prev ? { ...prev, [section]: { ...prev[section], [key]: value } } : prev,
		);
	};

	/** 第一次创建表单时自动设为 on_session_start；之后由用户自由切换。 */
	const handleBuilderChange = (next: PlatformFormBlock | null) => {
		setAgentForm(next);
		if (next && formTrigger === 'disabled') {
			setFormTrigger('on_session_start');
		}
		if (!next) {
			setFormTrigger('disabled');
		}
		setErrorMsg('');
	};

	const formValid =
		!agentForm || (formTrigger !== 'disabled' && Boolean(agentForm.pages?.length));
	const formInconsistent =
		(agentForm && formTrigger === 'disabled') || (!agentForm && formTrigger !== 'disabled');
	const formItemCount =
		agentForm?.pages?.reduce(
			(n: number, p: { items?: unknown[] }) => n + (p.items?.length ?? 0),
			0,
		) ?? 0;
	const formPageCount = agentForm?.pages?.length ?? 0;

	const handleSubmit = async () => {
		if (!values) return;
		const name = (values.identity.name as string | undefined)?.trim();
		if (!name) return;
		if (!formValid) {
			setErrorMsg('表单配置不完整：选了触发时机但表单为空，或表单无页面/字段');
			return;
		}
		setErrorMsg('');
		setSubmitting(true);
		try {
			await update(
				agent.id,
				{
					name,
					system_prompt: values.identity.system_prompt as string | undefined,
					context_config: values.context_config as unknown as ContextConfig,
					react_config: values.react_config as unknown as ReActConfig,
					invite_config: values.invite_config as unknown as InviteConfig,
					form: agentForm,
					formTrigger: formTrigger,
				},
				{ silent: true },
			);
			onOpenChange(false);
			onUpdated?.();
		} catch (e) {
			setErrorMsg(formatApiErrorForAlert(e));
		} finally {
			setSubmitting(false);
		}
	};

	const nameValid = !!(values?.identity.name as string | undefined)?.trim();
	const canSubmit = nameValid && formValid && !submitting && !!schema && !!values;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="!w-[500px] !max-w-[500px]">
				<DialogHeader>
					<DialogTitle>{t('dialog-agent-edit.title')}</DialogTitle>
					<DialogDescription className="sr-only">
						{t('dialog-agent-edit.description')}
					</DialogDescription>
				</DialogHeader>
				<div className="no-scrollbar -mx-4 max-h-[75vh] space-y-5 overflow-y-auto px-4 pb-2">
					{schema && values ? (
						<AgentFormFields schema={schema} values={values} onChange={handleChange} />
					) : (
						<p className="text-muted-foreground text-sm">{t('common.loading')}</p>
					)}

					{/* 表单（form + formTrigger） */}
					<section className="space-y-3 rounded-lg border border-ink-200 p-4 dark:border-ink-700">
						<header className="space-y-0.5">
							<h3 className="flex items-center gap-1.5 text-sm font-semibold">
								<FileText className="size-3.5" />
								表单
							</h3>
							<p className="text-xs text-muted-foreground">
								进入会话 / 每轮开始 / 一次性 自动发起，由 Agent 收集用户输入。
							</p>
						</header>

						<div className="space-y-2">
							<label className="text-xs font-medium">触发时机</label>
							<select
								className="h-9 w-full rounded-sm border border-ink-200 bg-card px-2 text-[13px] dark:border-ink-700"
								value={formTrigger}
								disabled={!agentForm}
								onChange={(e) => setFormTrigger(e.target.value as FormTrigger)}
							>
								{FORM_TRIGGER_VALUES.map((v) => (
									<option key={v} value={v}>
										{FORM_TRIGGER_LABELS[v]}
									</option>
								))}
							</select>
							{!agentForm && (
								<p className="text-[11px] text-muted-foreground">
									请先创建表单才能设置触发时机
								</p>
							)}
						</div>

						{agentForm ? (
							<div className="space-y-2 rounded-md bg-ink-100/50 p-3 text-[13px] dark:bg-ink-800/30">
								<div className="font-medium">{agentForm.title || '（未命名表单）'}</div>
								{agentForm.description && (
									<div className="text-xs text-muted-foreground">
										{agentForm.description}
									</div>
								)}
								<div className="text-xs text-muted-foreground">
									{formPageCount} 页 · {formItemCount} 字段
								</div>
								<div className="flex flex-wrap gap-1.5 pt-1">
									<Button
										variant="outline"
										size="sm"
										onClick={() => setBuilderOpen(true)}
									>
										编辑表单
									</Button>
									<Button
										variant="ghost"
										size="sm"
										onClick={() => handleBuilderChange(null)}
									>
										<Trash2 className="size-3.5" />
										移除
									</Button>
								</div>
							</div>
						) : (
							<Button
								variant="outline"
								size="sm"
								className="w-full"
								onClick={() => {
									setAgentForm({
										id: crypto.randomUUID(),
										title: '',
										description: '',
										pages: [
											{
												key: 'p1',
												title: '',
												items: [],
											},
										],
									});
									setBuilderOpen(true);
								}}
							>
								<Plus className="size-3.5" />
								创建表单
							</Button>
						)}

						{formInconsistent && (
							<p className="text-[11px] text-semantic-warning">
								注意：触发时机与表单状态不一致，保存将被拒绝。
							</p>
						)}
					</section>
				</div>
				{errorMsg && (
					<Alert variant="destructive">
						<CircleAlert />
						<AlertDescription className="whitespace-pre-wrap">
							{errorMsg}
						</AlertDescription>
					</Alert>
				)}
				<DialogFooter>
					<Button
						variant="ghost"
						onClick={() => onOpenChange(false)}
						disabled={submitting}
					>
						<CircleAlert className="size-3.5" />
						{t('common.cancel')}
					</Button>
					<Button onClick={handleSubmit} disabled={!canSubmit}>
						{submitting ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<Save className="size-3.5" />
						)}
						{submitting ? t('common.saving') : t('common.save')}
					</Button>
				</DialogFooter>
			</DialogContent>

			{/* FormBuilder 全屏 Dialog */}
			<Dialog open={builderOpen} onOpenChange={setBuilderOpen}>
				<DialogContent
					className="!w-screen !max-w-none h-screen max-h-none rounded-none p-0"
					showCloseButton={false}
				>
					<div className="flex h-full flex-col">
						<header className="flex items-center justify-between border-b border-ink-200 px-4 py-2 dark:border-ink-700">
							<h2 className="text-sm font-semibold">表单编辑器</h2>
							<Button
								variant="ghost"
								size="icon-sm"
								title="关闭"
								aria-label="关闭"
								onClick={() => setBuilderOpen(false)}
							>
								<X className="size-4" />
							</Button>
						</header>
						<div className="flex-1 overflow-hidden">
							{agentForm && (
								<FormBuilder
									initialValue={agentForm}
									onChange={(next) => handleBuilderChange(next)}
								/>
							)}
						</div>
					</div>
				</DialogContent>
			</Dialog>
		</Dialog>
	);
}
