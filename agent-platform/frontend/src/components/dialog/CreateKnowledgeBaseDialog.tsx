import { CircleAlert, Loader2, PlusCircle } from 'lucide-react';
import { useEffect, useState } from 'react';

import type {
	CreateKnowledgeBaseRequest,
	ExternalProvider,
	KnowledgeBaseType,
} from '@/api';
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
import { cn } from '@/lib/utils';
import { useKnowledgeBases } from '@/hooks/useKnowledgeBases';
import { useEmbeddingModelCatalog } from '@/hooks/useEmbeddingModelCatalog';
import { KbTagPicker } from '@/components/knowledge/KbTagPicker';
import { useTranslation } from '@/i18n/useI18n.ts';

const TYPES: KnowledgeBaseType[] = ['rag', 'external', 'text'];
const PROVIDERS: ExternalProvider[] = ['ragflow', 'dify', 'bailian'];

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	onCreated?: (knowledgeBaseId: string) => void;
	/**
	 * 平台库模式：创建走 `/api/knowledge-bases/platform`（scope 固定
	 * PLATFORM，需 knowledge:manage）。缺省 = 个人库（登录即可）。
	 */
	platform?: boolean;
}

export function CreateKnowledgeBaseDialog({ open, onOpenChange, onCreated, platform }: Props) {
	const { t } = useTranslation();
	const { create, createPlatform } = useKnowledgeBases();
	// Embedding 模型（2026-09-20）：自由输入改为下拉，选项来自平台内建目录
	const { models: catalogModels, loading: catalogLoading } = useEmbeddingModelCatalog(open);

	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [type, setType] = useState<KnowledgeBaseType>('rag');

	// rag
	const [embeddingModel, setEmbeddingModel] = useState('text-embedding-3-small');

	// external
	const [provider, setProvider] = useState<ExternalProvider>('ragflow');
	const [endpoint, setEndpoint] = useState('');
	const [apiKey, setApiKey] = useState('');
	const [extra, setExtra] = useState('');

	// rag 分块参数
	const [chunkSize, setChunkSize] = useState('1000');
	const [chunkOverlap, setChunkOverlap] = useState('200');

	// 标签（2026-09-20）：chip 多选，create 全量替换挂载
	const [tagIds, setTagIds] = useState<string[]>([]);

	const [submitting, setSubmitting] = useState(false);
	const [errorKey, setErrorKey] = useState<string | null>(null);
	const [extraError, setExtraError] = useState<string | null>(null);

	useEffect(() => {
		if (!open) {
			setName('');
			setDescription('');
			setType('rag');
			setEmbeddingModel('text-embedding-3-small');
			setProvider('ragflow');
			setEndpoint('');
			setApiKey('');
			setExtra('');
			setChunkSize('1000');
			setChunkOverlap('200');
			setTagIds([]);
			setErrorKey(null);
			setExtraError(null);
			setSubmitting(false);
		}
	}, [open]);

	const handleSubmit = async () => {
		if (!name.trim()) {
			setErrorKey('dialog-knowledge-base-create.errors.nameRequired');
			return;
		}
		setErrorKey(null);
		setExtraError(null);

		const base: CreateKnowledgeBaseRequest = {
			name: name.trim(),
			description: description.trim() || undefined,
			type,
			tagIds,
		};

		let body: CreateKnowledgeBaseRequest;
		if (type === 'rag') {
			const size = Number.parseInt(chunkSize, 10);
			const overlap = Number.parseInt(chunkOverlap, 10);
			if (!Number.isFinite(size) || size <= 0) {
				setErrorKey('dialog-knowledge-base-create.errors.chunkInvalid');
				return;
			}
			if (!Number.isFinite(overlap) || overlap < 0 || overlap > size / 2) {
				setErrorKey('dialog-knowledge-base-create.errors.chunkInvalid');
				return;
			}
			body = {
				...base,
				embeddingModelConfig: {
					model: embeddingModel.trim() || 'text-embedding-3-small',
					dimensions: 1536,
					provider: 'openai-compatible',
				},
				chunkSize: size,
				chunkOverlap: overlap,
			};
		} else if (type === 'external') {
			if (!endpoint.trim()) {
				setErrorKey('dialog-knowledge-base-create.errors.endpointRequired');
				return;
			}
			if (!apiKey.trim()) {
				setErrorKey('dialog-knowledge-base-create.errors.apiKeyRequired');
				return;
			}
			let parsedExtra: Record<string, unknown> | undefined;
			if (extra.trim()) {
				try {
					parsedExtra = JSON.parse(extra) as Record<string, unknown>;
				} catch {
					setExtraError('dialog-knowledge-base-create.errors.extraInvalid');
					return;
				}
			}
			body = {
				...base,
				externalProvider: provider,
				externalEndpoint: endpoint.trim(),
				externalApiKey: apiKey.trim(),
				externalExtra: parsedExtra,
			};
		} else {
			body = { ...base };
		}

		setSubmitting(true);
		try {
			const id = platform ? await createPlatform(body) : await create(body);
			onCreated?.(id);
			onOpenChange(false);
		} catch {
			setErrorKey('dialog-knowledge-base-create.errors.createFailed');
		} finally {
			setSubmitting(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="!w-[540px] !max-w-[540px]">
				<DialogHeader>
					<DialogTitle>{t('dialog-knowledge-base-create.title')}</DialogTitle>
					<DialogDescription>
						{t('dialog-knowledge-base-create.description')}
					</DialogDescription>
				</DialogHeader>

				<FieldGroup>
					<Field>
						<FieldLabel>{t('dialog-knowledge-base-create.name.label')}</FieldLabel>
						<Input
							value={name}
							onChange={(e) => setName(e.target.value)}
							placeholder={t('dialog-knowledge-base-create.name.placeholder')}
							disabled={submitting}
						/>
					</Field>
					<Field>
						<FieldLabel>
							{t('dialog-knowledge-base-create.descriptionField.label')}
						</FieldLabel>
						<Textarea
							value={description}
							onChange={(e) => setDescription(e.target.value)}
							placeholder={t('dialog-knowledge-base-create.descriptionField.placeholder')}
							disabled={submitting}
							rows={3}
						/>
					</Field>

					<Field>
					<FieldLabel>
						{t('dialog-knowledge-base-create.type.label')}
					</FieldLabel>
					<div className="grid grid-cols-3 gap-2">
						{TYPES.map((tv) => (
							<button
								type="button"
								key={tv}
								disabled={submitting}
								onClick={() => setType(tv)}
								className={cn(
									'flex flex-col gap-y-1 rounded-lg border p-2.5 text-left transition-colors',
									type === tv
										? 'border-primary bg-primary/5'
										: 'border-border hover:border-ink-300',
								)}
							>
								<span className="text-[13px] font-medium text-foreground">
									{t(`dialog-knowledge-base-create.type.${tv}.title`)}
								</span>
								<span className="text-[11px] leading-tight text-muted-foreground">
									{t(`dialog-knowledge-base-create.type.${tv}.description`)}
								</span>
							</button>
						))}
					</div>
				</Field>

					<Field>
						<FieldLabel>标签</FieldLabel>
						<KbTagPicker value={tagIds} onChange={setTagIds} disabled={submitting} />
					</Field>

				{type === 'rag' && (
					<>
						<Field orientation="horizontal">
							<FieldLabel>
								{t('dialog-knowledge-base-create.embeddingModel.label')}
							</FieldLabel>
							<div className="flex flex-col gap-y-1">
								<Select
									value={embeddingModel || undefined}
									onValueChange={setEmbeddingModel}
									disabled={submitting || catalogLoading}
								>
									<SelectTrigger className="w-64">
										<SelectValue placeholder="text-embedding-3-small" />
									</SelectTrigger>
									<SelectContent>
										{catalogModels.map((m) => (
											<SelectItem key={m.name} value={m.name}>
												{m.label === m.name ? m.name : `${m.label}（${m.name}）`}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
								<p className="text-[11px] text-muted-foreground">
									{t('dialog-knowledge-base-create.embeddingModel.hint')}
								</p>
							</div>
						</Field>
						<Field orientation="horizontal">
							<FieldLabel>
								{t('dialog-knowledge-base-create.chunking.title')}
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
										{t('dialog-knowledge-base-create.chunking.chunkSize.suffix')}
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
										{t('dialog-knowledge-base-create.chunking.chunkOverlap.suffix')}
									</span>
								</div>
								<p className="text-[11px] text-muted-foreground">
									{t('dialog-knowledge-base-create.chunking.hint')}
								</p>
							</div>
						</Field>
					</>
				)}

					{type === 'external' && (
						<>
							<Field orientation="horizontal">
								<FieldLabel>
									{t('dialog-knowledge-base-create.external.provider.label')}
								</FieldLabel>
								<div className="flex gap-2">
									{PROVIDERS.map((pv) => (
										<Button
											type="button"
											key={pv}
											variant={provider === pv ? 'default' : 'outline'}
											size="sm"
											disabled={submitting}
											onClick={() => setProvider(pv)}
										>
											{pv}
										</Button>
									))}
								</div>
							</Field>
							<Field orientation="horizontal">
								<FieldLabel>
									{t('dialog-knowledge-base-create.external.endpoint.label')}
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
									{t('dialog-knowledge-base-create.external.apiKey.label')}
								</FieldLabel>
								<Input
									type="password"
									value={apiKey}
									onChange={(e) => setApiKey(e.target.value)}
									placeholder="••••••••"
									disabled={submitting}
								/>
							</Field>
							<Field orientation="horizontal">
								<FieldLabel>
									{t('dialog-knowledge-base-create.external.extra.label')}
								</FieldLabel>
								<FieldContent>
									<Textarea
										value={extra}
										onChange={(e) => setExtra(e.target.value)}
										placeholder={t(
											'dialog-knowledge-base-create.external.extra.placeholder',
										)}
										disabled={submitting}
										rows={3}
										className="font-mono text-xs"
									/>
									<p className="text-[11px] text-muted-foreground">
										{t('dialog-knowledge-base-create.external.extra.hint')}
									</p>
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
							<PlusCircle className="size-3.5" />
						)}
						{submitting ? t('common.creating') : t('common.create')}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
