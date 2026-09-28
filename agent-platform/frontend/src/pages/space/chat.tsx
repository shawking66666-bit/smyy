import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

import { platformApi } from '@/api/platform';
import type { PlatformAgent } from '@/api/platform';
import { PlatformReferenceChat } from '@/components/chat/PlatformReferenceChat';

/**
 * Space 聊天页 — 参考对话页（ChatContent）对接平台运行时。
 *
 * 页级版式（2026-09-05 对齐 WorkBuddy 对话信息流设计）：
 * - 外层从 bg-canvas 替换为 bg-ink-050，与 chat 内容卡形成层次（避免纯白背景
 *   让 user pill 黑色失去对照锚点）。
 * - 不再加 max-w / 居中——宽度控制交由 ChatContent 的 `max-w-[min(78%, 35rem)]`
 *   与 ResizablePanelGroup 处理，page 层只管容器与状态。
 */
export function SpaceChatPage() {
	const { agentId, sessionId } = useParams<{ agentId: string; sessionId?: string }>();
	const [agent, setAgent] = useState<PlatformAgent | null>(null);

	useEffect(() => {
		if (!agentId) return;
		platformApi
			.listAgents()
			.then((list) => setAgent(list.find((a) => a.id === agentId) ?? null))
			.catch(() => setAgent(null));
	}, [agentId]);

	if (!agent) {
		return (
			<div className="h-full flex items-center justify-center bg-ink-050 text-ink-500">
				加载中...
			</div>
		);
	}

	return (
		<div className="h-full bg-ink-050">
			<PlatformReferenceChat agent={agent} sessionId={sessionId ?? null} />
		</div>
	);
}
