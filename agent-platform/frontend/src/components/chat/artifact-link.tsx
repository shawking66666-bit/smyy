import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';

import type { ArtifactNode } from '@/api';
import { artifactApi } from '@/api';
import { ApiError } from '@/api/client';
import { collectFilePaths } from '@/components/chat/artifact-path';

/**
 * 正文 ↔ 产物面板的联动通道。
 *
 * 产物树原本只活在 `ArtifactsPanel` 内部，而正文里的路径要能点击就必须拿到两样东西：
 * ① 本会话到底有哪些产物文件（用于把模型写的绝对路径归一化）；② 「选中并预览」的回调。
 * 面板可能处于关闭状态（未挂载），所以树与待打开项都提到这一层持有，面板挂载后再注册。
 */

export type ArtifactOpener = (node: ArtifactNode) => void;

interface ArtifactLinkValue {
	/** 产物树；`null` = 尚未加载完成。 */
	tree: ArtifactNode[] | null;
	loading: boolean;
	/** 树里全部文件路径的集合——正文路径识别的匹配源。 */
	filePaths: Set<string>;
	reload: () => void;
	/** 面板注册/注销「选中并预览」回调。 */
	registerOpener: (opener: ArtifactOpener | null) => void;
	/** 面板挂载后取走「面板未打开时点进去的」待打开项。 */
	takePending: () => ArtifactNode | null;
	/** 从正文链接打开某个产物（相对路径）。 */
	openPath: (relPath: string) => void;
}

const ArtifactLinkContext = createContext<ArtifactLinkValue | null>(null);

/** 无 Provider 时返回 `null`（非会话上下文复用聊天组件时降级为普通 markdown）。 */
export function useArtifactLink(): ArtifactLinkValue | null {
	return useContext(ArtifactLinkContext);
}

function fileNode(relPath: string): ArtifactNode {
	return {
		name: relPath.split('/').pop() || relPath,
		path: relPath,
		type: 'file',
		size: null,
		updatedAt: null,
		children: null,
	};
}

export function ArtifactLinkProvider({
	agentId,
	sessionId,
	sessionExists,
	onRequestPanel,
	children,
}: {
	agentId: string;
	sessionId: string | null;
	/**
	 * 后端确认的会话存在性（usePlatformMessages 派生）：会话是懒创建的，首个
	 * run 前 404 属正常空态；但已在会话列表里的会话拉不到树就是真异常，必须暴露。
	 * `null`（列表未加载完）按未知处理，同样静默。
	 */
	sessionExists?: boolean | null;
	/** 面板处于关闭状态时，用它把面板打开（随后由面板消费待打开项）。 */
	onRequestPanel: () => void;
	children: ReactNode;
}) {
	const [tree, setTree] = useState<ArtifactNode[] | null>(null);
	const [loading, setLoading] = useState(false);
	const openerRef = useRef<ArtifactOpener | null>(null);
	const pendingRef = useRef<ArtifactNode | null>(null);

	const load = useCallback(async () => {
		if (!sessionId) {
			setTree(null);
			return;
		}
		setLoading(true);
		try {
			setTree(await artifactApi.tree(agentId, sessionId));
		} catch (err) {
			if (err instanceof ApiError && err.status === 404) {
				// 已被会话列表确认存在的会话拉不到产物树 → 真异常（归属校验拒绝 /
				// 会话已被删），必须报出来；懒创建会话（列表里还没有它）的 404
				// 是正常空态，静默置空。
				if (sessionExists) {
					toast.error(err.detail || '会话不存在或已失效');
				}
			} else {
				// 非 404 错误保持与全局 client 一致的可见性（tree 请求是 silent 的）
				toast.error(err instanceof Error ? err.message : '产物树加载失败');
			}
			setTree([]);
		} finally {
			setLoading(false);
		}
	}, [agentId, sessionId, sessionExists]);

	useEffect(() => {
		void load();
	}, [load]);

	const filePaths = useMemo(() => new Set(collectFilePaths(tree ?? [])), [tree]);

	const registerOpener = useCallback((opener: ArtifactOpener | null) => {
		openerRef.current = opener;
	}, []);

	const takePending = useCallback(() => {
		const pending = pendingRef.current;
		pendingRef.current = null;
		return pending;
	}, []);

	const openPath = useCallback(
		(relPath: string) => {
			onRequestPanel();
			const node = fileNode(relPath);
			if (openerRef.current) {
				openerRef.current(node);
				return;
			}
			// 面板还没挂载：挂到 pending，等它注册完 opener 再补开
			pendingRef.current = node;
		},
		[onRequestPanel],
	);

	const value = useMemo<ArtifactLinkValue>(
		() => ({
			tree,
			loading,
			filePaths,
			reload: () => void load(),
			registerOpener,
			takePending,
			openPath,
		}),
		[tree, loading, filePaths, load, registerOpener, takePending, openPath],
	);

	return <ArtifactLinkContext.Provider value={value}>{children}</ArtifactLinkContext.Provider>;
}
