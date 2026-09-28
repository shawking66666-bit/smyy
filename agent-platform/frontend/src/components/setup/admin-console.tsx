import { useState, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

export interface MgmtNavItem {
	id: string;
	label: string;
	count?: number;
	icon?: ReactNode;
	/** 渲染为「+ 新增」项（添加提供商区） */
	add?: boolean;
}

/**
 * AdminLayout — 管理界面双栏外壳（对齐原型 III）。
 *
 * 左：分组列表（ink-050 底 + inset shadow-1）；右：详情面板（白底 shadow-2）。
 * 响应式：≤760px 折叠为单栏。
 */
export function AdminLayout({
	sideTitle = '已配置',
	items,
	activeId,
	onSelect,
	addTitle = '添加提供商',
	addItems,
	children,
	className,
}: {
	sideTitle?: string;
	items: MgmtNavItem[];
	activeId?: string;
	onSelect?: (id: string) => void;
	addTitle?: string;
	addItems?: MgmtNavItem[];
	children?: ReactNode;
	className?: string;
}) {
	return (
		<div className={cn('grid grid-cols-1 gap-3 md:grid-cols-[220px_1fr] md:min-h-[420px]', className)}>
			<aside className="rounded-[12px] bg-ink-050 p-3 shadow-[inset_0_0_0_1px_rgba(34,42,53,0.06)]">
				<h4 className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
					{sideTitle}
				</h4>
				{items.map((it) => (
					<button
						key={it.id}
						type="button"
						onClick={() => onSelect?.(it.id)}
						className={cn(
							'mb-0.5 flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] text-ink-600 transition-colors duration-150 ease-out-quart hover:bg-ink-100 hover:text-ink-800',
							it.id === activeId && 'bg-card font-medium text-ink-900 shadow-1',
						)}
					>
						{it.icon ?? <span className="size-3.5" />}
						<span className="truncate">{it.label}</span>
						{it.count !== undefined && (
							<span className="ml-auto font-mono text-[10px] text-muted-foreground">{it.count}</span>
						)}
					</button>
				))}
				{addItems && addItems.length > 0 && (
					<>
						<h4 className="px-2 pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
							{addTitle}
						</h4>
						{addItems.map((it) => (
							<button
								key={it.id}
								type="button"
								onClick={() => onSelect?.(it.id)}
								className="mb-0.5 flex w-full items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] text-ink-600 transition-colors duration-150 ease-out-quart hover:bg-ink-100 hover:text-ink-800"
							>
								<span className={cn('text-[15px] leading-none', it.add && 'text-muted-foreground')}>
									{it.add ? '+' : ''}
								</span>
								<span className="truncate">{it.label}</span>
							</button>
						))}
					</>
				)}
			</aside>
			<section className="overflow-hidden rounded-[12px] bg-card p-5 shadow-2">{children}</section>
		</div>
	);
}

export interface CredentialField {
	label: string;
	value: string;
	/** API KEY 类字段默认遮罩（首 4 + 中间 8 圆点 + 末 4） */
	masked?: boolean;
}

/**
 * CredentialPanel — 凭据详情行（对齐原型 III）。
 *
 * 密钥值默认遮罩，点击眼睛图标临时显示。遮罩格式：首 4 + 中间 8 圆点 + 末 4。
 */
export function CredentialPanel({ fields, className }: { fields: CredentialField[]; className?: string }) {
	return (
		<div className={cn('mb-5', className)}>
			{fields.map((f) => (
				<CredRow key={f.label} field={f} />
			))}
		</div>
	);
}

function maskValue(v: string) {
	if (v.length <= 8) return '•'.repeat(8);
	return `${v.slice(0, 4)}${'•'.repeat(8)}${v.slice(-4)}`;
}

function CredRow({ field }: { field: CredentialField }) {
	const [revealed, setRevealed] = useState(false);
	const masked = field.masked && !revealed;
	return (
		<div className="grid grid-cols-[120px_1fr] items-center gap-4 border-b border-ink-100 py-2.5 last:border-b-0">
			<span className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
				{field.label}
			</span>
			<span className="flex items-center gap-1.5 font-mono text-[13px] text-ink-800">
				{masked ? maskValue(field.value) : field.value}
				{field.masked && (
					<button
						type="button"
						onClick={() => setRevealed((r) => !r)}
						aria-label={revealed ? '隐藏密钥' : '显示密钥'}
						className="grid size-5 place-items-center rounded-[4px] bg-ink-100 text-muted-foreground transition-colors duration-150 ease-out-quart hover:text-ink-800"
					>
						{revealed ? <EyeOffIcon /> : <EyeIcon />}
					</button>
				)}
			</span>
		</div>
	);
}

export interface ModelRow {
	name: string;
	tag?: string;
	context: string;
	maxOutput: string;
	input: string;
	output: string;
}

/**
 * ModelTable — 紧凑模型表格（对齐原型 III）。
 *
 * 表头 mono 10px 大写 ink-400；行 hover 加浅灰底（ink-050）；首列墨字加粗。
 */
export function ModelTable({ rows, className }: { rows: ModelRow[]; className?: string }) {
	return (
		<div className={cn('overflow-hidden rounded-[8px] border border-ink-100', className)}>
			<table className="w-full border-collapse text-[12px]">
				<thead>
					<tr>
						{['模型', '上下文', '最大输出', '输入', '输出'].map((h) => (
							<th
								key={h}
								className="border-b border-ink-200 bg-ink-050 px-3 py-2 text-left font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground"
							>
								{h}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((r) => (
						<tr key={r.name} className="transition-colors duration-150 ease-out-quart hover:bg-ink-050">
							<td className="border-b border-ink-100 px-3 py-2.5 font-medium text-ink-800">
								{r.name}
								{r.tag && (
									<span className="ml-1.5 rounded-full bg-ink-100 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.06em] text-ink-500">
										{r.tag}
									</span>
								)}
							</td>
							<td className="border-b border-ink-100 px-3 py-2.5 font-mono text-[11px] text-ink-600">
								{r.context}
							</td>
							<td className="border-b border-ink-100 px-3 py-2.5 font-mono text-[11px] text-ink-600">
								{r.maxOutput}
							</td>
							<td className="border-b border-ink-100 px-3 py-2.5 font-mono text-[11px] text-ink-600">
								{r.input}
							</td>
							<td className="border-b border-ink-100 px-3 py-2.5 font-mono text-[11px] text-ink-600">
								{r.output}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function EyeIcon() {
	return (
		<svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth={1.8}>
			<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
			<circle cx="12" cy="12" r="3" />
		</svg>
	);
}

function EyeOffIcon() {
	return (
		<svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor" strokeWidth={1.8}>
			<path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
			<path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 7 10 7a9.12 9.12 0 0 0 5.39-1.61" />
			<path d="M14.12 14.12A3 3 0 1 1 9.88 9.88" />
			<path d="M2 2l20 20" />
		</svg>
	);
}
