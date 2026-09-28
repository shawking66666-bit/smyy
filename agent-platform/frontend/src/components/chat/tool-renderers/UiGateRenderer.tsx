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

/** 专用审批闸门渲染器：复用 FormCard，但在工具行明确标识为审批。 */
export const UiGateRenderer = {
	getDisplayName: (call: ToolCallBlock): string => {
		const input = parseInput(call);
		return typeof input.title === 'string' ? input.title : '人工审批闸门';
	},

	renderConfirmBody: (call: ToolCallBlock): ReactNode => {
		void call;
		return <div className="text-sm text-ink-500">等待主编提交通过/不通过决定…</div>;
	},

	renderHeader: (pair: ToolCallWithResult, t: TFunction): ReactNode => {
		void t;
		return (
			<>
			<span className={toolLabelClass}>审批闸门</span>
			<span className={toolArgClass}>{UiGateRenderer.getDisplayName(pair.call)}</span>
			</>
		);
	},

	renderBody: (pair: ToolCallWithResult, t: TFunction): ReactNode => {
		void pair;
		void t;
		return null;
	},
};
