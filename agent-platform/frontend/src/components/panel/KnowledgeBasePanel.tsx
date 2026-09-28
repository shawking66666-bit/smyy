import { FileX, Search, SearchX } from 'lucide-react';
import { useMemo, useState } from 'react';

import type {
	KnowledgeBaseType,
	KnowledgeBaseView,
	SessionKnowledgeConfig,
} from '@/api';
import { PanelEmpty } from '@/components/panel/PanelEmpty';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

interface KnowledgeBasePanelProps {
	/** The user's knowledge bases. */
	knowledgeBases: KnowledgeBaseView[];
	/** Whether the KB list is still loading. */
	loading?: boolean;
	/**
	 * Current attachment for this session. `null` means no KBs attached
	 * and the panel renders with an empty selection.
	 */
	value: SessionKnowledgeConfig | null;
	/**
	 * Persist a new attachment to the session. The owner is responsible
	 * for awaiting the backend round-trip and refreshing session state.
	 * Pass `null` to detach every KB.
	 */
	onChange: (next: SessionKnowledgeConfig | null) => void;
	/** Disable the entire panel — e.g. when no session is selected. */
	disabled?: boolean;
}

/** Type visual language — mirrors the knowledge module's TYPE_META. */
const TYPE_META: Record<KnowledgeBaseType, { kind: string; tile: string }> = {
	rag: { kind: 'RAG', tile: 'bg-primary/10 text-primary' },
	external: { kind: 'EXT', tile: 'bg-semantic-info/10 text-semantic-info' },
	text: { kind: 'TXT', tile: 'bg-ink-100 text-ink-600' },
};

/**
 * Pure content body for the Knowledge Base dock panel: a search box and
 * a selectable row list of the user's KBs, aligned with the knowledge
 * module's visual language (type tile + row card + selected tint).
 *
 * The whole row is the hit target — the checkbox at the end is only a
 * visual state mirror (`pointer-events-none`), so there is one source
 * of truth for the toggle.
 */
export function KnowledgeBasePanel({
	knowledgeBases,
	loading = false,
	value,
	onChange,
	disabled = false,
}: KnowledgeBasePanelProps) {
	const { t } = useTranslation();
	const [search, setSearch] = useState('');

	const selectedIds = useMemo(() => new Set(value?.knowledge_base_ids ?? []), [value]);

	const filtered = useMemo(() => {
		const q = search.trim().toLowerCase();
		if (!q) return knowledgeBases;
		return knowledgeBases.filter((kb) => kb.name.toLowerCase().includes(q));
	}, [knowledgeBases, search]);

	const toggleKb = (kbId: string, checked: boolean) => {
		const next = new Set(selectedIds);
		if (checked) next.add(kbId);
		else next.delete(kbId);
		const ids = Array.from(next);
		if (ids.length === 0) {
			onChange(null);
			return;
		}
		onChange({
			knowledge_base_ids: ids,
			parameters: value?.parameters ?? {},
		});
	};

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-y-3 px-4 pb-4">
			{/* ── Search ──────────────────────────────────────────── */}
			<div className="relative">
				<Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
				<Input
					placeholder={t('panel.knowledge.searchPlaceholder')}
					value={search}
					onChange={(e) => setSearch(e.target.value)}
					disabled={disabled}
					className="h-9 pl-8 text-sm"
				/>
			</div>

			{/* ── Selection summary ───────────────────────────────── */}
			<div className="flex h-5 shrink-0 items-center justify-between">
				<span className="font-mono text-[11px] text-text-data">
					{t('panel.knowledge.selectedCount', { count: selectedIds.size })}
				</span>
				{selectedIds.size > 0 && !disabled && (
					<button
						type="button"
						onClick={() => onChange(null)}
						className="cursor-pointer text-[11px] text-muted-foreground transition-colors hover:text-foreground"
					>
						{t('panel.knowledge.clearSelection')}
					</button>
				)}
			</div>

			{/* ── Row list ────────────────────────────────────────── */}
			<div className="flex min-h-0 flex-1 flex-col gap-y-2 overflow-y-auto">
				{loading ? (
					<div className="flex flex-1 items-center justify-center gap-2">
						<Spinner className="size-4" />
						<p className="text-muted-foreground text-sm">{t('panel.loading')}</p>
					</div>
				) : filtered.length === 0 ? (
					<PanelEmpty
						icon={search ? SearchX : FileX}
						title={
							search ? t('panel.search.emptyTitle') : t('panel.knowledge.emptyTitle')
						}
						description={
							search
								? t('panel.search.emptyDescription', { query: search })
								: t('panel.knowledge.emptyDescription')
						}
					/>
				) : (
					filtered.map((kb) => {
						const isSelected = selectedIds.has(kb.id);
						const meta = TYPE_META[kb.type];
						const embeddingModel =
							kb.type === 'rag' && kb.embeddingModelConfig
								? String(kb.embeddingModelConfig.model ?? '')
								: '';
						const embeddingDims =
							kb.type === 'rag' && kb.embeddingModelConfig
								? String(kb.embeddingModelConfig.dimensions ?? '')
								: '';
						return (
							<button
								key={kb.id}
								type="button"
								role="checkbox"
								aria-checked={isSelected}
								disabled={disabled}
								onClick={() => toggleKb(kb.id, !isSelected)}
								className={cn(
									'grid w-full cursor-pointer grid-cols-[34px_1fr_auto] items-center gap-3 rounded-[8px] border bg-card px-3 py-2.5 text-left transition-[border-color,box-shadow,transform] duration-150 ease-out-quart focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
									isSelected
										? 'border-primary bg-primary/5 shadow-1'
										: 'border-border hover:-translate-y-px hover:border-ink-300 hover:shadow-1',
									disabled && 'cursor-not-allowed opacity-60 hover:translate-y-0 hover:shadow-none',
								)}
							>
								<div
									className={cn(
										'grid size-[34px] shrink-0 place-items-center rounded-[6px] font-mono text-[9px] font-semibold tracking-tight',
										meta.tile,
									)}
									aria-hidden
								>
									{meta.kind}
								</div>
								<div className="min-w-0">
									<div className="truncate text-[13.5px] font-medium tracking-[-0.005em] text-ink-900">
										{kb.name}
									</div>
									{kb.description ? (
										<div className="truncate text-[11.5px] text-muted-foreground">
											{kb.description}
										</div>
									) : null}
									{embeddingModel && (
										<div className="mt-0.5 truncate font-mono text-[10.5px] text-text-data">
											{embeddingModel}
											{embeddingDims && (
												<span className="text-ink-300"> · {embeddingDims}d</span>
											)}
										</div>
									)}
								</div>
								{/* Visual mirror only — the row itself is the hit target. */}
								<Checkbox
									checked={isSelected}
									className="pointer-events-none"
									aria-hidden
									tabIndex={-1}
								/>
							</button>
						);
					})
				)}
			</div>
		</div>
	);
}
