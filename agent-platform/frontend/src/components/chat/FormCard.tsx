import { ChevronLeft, ChevronRight } from 'lucide-react';
import { RadioGroup as RadioGroupPrimitive } from 'radix-ui';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { PlatformFormBlock, PlatformFormItem } from '@/api/platform';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select';
import { Markdown } from '@/components/markdown';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from '@/i18n/useI18n';
import { cn } from '@/lib/utils';

/** Sentinel value for the "Other …" free-text fallback on `checkbox-group` / `radio-group`. */
const OTHER_VALUE = '__other__';

function isMacPlatform(): boolean {
	if (typeof navigator === 'undefined') return false;
	return /Mac|iPhone|iPad|iPod/.test(navigator.platform);
}

interface FormCardProps {
	form: PlatformFormBlock;
	/** Fired with the collected `key → value` map after validation passes. */
	onSubmit?: (values: Record<string, unknown>) => void | Promise<void>;
	/** Fired when the user dismisses the card (× button). */
	onCancel?: () => void;
	/** Disables the submit FAB + nav buttons while a submit is in flight. */
	submitting?: boolean;
	className?: string;
}

/** Loose value type — each item coerces to a narrower shape at submit time. */
type FormValue = string | string[] | number | null | undefined;

/** Flatten all items across pages in declaration order. */
function flatItems(form: PlatformFormBlock): PlatformFormItem[] {
	return (form.pages ?? []).flatMap((p) => p.items ?? []);
}

/**
 * Chat 内嵌表单卡片（FormCard）。
 *
 * 与 `ui_form`（SchemaForm 的 HITL 表单）不同：本组件是「产品级」交互，
 * 不嵌套在 ConfirmCard 里；可独立控制分页、关闭、计数 + 浮动提交。
 *
 * 七种 item kind：
 *   - `checkbox-group`  多选 + 计数
 *   - `radio-group`     单选
 *   - `select`          下拉
 *   - `text`            单行输入（含 minLength/maxLength/pattern）
 *   - `textarea`        多行输入
 *   - `number`          数字
 *   - `other-text`      选项末尾始终打开「其他…」文本
 */
export function FormCard({
	form,
	onSubmit,
	onCancel,
	submitting = false,
	className,
}: FormCardProps) {
	const { t } = useTranslation();
	const isMac = useMemo(() => isMacPlatform(), []);
	const items = useMemo(() => flatItems(form), [form]);

	const [values, setValues] = useState<Record<string, FormValue>>(() => {
		const out: Record<string, FormValue> = {};
		for (const item of items) {
			const init = form.initialValues?.[item.key];
			out[item.key] = init == null ? undefined : (init as FormValue);
		}
		return out;
	});

	const [invalid, setInvalid] = useState<Record<string, string | undefined>>({});

	// 分页模式：仅当 pages.length > 1 时显示 1/n + 上/下一步
	const [pageIndex, setPageIndex] = useState(0);
	const safePages = form.pages ?? [];
	const totalPages = safePages.length;
	const showPagination = totalPages > 1;
	const currentPage = safePages[pageIndex] ?? safePages[0];

	const setValue = useCallback((key: string, v: FormValue) => {
		setValues((prev) => ({ ...prev, [key]: v }));
		// 重新输入即清旧错误
		setInvalid((prev) => {
			if (!prev[key]) return prev;
			const next = { ...prev };
			delete next[key];
			return next;
		});
	}, []);

	const validateItem = useCallback(
		(item: PlatformFormItem, raw: FormValue): string | undefined => {
			if (!item.required) {
				// 即便非必填，空字符串 / 空数组也作为「未填」通过
				if (raw === undefined || raw === null) return undefined;
				if (typeof raw === 'string' && raw.trim() === '') return undefined;
				if (Array.isArray(raw) && raw.length === 0) return undefined;
			}
			switch (item.kind) {
				case 'text': {
					if (!item.required && raw === undefined) return undefined;
					const v = (typeof raw === 'string' ? raw : '').trim();
					if (item.required && v === '') return t('form.required');
					if (item.minLength != null && v.length < item.minLength)
						return t('form.text_min_length', { n: item.minLength });
					if (item.maxLength != null && v.length > item.maxLength)
						return t('form.text_max_length', { n: item.maxLength });
					if (item.pattern != null && v !== '') {
						try {
							if (!new RegExp(item.pattern).test(v)) return t('form.text_pattern');
						} catch {
							// 忽略非法的 pattern
						}
					}
					return undefined;
				}
				case 'number': {
					if (!item.required && raw == null) return undefined;
					const n = typeof raw === 'number' ? raw : Number(raw);
					if (item.required && Number.isNaN(n)) return t('form.required');
					if (!Number.isNaN(n)) {
						if (item.min != null && n < item.min) return t('form.number_min', { n: item.min });
						if (item.max != null && n > item.max) return t('form.number_max', { n: item.max });
					}
					return undefined;
				}
				case 'checkbox-group':
				case 'other-text': {
					if (item.required && (!Array.isArray(raw) || raw.length === 0))
						return t('form.required');
					if (item.kind === 'checkbox-group') {
						if (item.min != null && Array.isArray(raw) && raw.length < item.min)
							return t('form.check_min', { n: item.min });
						if (item.max != null && Array.isArray(raw) && raw.length > item.max)
							return t('form.check_max', { n: item.max });
					}
					return undefined;
				}
				case 'radio-group':
				case 'select': {
					if (item.required && (raw === undefined || raw === '' || raw === null))
						return t('form.required');
					return undefined;
				}
				default:
					return undefined;
			}
		},
		[t],
	);

	const validateAll = useCallback((): boolean => {
		const next: Record<string, string | undefined> = {};
		let ok = true;
		for (const item of items) {
			const err = validateItem(item, values[item.key]);
			if (err) {
				next[item.key] = err;
				ok = false;
			}
		}
		setInvalid(next);
		return ok;
	}, [items, values, validateItem]);

	const handleSubmit = useCallback(async () => {
		if (!validateAll()) return;
		if (submitting) return;
		const out: Record<string, unknown> = {};
		for (const item of items) {
			out[item.key] = coerceForSubmit(values[item.key]);
		}
		await onSubmit?.(out);
	}, [onSubmit, submitting, items, validateAll, values]);

	const canSubmit = useMemo(() => {
		return (
			!submitting &&
			items.every((it) => {
				const v = values[it.key];
				if (it.required) {
					if (v == null) return false;
					if (typeof v === 'string' && v.trim() === '') return false;
					if (Array.isArray(v) && v.length === 0) return false;
				}
				return true;
			})
		);
	}, [submitting, items, values]);

	const selectedCounts = useMemo(() => {
		const counts: Record<string, number> = {};
		for (const item of items) {
			if (item.kind === 'checkbox-group' || item.kind === 'other-text') {
				const v = values[item.key];
				counts[item.key] = Array.isArray(v) ? v.length : 0;
			}
		}
		return counts;
	}, [items, values]);

	const totalSelected = useMemo(
		() => Object.values(selectedCounts).reduce((a, b) => a + b, 0),
		[selectedCounts],
	);

	const handlePrev = () => setPageIndex((i) => Math.max(0, i - 1));
	const handleNext = () => {
		// 进入下一页前先校验当前页
		const pageItemErrs: Record<string, string | undefined> = {};
		for (const item of currentPage?.items ?? []) {
			const e = validateItem(item, values[item.key]);
			if (e) pageItemErrs[item.key] = e;
		}
		setInvalid((prev) => ({ ...prev, ...pageItemErrs }));
		if (Object.values(pageItemErrs).some(Boolean)) return;
		setPageIndex((i) => Math.min(totalPages - 1, i + 1));
	};

	const isLastPage = pageIndex === totalPages - 1;

	// 全局快捷键：
	//   - Esc 关闭表单（聚焦在 textarea 时也允许，因为 textarea 无 Esc 默认行为）
	//   - Cmd/Ctrl + Enter 触发提交（包含在 textarea 中：textarea 内单独 Enter 是换行，
	//     Cmd+Enter 是行业惯例的提交动作）
	useEffect(() => {
		if (!form) return;
		const handler = (e: KeyboardEvent) => {
			const isMod = isMac ? e.metaKey : e.ctrlKey;
			if (e.key === 'Escape' && !submitting) {
				e.preventDefault();
				onCancel?.();
				return;
			}
			if (e.key === 'Enter' && isMod && !submitting) {
				e.preventDefault();
				void handleSubmit();
			}
		};
		window.addEventListener('keydown', handler);
		return () => window.removeEventListener('keydown', handler);
	}, [isMac, submitting, handleSubmit, onCancel, form]);

	return (
		<section
			className={cn(
				// max-h + flex flex-col 让长表单在视口内有限高度；
				// 其余空间让 items 区域内部滚动（FormQuestion 列表容器），
				// 避免单页卡片无限增长把 footer 与提交按钮挤出视口。
				'relative flex max-h-[min(72rem,calc(100dvh-12rem))] flex-col rounded-2xl border border-border-subtle bg-card text-card-foreground shadow-2',
				className,
			)}
			aria-labelledby={`form-${form.id}-title`}
		>
			<header className="flex shrink-0 items-start gap-3 rounded-t-2xl border-b border-border-subtle bg-card px-5 py-3.5">
				<h2
					id={`form-${form.id}-title`}
					className="flex-1 text-[15px] font-semibold tracking-[-0.01em] text-ink-900 dark:text-ink-800"
				>
					{form.title}
				</h2>
				{showPagination && (
					<div
						className="flex items-center gap-1 text-xs text-muted-fg font-mono tabular-nums"
						aria-label={t('form.pagination_aria')}
					>
						<button
							type="button"
							className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle bg-card text-ink-700 transition-shadow hover:shadow-1 disabled:cursor-not-allowed disabled:opacity-40"
							onClick={handlePrev}
							disabled={pageIndex === 0}
							aria-label={t('form.prev')}
						>
							<ChevronLeft className="size-3.5" />
						</button>
						<span className="px-1">
							{pageIndex + 1} / {totalPages}
						</span>
						<button
							type="button"
							className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle bg-card text-ink-700 transition-shadow hover:shadow-1 disabled:cursor-not-allowed disabled:opacity-40"
							onClick={() => setPageIndex((i) => Math.min(totalPages - 1, i + 1))}
							disabled={isLastPage}
							aria-label={t('form.next')}
						>
							<ChevronRight className="size-3.5" />
						</button>
					</div>
				)}
			</header>

			<div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
				{form.description && (
					// 模型习惯把概要写进 description（表格 / 加粗 / 标题都有），按纯文本渲染会
					// 整段露出 markdown 源码（2026-09-11 闸门2 实测：表格挤成一行）。这里用与
					// 助手正文同一个渲染器，并允许表格横向滚动（卡片宽度有限）。
					<div className="mb-4 text-sm leading-relaxed text-muted-fg">
						<Markdown className="overflow-x-auto">{form.description}</Markdown>
					</div>
				)}
				<div className="flex flex-col gap-4 pr-2">
					{(currentPage?.items ?? []).map((item) => (
						<FormQuestion
							key={item.key}
							item={item}
							value={values[item.key]}
							onChange={(v) => setValue(item.key, v)}
							error={invalid[item.key]}
							count={selectedCounts[item.key] ?? 0}
						/>
					))}
				</div>
			</div>

			<footer className="flex shrink-0 items-center justify-between gap-3 rounded-b-2xl border-t border-border-subtle bg-card px-5 py-3 text-xs text-muted-fg">
				<div className="flex items-center gap-2">
					{totalSelected > 0 && (
						<span className="tabular-nums">
							{t('form.selected_count', { n: totalSelected })}
						</span>
					)}
					<button
						type="button"
						className="rounded px-1.5 py-0.5 text-ink-600 transition-colors hover:bg-ink-100 hover:text-ink-900 dark:hover:bg-ink-200 dark:hover:text-ink-900"
						onClick={() => {
							const next: Record<string, FormValue> = { ...values };
							for (const item of items) {
								next[item.key] = undefined;
							}
							setValues(next);
							setInvalid({});
						}}
					>
						{t('form.clear')}
					</button>
				</div>
				<div className="flex items-center gap-2">
					{showPagination ? (
						<>
							<Button
								type="button"
								variant="outline"
								size="sm"
								onClick={handlePrev}
								disabled={pageIndex === 0}
							>
								{t('form.prev')}
							</Button>
							{isLastPage ? (
								<Button
									type="button"
									variant="default"
									size="sm"
									onClick={handleSubmit}
									disabled={!canSubmit}
								>
									{submitting && <Spinner className="size-3.5" />}
									{form.submitLabel ?? t('form.submit')}
								</Button>
							) : (
								<Button type="button" variant="default" size="sm" onClick={handleNext}>
									{t('form.next')}
								</Button>
							)}
						</>
					) : (
						<>
							{form.closeable !== false && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={onCancel}
									disabled={submitting}
								>
									{t('form.cancel')}
								</Button>
							)}
							<Button
								type="button"
								variant="default"
								size="sm"
								onClick={handleSubmit}
								disabled={!canSubmit}
							>
								{submitting && <Spinner className="size-3.5" />}
								{form.submitLabel ?? t('form.submit')}
								{!submitting && (
									<span className="ml-1.5 text-[10px] opacity-65 tabular-nums">
										{isMac ? '⌘ ↵' : 'Ctrl ↵'}
									</span>
								)}
							</Button>
						</>
					)}
				</div>
			</footer>
		</section>
	);
}

/* ============================================================
   FormQuestion：根据 item.kind 派发到不同控件
   ============================================================ */
function FormQuestion({
	item,
	value,
	onChange,
	error,
	count,
}: {
	item: PlatformFormItem;
	value: FormValue;
	onChange: (v: FormValue) => void;
	error?: string;
	count: number;
}) {
	const { t } = useTranslation();
	const label = (
		<FieldLabel className="text-[13px] font-medium text-ink-800 dark:text-ink-700">
			{item.label}
			{item.required && <span className="ml-0.5 text-destructive">*</span>}
		</FieldLabel>
	);

	return (
		<Field>
			{label}
			<FormItemInput
				item={item}
				value={value}
				onChange={onChange}
				count={count}
				t={t}
			/>
			{error && (
				<p role="alert" className="mt-1 text-xs text-destructive">
					{error}
				</p>
			)}
		</Field>
	);
}

/* ============================================================
   FormItemInput：按 kind 分派控件
   ============================================================ */
function FormItemInput({
	item,
	value,
	onChange,
	count,
	t,
}: {
	item: PlatformFormItem;
	value: FormValue;
	onChange: (v: FormValue) => void;
	count: number;
	t: (k: string, opts?: Record<string, unknown>) => string;
}) {
	switch (item.kind) {
		case 'checkbox-group': {
			const arr = Array.isArray(value) ? (value as string[]) : [];
			const otherSelected = arr.includes(OTHER_VALUE);
			const toggle = (opt: string, checked: boolean) => {
				const next = new Set(arr);
				if (checked) next.add(opt);
				else next.delete(opt);
				onChange(Array.from(next));
			};
			const lastIndex = item.options.length - 1;
			return (
				<div className="flex flex-col gap-1.5">
					{item.options.map((opt, i) => (
						<FormOptionRow
							key={opt}
							label={opt}
							checked={arr.includes(opt)}
							onToggle={(c) => toggle(opt, c)}
							hint={i === lastIndex && count > 0 ? t('form.selected_count', { n: count }) : undefined}
						/>
					))}
					<div
						role="button"
						tabIndex={0}
						onClick={() => toggle(OTHER_VALUE, !otherSelected)}
						onKeyDown={(e) => {
							if (e.key === ' ' || e.key === 'Enter') {
								e.preventDefault();
								toggle(OTHER_VALUE, !otherSelected);
							}
						}}
						className={cn(
							'flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border-subtle bg-ink-050 px-3 text-sm text-ink-800 transition-colors hover:bg-ink-100 dark:bg-ink-100 dark:hover:bg-ink-200 dark:text-ink-700',
							otherSelected &&
								'border-ink-700 bg-ink-100 font-medium text-ink-900 shadow-1 dark:border-ink-300 dark:bg-ink-200 dark:text-ink-800',
						)}
					>
						<Checkbox
							checked={otherSelected}
							onCheckedChange={(c) => toggle(OTHER_VALUE, !!c)}
							onClick={(e) => e.stopPropagation()}
							aria-label={t('form.other_aria')}
						/>
						<span className="truncate">{t('form.other')}</span>
					</div>
				</div>
			);
		}
		case 'radio-group': {
			const cur = typeof value === 'string' ? value : '';
			return (
				<RadioGroupPrimitive.Root
					value={cur || undefined}
					onValueChange={(v) => onChange(v as FormValue)}
					className="flex flex-col gap-1.5"
				>
					{item.options.map((opt) => (
						<div
							key={opt}
							role="button"
							tabIndex={0}
							onClick={() => onChange(opt)}
							onKeyDown={(e) => {
								if (e.key === ' ' || e.key === 'Enter') {
									e.preventDefault();
									onChange(opt);
								}
							}}
							className={cn(
								'flex h-9 cursor-pointer items-center gap-2 rounded-md border border-transparent bg-ink-050 px-3 text-sm text-ink-800 transition-colors hover:bg-ink-100 dark:bg-ink-100 dark:hover:bg-ink-200 dark:text-ink-700',
								cur === opt &&
									'border-ink-700 bg-ink-100 font-medium text-ink-900 shadow-1 dark:border-ink-300 dark:bg-ink-200 dark:text-ink-800',
							)}
						>
							<RadioGroupPrimitive.Item
								value={opt}
								onClick={(e) => e.stopPropagation()}
								className={cn(
									'size-4 shrink-0 rounded-full border-[1.5px] border-ink-300 bg-card outline-none transition-colors',
									'data-[state=checked]:border-ink-900',
									'focus-visible:ring-2 focus-visible:ring-accent/40',
								)}
								aria-label={opt}
							>
								<RadioGroupPrimitive.Indicator className="flex h-full w-full items-center justify-center after:block after:size-2 after:r-rounded-full after:bg-ink-900 after:content-['']" />
							</RadioGroupPrimitive.Item>
							<span className="truncate">{opt}</span>
						</div>
					))}
					<label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed border-border-subtle bg-ink-050 px-3 text-sm text-ink-800 transition-colors hover:bg-ink-100 dark:bg-ink-100 dark:hover:bg-ink-200 dark:text-ink-700">
						<RadioGroupPrimitive.Item
							value={OTHER_VALUE}
							className={cn(
								'size-4 shrink-0 rounded-full border-[1.5px] border-ink-300 bg-card outline-none transition-colors',
								'data-[state=checked]:border-ink-900',
								'focus-visible:ring-2 focus-visible:ring-accent/40',
							)}
							aria-label={t('form.other_aria')}
						>
							<RadioGroupPrimitive.Indicator className="flex h-full w-full items-center justify-center after:block after:size-2 after:rounded-full after:bg-ink-900 after:content-['']" />
						</RadioGroupPrimitive.Item>
						<span className="truncate">{t('form.other')}</span>
					</label>
				</RadioGroupPrimitive.Root>
			);
		}
		case 'select': {
			const cur = typeof value === 'string' ? value : '';
			return (
				<Select value={cur || undefined} onValueChange={(v) => onChange(v as FormValue)}>
					<SelectTrigger className="h-9 w-full">
						<SelectValue placeholder={item.placeholder ?? t('form.select_placeholder')} />
					</SelectTrigger>
					<SelectContent>
						{item.options.map((opt) => (
							<SelectItem key={opt} value={opt}>
								{opt}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			);
		}
		case 'text': {
			const cur = typeof value === 'string' ? value : '';
			return (
				<Input
					className="h-9"
					value={cur}
					placeholder={item.placeholder}
					maxLength={item.maxLength}
					onChange={(e) => onChange(e.target.value)}
				/>
			);
		}
		case 'textarea': {
			const cur = typeof value === 'string' ? value : '';
			return (
				<Textarea
					rows={3}
					value={cur}
					placeholder={item.placeholder}
					maxLength={item.maxLength}
					onChange={(e) => onChange(e.target.value)}
				/>
			);
		}
		case 'number': {
			const cur =
				typeof value === 'number'
					? String(value)
					: value == null
						? ''
						: String(value);
			return (
				<Input
					className="h-9"
					type="number"
					inputMode="numeric"
					value={cur}
					min={item.min}
					max={item.max}
					step={item.step}
					onChange={(e) => {
						const raw = e.target.value;
						onChange(raw === '' ? undefined : (Number(raw) as FormValue));
					}}
				/>
			);
		}
		case 'other-text': {
			const arr = Array.isArray(value) ? (value as string[]) : [];
			const otherSelected = arr.includes(OTHER_VALUE);
			const freeText = arr.find((v) => !item.options.includes(v) && v !== OTHER_VALUE) ?? '';
			const updateFreeText = (next: string) => {
				const set = new Set(arr);
				const old = arr.find((v) => !item.options.includes(v) && v !== OTHER_VALUE);
				if (old) set.delete(old);
				if (next) set.add(next);
				onChange(Array.from(set));
			};
			return (
				<div className="flex flex-col gap-1.5">
					{item.options.map((opt) => (
						<FormOptionRow
							key={opt}
							label={opt}
							checked={arr.includes(opt)}
							onToggle={(c) => {
								const set = new Set(arr);
								if (c) set.add(opt);
								else set.delete(opt);
								onChange(Array.from(set));
							}}
						/>
					))}
					<div className="flex h-9 items-center gap-2 rounded-md border border-dashed border-border-subtle bg-ink-050 px-3 dark:bg-ink-100">
						<Checkbox
							checked={otherSelected}
							onCheckedChange={(c) => {
								const set = new Set(arr);
								if (c) set.add(OTHER_VALUE);
								else set.delete(OTHER_VALUE);
								onChange(Array.from(set));
							}}
							aria-label={t('form.other_aria')}
						/>
						<span className="text-sm text-ink-800 dark:text-ink-700">{t('form.other')}</span>
						<Input
							className="h-7 flex-1 border-transparent bg-card text-sm"
							disabled={!otherSelected}
							placeholder={t('form.other_placeholder')}
							value={freeText}
							onChange={(e) => updateFreeText(e.target.value)}
						/>
					</div>
				</div>
			);
		}
		default:
			return null;
	}
}

/* ============================================================
   FormOptionRow：复选项块（带右对齐的计数提示）
   ============================================================ */
function FormOptionRow({
	label,
	checked,
	onToggle,
	hint,
}: {
	label: string;
	checked: boolean;
	onToggle: (checked: boolean) => void;
	hint?: string;
}) {
	// 注：之前用 <label> 包裹 <Checkbox> 会触发事件冒泡（Radix 的 Checkbox 本身是个
	// <button>，点 checkbox 同时冒泡到父 label 又触发一次 onToggle / onCheckedChange），
	// 改成 <div> + onClick 全行可点，checkbox 的 onClick 拦截冒泡避免双触发。
	return (
		<div
			role="button"
			tabIndex={0}
			onClick={() => onToggle(!checked)}
			onKeyDown={(e) => {
				if (e.key === ' ' || e.key === 'Enter') {
					e.preventDefault();
					onToggle(!checked);
				}
			}}
			className={cn(
				'flex h-9 cursor-pointer items-center gap-2 rounded-md border border-transparent bg-ink-050 px-3 text-sm text-ink-800 transition-colors hover:bg-ink-100 dark:bg-ink-100 dark:hover:bg-ink-200 dark:text-ink-700',
				checked &&
					'border-ink-700 bg-ink-100 font-medium text-ink-900 shadow-1 dark:border-ink-300 dark:bg-ink-200 dark:text-ink-800',
			)}
		>
			<Checkbox
				checked={checked}
				onCheckedChange={(c) => onToggle(!!c)}
				onClick={(e) => e.stopPropagation()}
				aria-label={label}
			/>
			<span className="flex-1 truncate">{label}</span>
			{hint && <span className="text-xs tabular-nums text-muted-fg">{hint}</span>}
		</div>
	);
}

/* ============================================================
   工具函数
   ============================================================ */
function coerceForSubmit(v: FormValue): unknown {
	if (v == null) return v;
	if (Array.isArray(v)) return v;
	return v;
}