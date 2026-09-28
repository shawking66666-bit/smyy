import { PanelRight, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import type { ChatModelConfig } from '@/api';
import type { PlatformAgent } from '@/api/platform';
import { platformApi } from '@/api/platform';
import { ArtifactsPanel } from '@/components/chat/ArtifactsPanel';
import { ArtifactLinkProvider } from '@/components/chat/artifact-link';
import { ATTACH_ACCEPT, uploadSessionFile } from '@/components/chat/attachments';
import { ChatContent } from '@/components/chat/ChatContent.tsx';
import { FormCard } from '@/components/chat/FormCard';
import { SessionAlertPushMenu } from '@/components/chat/SessionAlertPushMenu';
import { KnowledgeBasePanel } from '@/components/panel/KnowledgeBasePanel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button.tsx';
import { ErrorBanner } from '@/components/ui/error-banner';
import { ChatModelSelect } from '@/components/select/ChatModelSelect';
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from '@/components/ui/resizable.tsx';
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from '@/components/ui/sheet';
import { useKnowledgeBases } from '@/hooks/useKnowledgeBases';
import { usePlatformMessages } from '@/hooks/usePlatformMessages';
import { useTranslation } from '@/i18n/useI18n';
import { toMark } from '@/lib/agent-mark';
import { notifySessionRunState } from '@/lib/chat-nav';

interface Props {
	agent: PlatformAgent;
	sessionId?: string | null;
}

/**
 * 参考对话页集成：以 ChatContent（参考项目的对话渲染：气泡 / streamdown /
 * 工具分组 / ConfirmCard）驱动，数据层对接平台运行时（usePlatformMessages）。
 *
 * 2026-09-06 改版（launchpad 移除后）：
 * - header 简化为「智能体定位 + 状态点 + 分享 / 产物面板」。当前会话上下文由
 *   左侧 SessionTree 高亮承载，header 不再重复显示「/ 新对话 / 会话名」——
 *   会话无 summary 时直接显示「/ 新对话」会让用户误以为跳错了会话。
 * - 空会话（无消息且无欢迎表单）时把默认 greeting 换成「智能体欢迎 + 启动
 *   任务 chips」：模板点击即以 instruction 发出首条消息（不再走 launchpad 的
 *   sessionStorage 中转）。
 */
export function PlatformReferenceChat({ agent, sessionId }: Props) {
	const { t } = useTranslation();
	// 对话模型选择（会话级）：选择后随本会话每个 run 的 forwardedProps 发给后端，
	// 切换会话重置为智能体默认模型。
	const [modelSelection, setModelSelection] = useState<ChatModelConfig | null>(null);
	const chat = usePlatformMessages(agent.id, sessionId, {
		getModelSelection: () => modelSelection,
	});
	const { sessionId: activeSessionId, phase } = chat;
	useEffect(() => {
		notifySessionRunState(activeSessionId, phase === 'streaming');
		return () => notifySessionRunState(activeSessionId, false);
	}, [activeSessionId, phase]);
	const staleHitlError = chat.error && /(Agent is paused for human-in-the-loop confirmation|does not match any open interrupt|ASKING state|对话流意外中断)/i.test(chat.error.message);

	// 会话级模型选择：切换/新建会话时重置为智能体默认模型
	useEffect(() => {
		setModelSelection(null);
	}, [chat.sessionId]);

	// M10 进入空会话即渲染欢迎表单：当前会话无消息、无进行中表单、且本会话尚未展示过时，
	// 优先读 agent.form（新架构 / formTrigger=on_session_start 注入路径），回退 agent.welcomeForm（兼容旧数据）。
	// 提交后对话静默启动；关闭/提交后本会话不再弹，新建会话（sessionId 变化）会再次展示。
	const initialForm = agent?.form ?? agent?.welcomeForm;
	const welcomeShownFor = useRef<string | null>(null);
	useEffect(() => {
		if (
			initialForm &&
			chat.msgs.length === 0 &&
			!chat.form &&
			welcomeShownFor.current !== chat.sessionId
		) {
			welcomeShownFor.current = chat.sessionId;
			chat.showWelcomeForm(initialForm);
		}
	}, [initialForm, chat.msgs.length, chat.form, chat.sessionId, chat.showWelcomeForm]);

	// 会话标题用于产物面板的「会话」字段，header 不再展示——
	// 当前会话由左侧 SessionTree 高亮承载，header 只做「我正跟谁」定位。
	const currentSession = chat.sessions.find((s) => s.sessionId === chat.sessionId);
	const sessionTitle = currentSession?.summary?.trim() || t('chat.new_session');

	// 产物面板开关：对齐 WorkBuddy 的会话右侧栏。fullscreen 时面板独占
	// 整个页面（聊天列与分隔线让位），退出全屏回到分栏布局。
	const [artifactOpen, setArtifactOpen] = useState(false);
	const [artifactFullscreen, setArtifactFullscreen] = useState(false);

	/** 关闭面板时同步退出全屏，避免下次打开时残留全屏态。 */
	const closeArtifacts = () => {
		setArtifactOpen(false);
		setArtifactFullscreen(false);
	};

	// ---------- 会话知识库关联（需求 2） ----------
	const [kbOpen, setKbOpen] = useState(false);
	// 当前会话已关联的知识库 ID（chip 角标 + 面板选中态）
	const [kbIds, setKbIds] = useState<string[]>([]);
	const [kbSaving, setKbSaving] = useState(false);
	const kb = useKnowledgeBases();

	// 会话切换 / 打开面板时拉取当前关联。
	useEffect(() => {
		if (!chat.sessionId) {
			setKbIds([]);
			return;
		}
		void platformApi
			.getSessionKnowledge(agent.id, chat.sessionId)
			.then(setKbIds)
			.catch(() => setKbIds([]));
	}, [agent.id, chat.sessionId, kbOpen]);

	const saveKnowledge = async (next: string[]) => {
		if (!chat.sessionId || kbSaving) return;
		setKbSaving(true);
		try {
			const ids = await platformApi.setSessionKnowledge(agent.id, chat.sessionId, next);
			setKbIds(ids);
			toast.success(ids.length > 0 ? '知识库关联已保存' : '已解除全部知识库关联');
		} catch (err) {
			toast.error(err instanceof Error ? err.message : '知识库关联保存失败');
		} finally {
			setKbSaving(false);
		}
	};

	/** 附件 fileProcessor：本地上传 → 会话工作区，返回模型可见的 @ 引用。 */
	const processAttachment = async (file: File) => {
		if (!chat.sessionId) return null;
		try {
			return await uploadSessionFile({ agentId: agent.id, sessionId: chat.sessionId, file });
		} catch (err) {
			toast.error(err instanceof Error ? err.message : '文件上传失败');
			return null;
		}
	};

	/** 点模板 = 用其 instruction 发出首条消息（launchpad 移除后的下沉入口）。 */
	const sendInstruction = (instruction: string) => {
		void chat.send([
			{
				type: 'text',
				text: instruction,
				id: crypto.randomUUID(),
				created_at: new Date().toISOString(),
			},
		]);
	};

	const templates = agent?.launchTemplates ?? [];
	const emptyHero = (
		<>
			<div className="grid size-11 shrink-0 place-items-center rounded-xl bg-ink-800 font-heading text-base text-white dark:bg-ink-200 dark:text-white">
				{toMark(agent?.name ?? '')}
			</div>
			<p className="text-center text-lg font-medium tracking-[-0.01em] text-ink-900">
				{agent?.name ?? t('chat.greeting')}
			</p>
			{agent?.description ? (
				<p className="max-w-[46ch] text-center text-[13px] leading-relaxed text-ink-500">
					{agent.description}
				</p>
			) : null}
			{templates.length > 0 && (
				<div className="flex flex-wrap items-center justify-center gap-2">
					{templates.map((tpl, i) => (
						<button
							key={`${i}-${tpl.title}`}
							type="button"
							onClick={() => sendInstruction(tpl.instruction)}
							className="inline-flex h-8 items-center rounded-full bg-card px-3 text-[13px] text-ink-900 shadow-1 transition-[box-shadow,transform] duration-150 ease-out-quart hover:-translate-y-px hover:shadow-2"
						>
							{tpl.title}
						</button>
					))}
				</div>
)}
			</>
		);

	return (
		<>
		{/* 产物链接通道：正文里的路径识别与「点击打开产物」都靠它，必须同时包住
		   聊天列与产物面板——面板可能关闭（未挂载），树与待打开项由 Provider 持有。 */}
		<ArtifactLinkProvider
			agentId={agent.id}
			sessionId={chat.sessionId}
			sessionExists={chat.sessionExists}
			onRequestPanel={() => setArtifactOpen(true)}
		>
		{/* 根节点即横向分组：产物面板是整个页面的通顶右栏（对齐 WorkBuddy，
		   从窗口顶端开始，面板自带头部行），而不是挂在聊天头部下方；
		   两列之间用可拖拽的 ResizableHandle 分隔，可拖动调整宽度。 */}
		<ResizablePanelGroup orientation="horizontal" className="bg-canvas">
			{/* 全屏时聊天列不渲染，面板独自填满整组。 */}
			{!artifactFullscreen && (
			<ResizablePanel minSize="24rem" className="flex min-w-0 flex-col">
				<header className="flex h-14 shrink-0 items-center gap-3 bg-card px-4 shadow-[inset_0_-1px_0_rgba(34,42,53,0.08)]">
				{/* 左：智能体定位。会话上下文由左侧 SessionTree 高亮承载，这里只做
				    「我正跟谁」的身份锚点；不再显示「/ 新对话 / 会话名」。 */}
				<div className="flex min-w-0 items-center gap-2">
					<div className="grid size-6 shrink-0 place-items-center rounded-md bg-ink-800 text-[11px] font-medium text-white dark:bg-ink-200 dark:text-white">
						{toMark(agent?.name ?? '')}
					</div>
					<span className="truncate text-sm font-medium text-ink-900" title={agent?.name}>
						{agent?.name}
					</span>
				</div>

				{/* 右：分享 + 产物面板。会话管理已全部移到左侧 SessionTree（hover 浮出
				    归档 / 删除 / 新会话），header 不再承载会话操作。 */}
				<div className="ml-auto flex shrink-0 items-center gap-1">
					<Button
						variant="ghost"
						size="sm"
						title="分享会话"
						onClick={() => {
							void navigator.clipboard?.writeText(window.location.href);
							toast.success('会话链接已复制');
						}}
					>
						<Share2 className="size-3.5" />
					</Button>
					{!artifactOpen && (
						<Button
							variant="ghost"
							size="sm"
							title="产物面板"
							aria-label="产物面板"
							onClick={() => setArtifactOpen(true)}
						>
							<PanelRight className="size-3.5" />
						</Button>
					)}
				</div>
			</header>

			{chat.error && !staleHitlError && (
				<div className="px-4 pt-3">
					<ErrorBanner
						title={staleHitlError ? '会话需要恢复' : '运行出错'}
						description={staleHitlError ? '会话状态已失效，请点击“恢复会话”后继续。' : chat.error.message}
					/>
				</div>
			)}

				{/* pr-2 = 信息流列右侧留 8px 空白：分隔条（8px 透明抓取区）与聊天列
				    的滚动条原本紧贴在一起，拖宽度时只要差几像素就会打到滚动条轨道上，
				    浏览器按「点轨道」翻页——表现就是「拖宽度时左侧内容自己上下滚」
				    （2026-09-17 实测复现：距分隔条 8px 处按下并横拖，scrollTop 900→1110）。
				    把滚动条从分隔条旁边挪开后，近失点击落到空白处而不是滚动条上。 */}
				<ChatContent
				className="pr-2"
				msgs={chat.msgs}
				loading={chat.loading}
				phase={chat.phase}
				disabled={chat.loading}
				onSend={(content) => void chat.send(content)}
				onUserConfirm={(toolCall, confirm, replyId, rules) =>
					chat.onUserConfirm(toolCall, confirm, replyId, rules)
				}
				onInterrupt={chat.abort}
				onKnowledgeBaseClick={() => setKbOpen(true)}
				kbAttachedCount={kbIds.length}
				footerExtra={<SessionAlertPushMenu sessionId={chat.sessionId} />}
				sendExtra={
					<ChatModelSelect value={modelSelection} onChange={setModelSelection} />
				}
				allowedInputTypes={ATTACH_ACCEPT.split(',')}
				fileProcessor={processAttachment}
				agentId={agent.id}
				agentName={agent.name}
				sessionId={chat.sessionId}
				cwd={null}
				onCwdChange={() => undefined}
				git={null}
				onRefreshGit={() => undefined}
				showWorkdir={false}
				emptySlot={emptyHero}
				formSlot={
					chat.form ? (
						<FormCard
							form={chat.form}
							submitting={chat.submittingForm}
							onSubmit={(values: Record<string, unknown>) => void chat.submitForm(values)}
							onCancel={() => chat.dismissForm()}
						/>
					) : null
				}
				recoverySlot={(staleHitlError || chat.hitlStuck) ? (
					<div className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
						<span>
							{staleHitlError
								? '会话状态已失效，请恢复后继续。'
								: '检测到无法应答的权限确认挂起（后台任务的确认卡片），请恢复会话后继续。'}
						</span>
						<Button size="sm" onClick={() => void chat.recoverSession()}>
							恢复会话
						</Button>
					</div>
				) : null}
			/>
			</ResizablePanel>
			)}
			{artifactOpen && (
				<>
					{/* 可拖拽分隔线：宽度/高亮/hover 把手都由 ResizableHandle 自带
					    （8px 透明抓取区 + 居中 1px 线，抓取带落在产物面板一侧，
					    不再和聊天列紧贴分隔线的滚动条抢鼠标）。全屏态无分栏，故不渲染。 */}
					{!artifactFullscreen && <ResizableHandle withHandle />}
					<ResizablePanel
						defaultSize="20rem"
						minSize="14rem"
						maxSize={artifactFullscreen ? '100%' : '32rem'}
					>
						<ArtifactsPanel
							agentId={agent.id}
							sessionId={chat.sessionId}
							overview={[
								{ label: '智能体', value: agent?.name ?? '' },
								{ label: '会话', value: sessionTitle },
							]}
							fullscreen={artifactFullscreen}
							onToggleFullscreen={() =>
								setArtifactFullscreen((full) => !full)
							}
							onClose={closeArtifacts}
						/>
					</ResizablePanel>
				</>
			)}
		</ResizablePanelGroup>
		</ArtifactLinkProvider>

		{/* 会话知识库关联面板（需求 2）：勾选即保存，随会话持久化。 */}
		<Sheet open={kbOpen} onOpenChange={setKbOpen}>
			<SheetContent
				side="right"
				className="w-[22rem] overflow-y-auto"
			>
				<SheetHeader>
					<SheetTitle className="flex items-center gap-2">
						知识库
						{kbIds.length > 0 && (
							<Badge variant="outline" className="font-mono text-[11px]">
								{kbIds.length}
							</Badge>
						)}
					</SheetTitle>
					<SheetDescription>
						选择本会话关联的知识库。关联后，智能体在回答相关问题时会自动检索这些知识库的内容。
					</SheetDescription>
				</SheetHeader>
				<KnowledgeBasePanel
					knowledgeBases={kb.knowledgeBases}
					loading={kb.loading}
					value={{
						knowledge_base_ids: kbIds,
						parameters: {},
					}}
					disabled={!chat.sessionId || kbSaving}
					onChange={(next) =>
						void saveKnowledge(next?.knowledge_base_ids ?? [])
					}
				/>
			</SheetContent>
		</Sheet>
		</>
	);
}
