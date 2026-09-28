import {
	ChevronRight,
	File,
	FileCode2,
	FileText,
	Folder,
	FolderOpen,
	Maximize2,
	Minimize2,
	PanelLeft,
	PanelRightClose,
	X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type { ArtifactContent, ArtifactNode } from '@/api';
import { artifactApi } from '@/api';
import { Button } from '@/components/ui/button.tsx';
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible.tsx';
import { Markdown } from '@/components/markdown';
import { useArtifactLink } from '@/components/chat/artifact-link';

interface ArtifactsPanelProps {
	agentId: string;
	sessionId: string | null;
	/** 概览区的键值行（智能体 / 会话等元信息），由调用方组装。 */
	overview: Array<{ label: string; value: string }>;
	/** 全屏态：由调用方控制——全屏时产物面板独占整个页面。 */
	fullscreen: boolean;
	onToggleFullscreen: () => void;
	onClose: () => void;
}

/** 按扩展名选文件图标——代码类 / 文档类 / 其他。 */
function FileIcon({ name }: { name: string }) {
	const dot = name.lastIndexOf('.');
	const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
	const codeExts = [
		'ts', 'tsx', 'js', 'jsx', 'py', 'java', 'json', 'sh', 'sql', 'yml', 'yaml', 'html', 'css',
	];
	const docExts = ['md', 'txt', 'csv', 'log'];
	if (codeExts.includes(ext)) {
		return <FileCode2 className="size-3.5 shrink-0 text-ink-400" />;
	}
	if (docExts.includes(ext)) {
		return <FileText className="size-3.5 shrink-0 text-ink-400" />;
	}
	return <File className="size-3.5 shrink-0 text-ink-400" />;
}

/**
 * 产物树的一个节点：目录可折叠，文件可选中。
 *
 * 必须渲染成树而不是只列根级文件——产物大多落在子目录里
 * （实测形态如 `全局DB/Python 入门/…`），只列根目录几乎是空的。
 */
function ArtifactNodeView({
	node,
	depth,
	selectedPath,
	onSelect,
}: {
	node: ArtifactNode;
	depth: number;
	selectedPath: string | null;
	onSelect: (node: ArtifactNode) => void;
}) {
	// 产物量级小，默认展开比默认收起更省一次点击。
	const [open, setOpen] = useState(true);
	const isDir = node.type === 'dir';
	const children = node.children ?? [];

	return (
		<li>
			<button
				type="button"
				className={`flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-xs hover:bg-ink-050 ${
					selectedPath === node.path ? 'bg-ink-050 text-ink-900' : 'text-ink-800'
				}`}
				style={{ paddingLeft: 8 + depth * 12 }}
				onClick={() => (isDir ? setOpen((v) => !v) : onSelect(node))}
				title={node.path}
			>
				{isDir ? (
					<ChevronRight
						className={`size-3 shrink-0 text-ink-300 transition-transform ${open ? 'rotate-90' : ''}`}
					/>
				) : (
					<span className="size-3 shrink-0" />
				)}
				{isDir ? (
					open ? (
						<FolderOpen className="size-3.5 shrink-0 text-ink-400" />
					) : (
						<Folder className="size-3.5 shrink-0 text-ink-400" />
					)
				) : (
					<FileIcon name={node.name} />
				)}
				<span className="min-w-0 truncate">{node.name}</span>
			</button>
			{isDir && open && children.length > 0 && (
				<ul>
					{children.map((child) => (
						<ArtifactNodeView
							key={child.path}
							node={child}
							depth={depth + 1}
							selectedPath={selectedPath}
							onSelect={onSelect}
						/>
					))}
				</ul>
			)}
		</li>
	);
}

/** Markdown 走渲染，其余按纯文本等宽展示——面板窄，一律软换行。 */
function isMarkdown(name: string): boolean {
	const dot = name.lastIndexOf('.');
	const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
	return ext === 'md' || ext === 'markdown';
}

/**
 * 文件内容预览。`reason` 非空时（二进制 / 超大 / 非 UTF-8）由后端给出可直接
 * 展示的原因，这里是接口的正常答案，按空态呈现而不是错误。
 */
function ArtifactPreview({
	content,
	loading,
}: {
	content: ArtifactContent | null;
	loading: boolean;
}) {
	if (loading || content === null) {
		return <p className="px-3 py-4 text-xs text-ink-400">加载中…</p>;
	}
	if (content.content === null) {
		return (
			<p className="px-3 py-4 text-xs text-ink-400">
				{content.reason ?? '暂不支持预览'}
			</p>
		);
	}
	if (isMarkdown(content.path)) {
		return (
			<div className="px-3 py-2">
				<Markdown>{content.content}</Markdown>
			</div>
		);
	}
	return (
		<pre className="whitespace-pre-wrap break-words px-3 py-2 font-mono text-xs leading-relaxed text-ink-800">
			{content.content}
		</pre>
	);
}

/** 递归统计文件数（目录不计）。 */
function countFiles(nodes: ArtifactNode[]): number {
	return nodes.reduce(
		(sum, node) =>
			sum + (node.type === 'file' ? 1 : countFiles(node.children ?? [])),
		0,
	);
}


/**
 * 产物面板（对齐 WorkBuddy 会话右侧栏）：概览 + 产物两节。
 *
 * 产物树由后端合并成一棵以 `artifacts` 为根的树（父会话 + 全部子会话的 artifacts/，
 * 只展示 artifacts 下的内容）；接口不可用或会话尚无产物时显示空态而不报错——
 * 面板本身不应因为数据源缺席而不可用。
 */
export function ArtifactsPanel({
	agentId,
	sessionId,
	overview,
	fullscreen,
	onToggleFullscreen,
	onClose,
}: ArtifactsPanelProps) {
	// 产物树由上层 ArtifactLinkProvider 持有：正文里的路径要拿它做归一化匹配，
	// 面板只是它的一个消费者（面板关闭时树仍需可用）。
	const link = useArtifactLink();
	const tree = link?.tree ?? null;
	const loading = link?.loading ?? false;
	// 产物列表展开状态由头部左侧按钮控制（"工作空间的产物"）。
	const [listOpen, setListOpen] = useState(true);
	const [selected, setSelected] = useState<ArtifactNode | null>(null);
	const [content, setContent] = useState<ArtifactContent | null>(null);
	const [contentLoading, setContentLoading] = useState(false);

	// 打开面板 / 切换会话时产物树由 Provider 负责刷新。
	// 选中文件 → 拉内容。切换会话时清掉，避免残留上一个会话的预览。
	useEffect(() => {
		setSelected(null);
		setContent(null);
	}, [agentId, sessionId]);

	const openFile = useCallback(
		async (node: ArtifactNode) => {
			setSelected(node);
			setContent(null);
			if (!sessionId) {
				return;
			}
			setContentLoading(true);
			try {
				setContent(await artifactApi.content(agentId, sessionId, node.path));
			} catch {
				setContent({ path: node.path, content: null, reason: '文件读取失败' });
			} finally {
				setContentLoading(false);
			}
		},
		[agentId, sessionId],
	);

	// 向 Provider 注册「选中并预览」，供正文里的产物链接调用；注册完成后补开
	// 待打开项——面板关闭状态下点正文链接时，链接只能先把请求挂起。
	useEffect(() => {
		if (!link) return;
		link.registerOpener(openFile);
		const pending = link.takePending();
		if (pending) {
			void openFile(pending);
		}
		return () => link.registerOpener(null);
	}, [link, openFile]);

	return (
		/* 宽度由外层 ResizablePanel 控制（可拖拽），这里只负责填满：
		   通顶、纵向 flex，无固定宽度。 */
		<aside className="flex h-full w-full flex-col bg-card">
			{/* 面板头：三按钮分列两侧（对齐 WorkBuddy）——左「工作空间的产物」、
			    右「隐藏产物面板」+「进入全屏」。高度与页面头部同为 h-14。 */}
			<div className="flex h-14 shrink-0 items-center justify-between px-2 shadow-[inset_0_-1px_0_rgba(34,42,53,0.08)]">
				<Button
					variant="ghost"
					size="icon-sm"
					title="工作空间的产物"
					onClick={() =>
						setListOpen((open) => {
							// 展开即刷新一次——面板打开期间模型可能又写了新文件。
							if (!open) {
								link?.reload();
							}
							return !open;
						})
					}
				>
					<PanelLeft className="size-3.5" />
				</Button>
				<div className="flex items-center gap-0.5">
					<Button variant="ghost" size="icon-sm" title="隐藏产物面板" onClick={onClose}>
						<PanelRightClose className="size-3.5" />
					</Button>
					<Button
						variant="ghost"
						size="icon-sm"
						title={fullscreen ? '退出全屏' : '进入全屏'}
						onClick={onToggleFullscreen}
					>
						{fullscreen ? (
							<Minimize2 className="size-3.5" />
						) : (
							<Maximize2 className="size-3.5" />
						)}
					</Button>
				</div>
			</div>

			{/* 文件 Tab：选中产物后出现，关闭即回到产物列表。 */}
			{selected && (
				<div className="flex h-9 shrink-0 items-center gap-1.5 border-b border-ink-100 px-2">
					<FileIcon name={selected.name} />
					<span className="min-w-0 flex-1 truncate text-xs text-ink-800" title={selected.path}>
						{selected.name}
					</span>
					<Button
						variant="ghost"
						size="icon-xs"
						title="关闭"
						onClick={() => {
							setSelected(null);
							setContent(null);
						}}
					>
						<X />
					</Button>
				</div>
			)}

			{selected ? (
				<div className="min-h-0 flex-1 overflow-y-auto">
					<ArtifactPreview content={content} loading={contentLoading} />
				</div>
			) : (
				<div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">
					{/* 概览：默认收起（对齐参考稿），元信息行由调用方传入。 */}
				<Collapsible>
					<CollapsibleTrigger asChild>
						<button
							type="button"
							className="group flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-050"
						>
							概览
							<ChevronRight className="size-3 shrink-0 text-ink-300 transition-transform group-data-[state=open]:rotate-90" />
						</button>
					</CollapsibleTrigger>
					<CollapsibleContent>
						<dl className="flex flex-col gap-1 px-2 pb-1.5 pt-0.5">
							{overview.map((row) => (
								<div key={row.label} className="flex items-baseline gap-2 text-xs">
									<dt className="shrink-0 text-ink-400">{row.label}</dt>
									<dd className="min-w-0 truncate text-ink-800" title={row.value}>
										{row.value}
									</dd>
								</div>
							))}
						</dl>
					</CollapsibleContent>
				</Collapsible>

				{/* 产物：默认展开，受头部左侧按钮控制开合。
				    后端已把父会话与全部子会话的 artifacts/ 合并成一棵以 artifacts 为根的树。 */}
				<Collapsible open={listOpen} onOpenChange={setListOpen}>
					<CollapsibleTrigger asChild>
						<button
							type="button"
							className="group flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-ink-500 hover:bg-ink-050"
						>
							产物
							<span className="font-mono text-[10px] text-ink-300">
								{tree ? countFiles(tree) : ''}
							</span>
							<ChevronRight className="size-3 shrink-0 text-ink-300 transition-transform group-data-[state=open]:rotate-90" />
						</button>
					</CollapsibleTrigger>
					<CollapsibleContent>
						<ul className="flex flex-col gap-0.5 px-1 pb-1.5 pt-0.5">
							{loading && tree === null ? (
								<li className="px-2 py-1.5 text-xs text-ink-400">加载中…</li>
							) : tree === null || tree.length === 0 ? (
								<li className="px-2 py-1.5 text-xs text-ink-400">本会话暂无产物文件</li>
							) : (
								tree.map((node) => (
									<ArtifactNodeView
										key={node.path}
										node={node}
										depth={0}
										selectedPath={null}
										onSelect={openFile}
									/>
								))
							)}
						</ul>
					</CollapsibleContent>
				</Collapsible>
			</div>
			)}
		</aside>
	);
}
