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

/**
 * ui_form_advanced 渲染器：表单通过 formSlot (FormCard) 单独渲染，
 * 工具调用行仅显示简要信息，不展示原始 JSON。
 */
export const UiFormAdvancedRenderer = {
	getDisplayName: (call: ToolCallBlock): string => {
		const input = parseInput(call);
		return typeof input['title'] === 'string' ? String(input['title']) : '高级表单';
	},

	// 即使被误判为普通确认（metadata.toolName 缺失时），也不显示原始 JSON。
	renderConfirmBody: (_call: ToolCallBlock): ReactNode => (
		<div className="text-sm text-ink-500">表单等待用户填写…</div>
	),

	renderHeader: (pair: ToolCallWithResult, _t: TFunction): ReactNode => (
		<>
			<span className={toolLabelClass}>表单</span>
			<span className={toolArgClass}>{UiFormAdvancedRenderer.getDisplayName(pair.call)}</span>
		</>
	),

	// 表单已通过 formSlot 渲染，此处不显示额外内容
	renderBody: (_pair: ToolCallWithResult, _t: TFunction): ReactNode => null,
};
