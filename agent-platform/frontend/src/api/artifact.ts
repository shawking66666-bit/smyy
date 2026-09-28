import { client } from './client';

/**
 * 会话产物树节点（后端 `RuntimeDtos.ArtifactNode`）。
 *
 * 路径是**会话产物目录内的相对路径**（POSIX 分隔符），读文件内容时原样回传。
 * `size` 仅文件有值；`children` 仅目录有值。
 */
export interface ArtifactNode {
	name: string;
	path: string;
	type: 'file' | 'dir';
	size: number | null;
	updatedAt: number | null;
	children: ArtifactNode[] | null;
}

/**
 * 产物文件内容。二进制 / 超大 / 非 UTF-8 时 `content` 为 null，
 * `reason` 给出可直接展示的原因——这是接口的正常答案，不是错误。
 */
export interface ArtifactContent {
	path: string;
	content: string | null;
	reason: string | null;
}

/**
 * 会话产物接口（Java 后端 `SessionArtifactController`）。
 *
 * 产物 = 模型在一次会话中写入会话工作空间 `artifacts/` 目录的文件（目录名取后端
 * `agent-platform.artifacts-dir` 配置）。树由后端合并：根节点为 `artifacts`，内容
 * = 本会话 + 全部子会话各自的 artifacts/（同名文件并存时子会话文件展示名带会话短标，
 * `path` 始终是可回取的定位路径）。注意与 AgentScope 官方的 agent 级 workspace 视图不同
 * ——那个指向定义区（AGENTS.md / skills / subagents），列不出用户会话产物。
 */
export const artifactApi = {
	/**
	 * `silent`：会话是懒创建的（前端新建的 main-* 会话在首个 run 前后端没有
	 * `agent_session_owner` 归属记录），此时拉树会 404「会话不存在」——不能让
	 * client 无差别弹 toast，由调用方拿到 ApiError 后按会话存在性分类处理。
	 */
	tree: (agentId: string, sessionId: string) =>
		client.get<ArtifactNode[]>(
			`/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/artifacts`,
			undefined,
			{ silent: true },
		),

	/**
	 * `silent`：二进制与超大文件也走 200 + reason，而文件不存在是 404——
	 * 两者都不该弹 toast 打断浏览，由调用方自行呈现。
	 */
	content: (agentId: string, sessionId: string, path: string) =>
		client.get<ArtifactContent>(
			`/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/artifacts/content`,
			{ path },
			{ silent: true },
		),
};
