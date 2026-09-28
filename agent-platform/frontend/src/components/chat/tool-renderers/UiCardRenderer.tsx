import type { ToolCallBlock } from '@agentscope-ai/agentscope/message';
import type { ReactNode } from 'react';

import { toolArgClass, toolLabelClass } from './_shared';
import type { TFunction, ToolCallWithResult } from './types';

function parseInput(call: ToolCallBlock): Record<string, unknown> {
	try {
		return JSON.parse(call.input) as Record<string, unknown>;
	} catch {
		return {};
	}
}

function normalizeCardData(data: unknown): unknown {
	if (typeof data !== 'string') return data;
	try {
		return JSON.parse(data);
	} catch {
		return data;
	}
}

function CardBody({ data, kind }: { data: unknown; kind: string }) {
	if (
		kind === 'table' &&
		data &&
		typeof data === 'object' &&
		Array.isArray((data as Record<string, unknown>)['columns']) &&
		Array.isArray((data as Record<string, unknown>)['rows'])
	) {
		const columns = (data as Record<string, unknown>)['columns'] as unknown[];
		const rows = (data as Record<string, unknown>)['rows'] as unknown[][];
		return (
			<table className="w-full text-xs border-collapse">
				<thead>
					<tr>
						{columns.map((c, i) => (
							<th key={i} className="border px-2 py-1 text-left bg-ink-050 font-medium">
								{String(c)}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row, ri) => (
						<tr key={ri}>
							{row.map((cell, ci) => (
								<td key={ci} className="border px-2 py-1 align-top">
									{String(cell)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		);
	}
	if (kind === 'list' && Array.isArray(data)) {
		return (
			<ul className="list-disc pl-5 space-y-1 text-sm">
				{(data as unknown[]).map((item, i) => (
					<li key={i}>{String(item)}</li>
				))}
			</ul>
		);
	}
	if (kind === 'metrics' && Array.isArray(data)) {
		return (
			<div className="flex flex-wrap gap-3">
				{(data as unknown[]).map((item, i) => {
					const m = (item ?? {}) as Record<string, unknown>;
					return (
						<div key={i} className="rounded-lg bg-ink-050 px-4 py-2 text-center min-w-20">
							<div className="text-lg font-semibold">{String(m['value'] ?? '')}</div>
							<div className="text-xs text-muted-fg">{String(m['label'] ?? '')}</div>
						</div>
					);
				})}
			</div>
		);
	}
	return (
		<p className="text-sm whitespace-pre-wrap">
			{typeof data === 'string' ? data : JSON.stringify(data ?? {}, null, 2)}
		</p>
	);
}

/**
 * ui_card 渲染器：结构化内容卡片（text/table/metrics/list）。
 */
export const UiCardRenderer = {
	getDisplayName: (call: ToolCallBlock) => {
		const input = parseInput(call);
		return typeof input['title'] === 'string' ? String(input['title']) : '内容卡片';
	},

	renderHeader: (pair: ToolCallWithResult, _t: TFunction): ReactNode => (
		<>
			<span className={toolLabelClass}>内容卡片</span>
			<span className={toolArgClass}>{UiCardRenderer.getDisplayName(pair.call)}</span>
		</>
	),

	renderBody: (pair: ToolCallWithResult): ReactNode => {
		const input = parseInput(pair.call);
		return (
			<div className="border rounded-sm bg-background p-3 overflow-auto max-h-[320px]">
				<CardBody
					data={normalizeCardData(input['data'])}
					kind={typeof input['kind'] === 'string' ? String(input['kind']) : 'text'}
				/>
			</div>
		);
	},
};
