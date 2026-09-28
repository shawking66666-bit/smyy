/* @refresh reload */
import type { ToolCallBlock } from '@agentscope-ai/agentscope/message';
import { useState } from 'react';
import type { ReactNode } from 'react';

/* eslint-disable react-refresh/only-export-components */


import type { JSONSchema } from '@/api';
import { toolArgClass, toolLabelClass } from './_shared';
import type { TFunction, ToolCallWithResult } from './types';
import {
	defaultValuesFromSchema,
	SchemaForm,
	type SchemaFormValue,
} from '@/components/form/SchemaForm';
import { uiFormStore } from '@/hooks/usePlatformMessages';

function parseInput(call: ToolCallBlock): Record<string, unknown> {
	try {
		return JSON.parse(call.input) as Record<string, unknown>;
	} catch {
		return {};
	}
}

function formSchemaOf(call: ToolCallBlock): JSONSchema | undefined {
	const input = parseInput(call);
	const nested = input['schema'] as Record<string, unknown> | undefined;
	if (nested && nested['properties'] && typeof nested['properties'] === 'object') {
		return nested as unknown as JSONSchema;
	}
	return undefined;
}

/**
 * ui_form 渲染器：确认卡片中渲染真实 React 表单（SchemaForm），
 * 值写入 uiFormStore，提交时由适配层读取并回传 /hitl/resume。
 */
export const UiFormRenderer = {
	getDisplayName: (call: ToolCallBlock) => {
		const input = parseInput(call);
		return typeof input['title'] === 'string' ? String(input['title']) : '表单收集';
	},

	renderConfirmBody: (call: ToolCallBlock): ReactNode => {
		const schema = formSchemaOf(call);
		if (!schema) return <span className="break-all whitespace-pre-wrap">{call.input}</span>;
		const input = parseInput(call);
		const initial = (input['values'] as Record<string, unknown> | undefined) ?? {};
		const defaults = defaultValuesFromSchema(schema);
		return (
			<FormBody
				callId={call.id}
				schema={schema}
				initial={{ ...defaults, ...initial }}
			/>
		);
	},

	renderHeader: (pair: ToolCallWithResult, _t: TFunction): ReactNode => (
		<>
			<span className={toolLabelClass}>表单</span>
			<span className={toolArgClass}>{UiFormRenderer.getDisplayName(pair.call)}</span>
		</>
	),
};

function FormBody({
	callId,
	schema,
	initial,
}: {
	callId: string;
	schema: JSONSchema;
	initial: Record<string, unknown>;
}) {
	const [values, setValues] = useState<Record<string, SchemaFormValue>>(() =>
		Object.fromEntries(
			Object.entries(initial).filter(([, v]) => v != null),
		) as Record<string, SchemaFormValue>,
	);

	const change = (key: string, value: SchemaFormValue) => {
		const next = { ...values, [key]: value };
		setValues(next);
		uiFormStore.set(
			callId,
			Object.fromEntries(Object.entries(next).filter(([, v]) => v != null)),
		);
	};

	return (
		<SchemaForm
			schema={schema}
			values={values}
			onChange={change}
			idPrefix={`ui-form-${callId.slice(0, 6)}`}
		/>
	);
}
