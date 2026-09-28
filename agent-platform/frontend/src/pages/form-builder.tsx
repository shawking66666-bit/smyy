import { toast } from 'sonner';

import type { PlatformFormBlock } from '@/api/platform';
import { FormBuilder } from '@/components/form/FormBuilder';

// 示例：与真实表单等价的初始数据，证明构建器能吃真实结构。
// 文案采用通用占位，避免演示页直接出现业务词（如"偏好"）。
const SAMPLE: PlatformFormBlock = {
	id: 'form_demo',
	title: '示例表单',
	description: '演示用：多选、单选、下拉、数字、多行文本一站覆盖。',
	submitLabel: '提交',
	pages: [
		{
			key: 'p1',
			title: '第 1 页',
			items: [
				{
					key: 'topics',
					label: '题目 1（多选）',
					kind: 'checkbox-group',
					options: ['选项 A', '选项 B', '选项 C', '选项 D', '选项 E', '其他补充...'],
					required: true,
				},
				{
					key: 'choice',
					label: '题目 2（单选）',
					kind: 'radio-group',
					options: ['选项 A', '选项 B', '选项 C'],
					required: true,
				},
				{
					key: 'select',
					label: '题目 3（下拉）',
					kind: 'select',
					options: ['选项 A', '选项 B', '选项 C', '选项 D'],
					required: true,
				},
				{
					key: 'count',
					label: '题目 4（数字）',
					kind: 'number',
					min: 1,
					max: 99,
					step: 1,
					required: false,
				},
				{
					key: 'note',
					label: '题目 5（多行文本）',
					kind: 'textarea',
					maxLength: 280,
					required: false,
				},
			],
		},
	],
};

export default function FormBuilderPage() {
	return (
		<div className="flex h-screen flex-col bg-ink-050 dark:bg-ink-100">
			<div className="shrink-0 px-5 py-3">
				<h1 className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900 dark:text-ink-800">
					表单构建器（图形化）
				</h1>
				<p className="mt-0.5 text-xs text-muted-fg">
					左侧点组件即可添加，右侧切「预览」看真实效果、「JSON」看等价结构。产出为 PlatformFormBlock，可对接解耦后的运行时注入。
				</p>
			</div>
			<div className="min-h-0 flex-1 px-5 pb-5">
				<FormBuilder
					initialValue={SAMPLE}
					className="h-full"
					onSave={(block) => {
						console.log('form saved:', block);
						toast.success('已保存（demo：已打印到控制台）');
					}}
				/>
			</div>
		</div>
	);
}
