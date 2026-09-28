import { useEffect, useState } from 'react';

import { platformApi } from '@/api/platform';
import type { PlatformTag } from '@/api/platform';
import { cn } from '@/lib/utils';

/**
 * 知识库标签多选（2026-09-20 标签系统）：chip 点选，数据源 = 公开标签池
 * GET /api/tags（只回启用标签）。挂载语义由请求方决定（create/update 全量替换）。
 */
export function KbTagPicker({
	value,
	onChange,
	disabled,
}: {
	value: string[];
	onChange: (tagIds: string[]) => void;
	disabled?: boolean;
}) {
	const [tags, setTags] = useState<PlatformTag[]>([]);

	useEffect(() => {
		platformApi
			.listTags()
			.then(setTags)
			.catch(() => setTags([]));
	}, []);

	if (tags.length === 0) return null;

	const toggle = (id: string) =>
		onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

	return (
		<div className="flex flex-wrap gap-2">
			{tags.map((tag) => {
				const active = value.includes(tag.id);
				return (
					<button
						key={tag.id}
						type="button"
						disabled={disabled}
						onClick={() => toggle(tag.id)}
						className={cn(
							'inline-flex h-7 items-center rounded-full border px-3 text-xs transition-colors disabled:opacity-50',
							active
								? 'border-ink-800 bg-ink-800 text-white'
								: 'border-border bg-card text-ink-600 hover:border-ink-400 hover:text-ink-900',
						)}
						style={
							active && tag.color
								? { backgroundColor: tag.color, borderColor: tag.color, color: '#fff' }
								: undefined
						}
					>
						{tag.name}
					</button>
				);
			})}
		</div>
	);
}
