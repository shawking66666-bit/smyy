import { ArrowLeft, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { platformApi } from '@/api/platform';
import type { PlatformAgent } from '@/api/platform';
import { PlatformReferenceChat } from '@/components/chat/PlatformReferenceChat';
import { Button } from '@/components/ui/button.tsx';
import { newChatPath } from '@/lib/chat-nav';

/**
 * 任务结果页 — 展示任务执行会话，可返回列表或重新提交。
 */
export function TaskResultPage() {
	const { agentId, sessionId } = useParams<{ agentId: string; sessionId?: string }>();
	const navigate = useNavigate();
	const [agent, setAgent] = useState<PlatformAgent | null>(null);

	useEffect(() => {
		if (!agentId) return;
		platformApi
			.listAgents()
			.then((list) => setAgent(list.find((a) => a.id === agentId) ?? null))
			.catch(() => setAgent(null));
	}, [agentId]);

	return (
		<div className="h-full flex flex-col bg-canvas">
			<header className="flex h-14 items-center justify-between px-4 bg-canvas shadow-[inset_0_-1px_0_rgba(34,42,53,0.08)]">
				<Button variant="ghost" size="sm" onClick={() => navigate('/space')}>
					<ArrowLeft className="size-4" />
					返回列表
				</Button>
				<Button
					variant="ghost"
					size="sm"
					onClick={() => {
						if (agentId) navigate(newChatPath(agentId));
					}}
				>
					<RotateCcw className="size-4" />
					重新提交
				</Button>
			</header>
			<div className="flex-1 overflow-hidden">
				{agent ? (
					<PlatformReferenceChat agent={agent} sessionId={sessionId ?? null} />
				) : (
					<div className="h-full flex items-center justify-center text-muted-fg">
						加载中...
					</div>
				)}
			</div>
		</div>
	);
}
