import { CheckCircle, CircleAlert, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import type { KnowledgeBaseView, UpdateKnowledgeBaseRequest } from '@/api';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog.tsx';
import { Field, FieldContent, FieldGroup, FieldLabel } from '@/components/ui/field.tsx';
import { Input } from '@/components/ui/input.tsx';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { useKnowledgeBases } from '@/hooks/useKnowledgeBases';
import { useEmbeddingModelCatalog } from '@/hooks/useEmbeddingModelCatalog';
import { KbTagPicker } from '@/components/knowledge/KbTagPicker';
import { useTranslation } from '@/i18n/useI18n.ts';

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	knowledgeBase: KnowledgeBaseView | null;
	onUpdated?: (view: KnowledgeBaseView) => void;
}

export function EditKnowledgeBaseDialog({ open, onOpenChange, knowledgeBase, onUpdated }: Props) {
	const { t } = useTranslation();
	const { update } = useKnowledgeBases();
	// Embedding 模型（2026-09-20）：自由输入改为下拉，选项来自平台内建目录
	const isRag = knowledgeBase?.type === 'rag';
	const { models: catalogModels, loading: catalogLoading } = useEmbeddingModelCatalog(
		open && isRag,
	);
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [embeddingModel, setEmbeddingModel] = useState('');
	const [endpoint, setEndpoint] = useState('');
	const [apiKey, setApiKey] = useState('');
	const [extra, setExtra] = useState('');
	const [chunkSize, setChunkSize] = useState('1000');
	const [chunkOverlap, setChunkOverlap] = useState('200');
	// 标签（2026-09-20）：chip 多选，update 全量替换挂载
	const [tagIds, setTagIds] = useState<string[]>([]);
	const [submitting, setSubmitting] = useState(false);
	const [errorKey, setErrorKey] = useState<string | null>(null);
	const [extraError, setExtraError] = useState<string | null>(null);

	// 当前值不在目录里（历史自填模型）时补一个选项，避免打开弹窗即悄悄改值
	const embeddingOptions = useMemo(() => {
		if (!embeddingModel || catalogModels.some((m) => m.name === embeddingModel)) {
			return catalogModels;
		}
		return [
			{
				type: 'embedding_model',
				name: embeddingModel,
				label: embeddingModel,
				status: 'active',
				input_types: ['text'],
				output_types: ['application/x-embedding'],
				context_size: null,
				dimensions: 1536,
				supported_dimensions: null,
				parameter_schema: {},
				parameter_overrides: {},
			} as const,
			...catalogModels,
		];
	}, [catalogModels, embeddingModel]);

	useEffect(() => {
		if (open && knowledgeBase) {
			setName(knowledgeBase.name);
			setDescription(knowledgeBase.description ?? '');
			const cfg = knowledgeBase.embeddingModelConfig as
				| { model?: string }
				| null
				| undefined;
			setEmbeddingModel(cfg?.model ?? '');
			setEndpoint(knowledgeBase.externalEndpoint ?? '');
			setApiKey('');
			setExtra('');
			setChunkSize(String(knowledgeBase.chunkSize ?? 1000));
			setChunkOverlap(String(knowledgeBase.chunkOverlap ?? 200));
			setTagIds((knowledgeBase.tags ?? []).map((tg) => tg.id));
			setErrorKey(null);
			setExtraError(null);
			setSubmitting(false);
		}
	}, [open, knowledgeBase]);

	const handleSubmit = async () => {
		if (!knowledgeBase) return;
		const trimmedName = name.trim();
		if (!trimmedName) {
			setErrorKey('dialog-knowledge-base-edit.errors.nameRequired');
			return;
		}
		setErrorKey(null);
		setExtraError(null);

		const body: UpdateKnowledgeBaseRequest = {
			name: trimmedName,
			description: description.trim() || undefined,
			tagIds,
		};

		if (knowledgeBase.type === 'rag') {
			const size = Number.parseInt(chunkSize, 10);
			const overlap = Number.parseInt(chunkOverlap, 10);
			if (!Number.isFinite(size) || size <= 0) {
				setErrorKey('dialog-knowledge-base-edit.errors.chunkInvalid');
				return;
			}
			if (!Number.isFinite(overlap) || overlap < 0 || overlap > size / 2) {
				setErrorKey('dialog-knowledge-base-edit.errors.chunkInvalid');
				return;
			}
			body.embeddingModelConfig = {
				model: embeddingModel.trim() || 'text-embedding-3-small',
				dimensions: 1536,
				provider: 'openai-compatible',
			};
			body.chunkSize = size;
			body.chunkOverlap = overlap;
		} else if (knowledgeBase.type === 'external') {
			body.externalEndpoint = endpoint.trim() || undefined;
			if (apiKey.trim()) body.externalApiKey = apiKey.trim();
			if (extra.trim()) {
				try {
					body.externalExtra = JSON.parse(extra) as Record<string, unknown>;
				} catch {
					setExtraError('dialog-knowledge-base-edit.errors.extraInvalid');
					return;
				}
			}
		}

		setSubmitting(true);
		try {
			const view = await update(knowledgeBase.id, body);
			onUpdated?.(view);
			onOpenChange(false);
		} catch {
			setErrorKey('dialog-knowledge-base-edit.errors.updateFailed');
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="!w-[540px] !max-w-[540px]">
				<DialogHeader>
					<DialogTitle>{t('dialog-knowledge-base-edit.title')}</DialogTitle>
					<DialogDescription>
						{t('dialog-knowledge-base-edit.description')}
					</DialogDescription>
				</DialogHeader>
				<FieldGroup>
					<Field orientation="horizontal">
						<FieldLabel>{t('dialog-knowledge-base-edit.type.label')}</FieldLabel>
						<Badge variant="secondary" className="capitalize">
							{knowledgeBase?.type}
						</Badge>
					</Field>
					<Field>
						<FieldLabel>{t('dialog-knowledge-base-edit.name.label')}</FieldLabel>
						<Input
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={t('dialog-knowledge-base-edit.name.placeholder')}
							disabled={submitting}
						/>
					</Field>
					<Field>
						<FieldLabel>
							{t('dialog-knowledge-base-edit.descriptionField.label')}
						</FieldLabel>
						<Textarea
							value={description}
							onChange={(e) => setDescription(e.target.value)}
							placeholder={t('dialog-knowledge-base-edit.descriptionField.placeholder')}
							disabled={submitting}
							rows={3}
						/>
					</Field>

					<Field>
						<FieldLabel>标签</FieldLabel>
						<KbTagPicker value={tagIds} onChange={setTagIds} disabled={submitting} />
					</Field>

					{knowledgeBase?.type === 'rag' && (
						<>
						<Field orientation="horizontal">
							<FieldLabel>
								{t('dialog-knowledge-base-edit.embeddingModel.label')}
							</FieldLabel>
							<Select
								value={embeddingModel || undefined}
								onValueChange={setEmbeddingModel}
								disabled={submitting || catalogLoading}
							>
								<SelectTrigger className="w-64">
									<SelectValue placeholder="text-embedding-3-small" />
								</SelectTrigger>
								<SelectContent>
									{embeddingOptions.map((m) => (
										<SelectItem key={m.name} value={m.name}>
											{m.label === m.name ? m.name : `${m.label}（${m.name}）`}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</Field>
							<Field orientation="horizontal">
								<FieldLabel>
									{t('dialog-knowledge-base-edit.chunking.title')}
								</FieldLabel>
								<div className="flex flex-col gap-y-1">
									<div className="flex items-center gap-2">
										<Input
											type="number"
											min={1}
											value={chunkSize}
											onChange={(e) => setChunkSize(e.target.value)}
											placeholder="1000"
											disabled={submitting}
											className="w-28"
										/>
										<span className="text-[11px] text-muted-foreground">
											{t('dialog-knowledge-base-edit.chunking.chunkSize.suffix')}
										</span>
										<Input
											type="number"
											min={0}
											value={chunkOverlap}
											onChange={(e) => setChunkOverlap(e.target.value)}
											placeholder="200"
											disabled={submitting}
											className="w-28"
										/>
										<span className="text-[11px] text-muted-foreground">
											{t('dialog-knowledge-base-edit.chunking.chunkOverlap.suffix')}
										</span>
									</div>
									<p className="text-[11px] text-muted-foreground">
										{t('dialog-knowledge-base-edit.chunking.hint')}
									</p>
								</div>
							</Field>
						</>
					)}

					{knowledgeBase?.type === 'external' && (
						<>
							<Field orientation="horizontal">
								<FieldLabel>
									{t('dialog-knowledge-base-edit.external.endpoint.label')}
								</FieldLabel>
								<Input
									value={endpoint}
									onChange={(e) => setEndpoint(e.target.value)}
									placeholder="https://..."
									disabled={submitting}
								/>
							</Field>
							<Field orientation="horizontal">
								<FieldLabel>
									{t('dialog-knowledge-base-edit.external.apiKey.label')}
								</FieldLabel>
								<div className="flex flex-col gap-y-1">
									<Input
										type="password"
										value={apiKey}
										onChange={(e) => setApiKey(e.target.value)}
										placeholder="••••••••"
										disabled={submitting}
									/>
									<p className="text-[11px] text-muted-foreground">
										{t('dialog-knowledge-base-edit.external.apiKey.hint')}
									</p>
								</div>
							</Field>
							<Field orientation="horizontal">
								<FieldLabel>
									{t('dialog-knowledge-base-edit.external.extra.label')}
								</FieldLabel>
								<FieldContent>
									<Textarea
										value={extra}
										onChange={(e) => setExtra(e.target.value)}
										placeholder={'{\n  "dataset_id": "..."\n}'}
										disabled={submitting}
										rows={3}
										className="font-mono text-xs"
									/>
								</FieldContent>
							</Field>
						</>
					)}

					{(errorKey || extraError) && (
						<p className="text-destructive text-sm">
							{t((extraError ?? errorKey) as string)}
						</p>
					)}
				</FieldGroup>
				<DialogFooter>
					<Button
						variant="ghost"
						onClick={() => onOpenChange(false)}
						disabled={submitting}
					>
						<CircleAlert className="size-3.5" />
						{t('common.cancel')}
					</Button>
					<Button onClick={handleSubmit} disabled={submitting}>
						{submitting ? (
							<Loader2 className="size-3.5 animate-spin" />
						) : (
							<CheckCircle className="size-3.5" />
						)}
						{submitting ? t('common.saving') : t('common.save')}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
