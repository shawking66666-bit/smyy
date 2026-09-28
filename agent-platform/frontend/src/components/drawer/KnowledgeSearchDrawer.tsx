import { FileCode2, FlaskConical, Loader2, Search, SearchX } from 'lucide-react';
import { useState } from 'react';

import type { SearchResult } from '@/api';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Label } from '@/components/ui/label.tsx';
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from '@/components/ui/sheet.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { useKnowledgeBases } from '@/hooks/useKnowledgeBases';
import { useTranslation } from '@/i18n/useI18n.ts';
import { cn } from '@/lib/utils';

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	knowledgeBaseId: string;
	knowledgeBaseName: string;
}

/**
 * Right-side drawer for ad-hoc retrieval testing on a knowledge base.
 * Renders differently by KB type: vector hits (rag / external) show a
 * similarity score bar + source, while text hits show a `file:line` location.
 */
export function KnowledgeSearchDrawer({
	open,
	onOpenChange,
	knowledgeBaseId,
	knowledgeBaseName,
}: Props) {
	const { t } = useTranslation();
	const { search } = useKnowledgeBases();
	const [query, setQuery] = useState('');
	const [topK, setTopK] = useState(5);
	const [loading, setLoading] = useState(false);
	const [results, setResults] = useState<SearchResult[] | null>(null);
	const [resultType, setResultType] = useState<'rag' | 'external' | 'text' | null>(null);
	const [error, setError] = useState<string | null>(null);

	const handleSearch = async () => {
		const trimmed = query.trim();
		if (!trimmed) return;
		setLoading(true);
		setError(null);
		try {
			const res = await search(knowledgeBaseId, {
				query: trimmed,
				topK,
			});
			setResults(res.results);
			setResultType(res.type);
		} catch (e) {
			setError((e as Error).message || String(e));
			setResults(null);
		} finally {
			setLoading(false);
		}
	};

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent className="flex w-full flex-col gap-0 p-0 sm:!max-w-[520px]">
				{/* ── Header ───────────────────────────────────────── */}
				<SheetHeader className="gap-y-1 border-b border-border px-5 py-5">
					<SheetTitle className="flex items-center gap-x-2.5">
						<span className="grid size-8 place-items-center rounded-[10px] bg-primary/10 text-primary">
							<FlaskConical className="size-4" />
						</span>
						{t('knowledge.test.title')}
					</SheetTitle>
					<SheetDescription className="truncate pl-[42px]">
						{t('knowledge.test.description', { name: knowledgeBaseName })}
					</SheetDescription>
				</SheetHeader>

				{/* ── Query bar ────────────────────────────────────── */}
				<div className="flex shrink-0 flex-col gap-y-3 border-b border-border px-5 py-4">
					<div className="flex flex-col gap-y-1.5">
						<Label htmlFor="kb-test-query" className="text-xs text-muted-foreground">
							{t('knowledge.test.queryLabel')}
						</Label>
						<Textarea
							id="kb-test-query"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder={t('knowledge.test.queryPlaceholder')}
							rows={3}
							disabled={loading}
							onKeyDown={(e) => {
								if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
									e.preventDefault();
									void handleSearch();
								}
							}}
						/>
					</div>
					<div className="flex items-center gap-x-3">
						<div className="flex items-center gap-x-2">
							<Label
								htmlFor="kb-test-topk"
								className="text-xs whitespace-nowrap text-muted-foreground"
							>
								{t('knowledge.test.topKLabel')}
							</Label>
							<Input
								id="kb-test-topk"
								type="number"
								min={1}
								max={50}
								value={topK}
								onChange={(e) =>
									setTopK(Math.max(1, Math.min(50, Number(e.target.value) || 1)))
								}
								className="h-8 w-16 text-sm"
								disabled={loading}
							/>
						</div>
						<Button
							className="ml-auto"
							size="sm"
							onClick={handleSearch}
							disabled={loading || !query.trim()}
						>
							{loading ? (
								<Loader2 className="size-3.5 animate-spin" />
							) : (
								<Search className="size-3.5" />
							)}
							{t('knowledge.test.searchButton')}
						</Button>
					</div>
					{error && <p className="text-semantic-error text-sm">{error}</p>}
				</div>

				{/* ── Results ──────────────────────────────────────── */}
				<div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
					{results === null ? null : results.length === 0 ? (
						<div className="flex flex-col items-center gap-2 py-14 text-center">
							<SearchX className="size-5 text-muted-foreground" />
							<p className="text-sm font-medium">{t('knowledge.test.emptyTitle')}</p>
							<p className="text-xs text-muted-foreground">
								{t('knowledge.test.emptyDescription')}
							</p>
						</div>
					) : (
						<div className="flex flex-col gap-y-2.5">
							{results.map((hit, idx) => (
								<ResultCard
									key={`${resultType}-${hit.documentId ?? hit.file}-${idx}`}
									hit={hit}
									index={idx}
									isText={resultType === 'text'}
								/>
							))}
						</div>
					)}
				</div>
			</SheetContent>
		</Sheet>
	);
}

function ResultCard({
	hit,
	index,
	isText,
}: {
	hit: SearchResult;
	index: number;
	isText: boolean;
}) {
	const { t } = useTranslation();

	if (isText) {
		return (
			<div className="bg-card flex flex-col gap-y-2 rounded-[8px] px-3.5 py-3 shadow-1">
				<div className="flex items-center gap-x-2">
					<span className="grid size-5 shrink-0 place-items-center rounded-md bg-surface-muted font-mono text-[10px] font-semibold text-ink-500">
						{index + 1}
					</span>
					<Badge variant="outline" className="gap-1 font-mono">
						<FileCode2 className="size-3" />
						{hit.file}:{hit.line}
					</Badge>
				</div>
				<p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words text-ink-900">
					{hit.content}
				</p>
				{hit.context && hit.context.length > 0 && (
					<div className="bg-canvas flex flex-col gap-y-0.5 rounded-md px-2.5 py-2">
						<span className="text-[11px] text-muted-foreground">
							{t('knowledge.test.contextLabel')}
						</span>
						{hit.context.map((line, i) => (
							<p
								key={i}
								className="font-mono text-[11px] whitespace-pre-wrap text-muted-foreground"
							>
								{line}
							</p>
						))}
					</div>
				)}
			</div>
		);
	}

	// Vector hit — visualize the similarity score as a proportional bar
	// so the ranking is readable at a glance instead of four decimals.
	const score = Math.max(0, Math.min(1, hit.score));
	const scorePct = Math.round(score * 100);
	const scoreTone =
		score >= 0.75
			? 'bg-semantic-success'
			: score >= 0.45
				? 'bg-semantic-warning'
				: 'bg-ink-300';
	const docId = hit.documentId ?? '';
	const shortDoc = docId.length > 10 ? `${docId.slice(0, 10)}…` : docId;

	return (
		<div className="bg-card flex flex-col gap-y-2 rounded-[8px] px-3.5 py-3 shadow-1">
			<div className="flex items-center gap-x-2">
				<span className="grid size-5 shrink-0 place-items-center rounded-md bg-surface-muted font-mono text-[10px] font-semibold text-ink-500">
					{index + 1}
				</span>
				<div className="bg-muted relative h-[5px] min-w-0 flex-1 overflow-hidden rounded-full">
					<div
						className={cn('h-full rounded-full transition-all duration-300', scoreTone)}
						style={{ width: `${scorePct}%` }}
					/>
				</div>
				<span className="shrink-0 font-mono text-[11px] text-ink-600">
					{hit.score.toFixed(4)}
				</span>
				<span
					className="shrink-0 truncate font-mono text-[11px] text-muted-foreground"
					title={docId}
				>
					{shortDoc}
				</span>
			</div>
			<p className="text-[13px] leading-relaxed whitespace-pre-wrap break-words text-ink-900">
				{hit.content}
			</p>
			{hit.chunkIndex > 0 && (
				<div className="text-xs text-muted-foreground">
					{t('knowledge.test.chunkPosition', {
						index: hit.chunkIndex,
						total: hit.chunkIndex,
					})}
				</div>
			)}
		</div>
	);
}
