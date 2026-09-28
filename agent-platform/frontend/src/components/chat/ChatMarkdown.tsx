import { useMemo } from 'react';
import type { ComponentProps, ReactNode } from 'react';

import { Markdown } from '@/components/markdown';
import { useArtifactLink } from '@/components/chat/artifact-link';
import { ARTIFACT_LINK_SCHEME, linkifyArtifactPaths } from '@/components/chat/artifact-path';

type MarkdownProps = ComponentProps<typeof Markdown>;
type MarkdownComponents = NonNullable<MarkdownProps['components']>;

/**
 * 会话正文的 markdown 渲染器：在通用 `Markdown` 之上加一层产物路径联动。
 *
 * - 自动识别：把正文里能对应到真实产物的路径（含模型习惯写的绝对路径）改写成
 *   `artifact:` 链接；识别不了的原样保留，不做误导性链接。
 * - 约定式链接：模型直接写 `[名称](artifact:相对路径)` 同样生效。
 * 两者共用一个 `a` 覆盖：命中产物协议就渲染成按钮，点击在右侧产物面板打开。
 */
export function ChatMarkdown({ children, ...props }: MarkdownProps) {
	const link = useArtifactLink();
	const filePaths = link?.filePaths;
	const openPath = link?.openPath;

	const text = typeof children === 'string' ? children : '';
	const linkified = useMemo(
		() => (filePaths ? linkifyArtifactPaths(text, filePaths) : text),
		[text, filePaths],
	);

	const components = useMemo<MarkdownComponents | undefined>(() => {
		if (!openPath) return undefined;
		return {
			a: ({ href, children: label, node: _node, ...rest }) => {
				void _node;
				if (href && href.startsWith(ARTIFACT_LINK_SCHEME)) {
					const relPath = decodeURIComponent(href.slice(ARTIFACT_LINK_SCHEME.length));
					return (
						<button
							type="button"
							title={relPath}
							onClick={() => openPath(relPath)}
							className="inline-flex max-w-full items-baseline gap-1 rounded px-1 py-px text-left align-baseline font-medium text-primary underline decoration-dotted underline-offset-2 transition-colors hover:bg-primary/10"
						>
							<span className="truncate">{label as ReactNode}</span>
						</button>
					);
				}
				return (
					<a href={href} target="_blank" rel="noreferrer" {...rest}>
						{label}
					</a>
				);
			},
		};
	}, [openPath]);

	return (
		<Markdown {...props} components={components}>
			{linkified}
		</Markdown>
	);
}
