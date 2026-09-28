import { useState, type ReactNode } from 'react';
import { Inbox, KeyRound, Plus } from 'lucide-react';

import { AdminLayout, CredentialPanel, ModelTable } from '@/components/setup/admin-console';
import { OnboardingSteps, ProviderGrid, SetupCard } from '@/components/setup/onboarding';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorBanner } from '@/components/ui/error-banner';
import { Button } from '@/components/ui/button';
import { AgentCard, HubGrid } from '@/components/hub/agent-card';
import { KbList, KbRow } from '@/components/knowledge/kb-row';
import { ScheduleTimeline } from '@/components/schedule/timeline';
import { StatusDot, type StatusState } from '@/components/ui/status-dot';
import { Toast, ToastStack } from '@/components/ui/toast';

function Section({
	id,
	title,
	desc,
	children,
}: {
	id: string;
	title: string;
	desc: string;
	children: ReactNode;
}) {
	return (
		<section id={id} className="scroll-mt-20">
			<div className="mb-4">
				<h2 className="font-heading text-[20px] font-semibold tracking-[-0.02em] text-ink-900">
					{title}
				</h2>
				<p className="mt-1 text-[13px] leading-relaxed text-ink-500">{desc}</p>
			</div>
			{children}
		</section>
	);
}

const STATUS_STATES: StatusState[] = ['running', 'success', 'warning', 'error', 'idle', 'neutral'];
const STATUS_LABEL: Record<StatusState, string> = {
	running: '运行中',
	success: '成功',
	warning: '警告',
	error: '错误',
	idle: '空闲',
	neutral: '中性',
};

const NAV = [
	{ id: 'states', label: '状态组件' },
	{ id: 'hub', label: '智能体 Hub' },
	{ id: 'kb', label: '知识库列表' },
	{ id: 'schedule', label: '定时时间轴' },
	{ id: 'onboarding', label: '引导流程' },
	{ id: 'admin', label: '管理界面' },
];

export default function GraphiteLabPage() {
	const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));

	const toggleDark = () => {
		const next = !dark;
		setDark(next);
		document.documentElement.classList.toggle('dark', next);
		localStorage.setItem('graphite-dark-mode', String(next));
	};

	return (
		<div className="min-h-screen bg-ink-050 text-ink-900">
			{/* 顶栏 */}
			<header className="sticky top-0 z-20 border-b border-ink-100 bg-ink-050/85 backdrop-blur">
				<div className="mx-auto flex max-w-5xl items-center gap-3 px-6 py-3.5">
					<div className="grid size-8 place-items-center rounded-[8px] bg-ink-800 text-[15px] font-semibold text-white dark:bg-ink-200 dark:text-white">
						石
					</div>
					<div className="min-w-0">
						<div className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900">
							石墨 Graphite · 组件实验室
						</div>
						<div className="font-mono text-[11px] text-muted-foreground">
							原型 I + II + III 对齐验证页
						</div>
					</div>
					<Button
						variant="outline"
						size="sm"
						onClick={toggleDark}
						className="ml-auto"
					>
						{dark ? '浅色模式' : '深色模式'}
					</Button>
				</div>
				<nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-6 pb-2.5">
					{NAV.map((n) => (
						<a
							key={n.id}
							href={`#${n.id}`}
							className="whitespace-nowrap rounded-full bg-ink-100 px-3 py-1 text-[12px] font-medium text-ink-600 transition-colors hover:bg-ink-200 hover:text-ink-900"
						>
							{n.label}
						</a>
					))}
				</nav>
			</header>

			<main className="mx-auto flex max-w-5xl flex-col gap-12 px-6 py-10">
				{/* ── 状态组件 ──────────────────────────────────────────── */}
				<Section
					id="states"
					title="状态组件 · 空 / 错误 / Toast"
					desc="状态不是装饰，是信任来源：骨架屏模拟真实结构；空态给下一步动作；错误永远附二选一操作；Toast 用左圆点而非整块彩色。"
				>
					<div className="grid gap-4 md:grid-cols-3">
						<div className="rounded-[12px] bg-card p-2 shadow-2">
							<EmptyState
								icon={<Inbox />}
								title="还没有对话"
								description="在下方输入框向智能体下达第一条指令，或从 Hub 选择一个预置智能体开始。"
								action={
									<Button size="sm">
										<Plus /> 新建对话
									</Button>
								}
							/>
						</div>
						<div className="flex flex-col gap-3">
							<ErrorBanner
								title="定时任务运行失败"
								description="已重试 2 次——请检查 API Key 是否有效，或网络是否可达。"
								actions={
									<>
										<Button size="sm" variant="secondary">
											检查凭据
										</Button>
										<Button size="sm" variant="ghost">
											查看日志
										</Button>
									</>
								}
							/>
							<ErrorBanner
								title="知识库同步中断"
								description="3 个文档索引超时，其余 28 个已完成。"
							/>
						</div>
						<div>
							<ToastStack>
								<Toast variant="success" message="知识库已更新 · 31 篇文档" />
								<Toast variant="info" message="智能体「析数」已上线" />
								<Toast
									variant="error"
									message="定时任务第 62 次运行失败 — 密钥过期"
									onClose={() => {}}
								/>
							</ToastStack>
						</div>
					</div>

					<div className="mt-6 rounded-[12px] bg-card p-5 shadow-2">
						<div className="mb-3 text-[13px] font-semibold text-ink-900">状态点系统（StatusDot）</div>
						<div className="flex flex-wrap items-center gap-6">
							{STATUS_STATES.map((s) => (
								<div key={s} className="flex items-center gap-2 text-[12px] text-ink-500">
									<StatusDot state={s} />
									{STATUS_LABEL[s]}
								</div>
							))}
						</div>
					</div>
				</Section>

				{/* ── Hub 智能体卡片 ──────────────────────────────────── */}
				<Section
					id="hub"
					title="智能体 Hub · 卡片网格"
					desc="档案柜式卡片：ac-mark 墨底白字、压低的信息密度、底部区域展示标签数据；悬停浮起 -2px 并升级阴影。"
				>
					<HubGrid>
						<AgentCard
							mark="析"
							name="析数"
							version="v2.1 · 官方"
							description="连接数据库，用自然语言问答并生成可视化图表的多 agent 协作助手。"
							tags={['数据分析', 'SQL', '可视化']}
							stats={['1.2k 会话', '★ 4.8']}
						/>
						<AgentCard
							mark="文"
							markAlt
							name="文澜"
							version="v1.4 · 社区"
							description="长文写作与润色，支持多风格切换与引用管理。"
							tags={['写作', '润色']}
							stats={['860 会话', '★ 4.6']}
						/>
						<AgentCard
							mark="客"
							name="客晓"
							version="v3.0 · 官方"
							description="售前客服智能体，自动应答并转接人工，沉淀工单知识。"
							tags={['客服', '工单']}
							stats={['3.4k 会话', '★ 4.9']}
						/>
						<AgentCard
							mark="研"
							markAlt
							name="研析"
							version="v0.9 · 草稿"
							description="尚未发布的研报辅助智能体，正在内测知识库接入。"
							draft
						/>
					</HubGrid>
				</Section>

				{/* ── 知识库行式列表 ──────────────────────────────────── */}
				<Section
					id="kb"
					title="知识库 · 行式列表"
					desc="档案柜而非画廊：图标 + 标题 + 元信息 + 状态列 + 操作；悬停仅上浮 1px；失败行保留白底，仅状态列红点。"
				>
					<KbList>
						<KbRow
							kind="PDF"
							title="2026 年产品白皮书.pdf"
							meta="2.4 MB · 318 切片 · 更新于 8 分钟前"
							status={{ state: 'success', label: '已索引' }}
						/>
						<KbRow
							kind="CSV"
							title="客户订单 2026Q1.csv"
							meta="5.1 MB · 142 切片 · 更新于 1 小时前"
							status={{ state: 'running', label: '索引中' }}
						/>
						<KbRow
							kind="MD"
							title="内部 Wiki 导出.md"
							meta="180 KB · 64 切片 · 更新于 昨天"
							status={{ state: 'error', label: '索引失败' }}
						/>
						<KbRow
							kind="WEB"
							title="竞品官网采集"
							meta="12 页 · 90 切片 · 更新于 3 天前"
							status={{ state: 'idle', label: '未启用' }}
						/>
					</KbList>
				</Section>

				{/* ── 定时时间轴 ──────────────────────────────────────── */}
				<Section
					id="schedule"
					title="定时任务 · 时间轴"
					desc="左侧竖向时间轴；圆点：完成=绿 / 失败=黄 / 运行=蓝呼吸 / 未来=空心。每条目给「这次跑了什么」的结论。"
				>
					<div className="rounded-[12px] bg-card p-6 shadow-2">
						<ScheduleTimeline
							items={[
								{
									time: '今天 09:00',
									title: '日报生成',
									desc: '已生成 3 份渠道日报并推送至 5 个群。',
									state: 'ok',
									badge: { state: 'success', label: '成功' },
								},
								{
									time: '今天 06:30',
									title: '数据同步',
									desc: '3 个文档索引超时，请检查源连接。',
									state: 'warn',
									badge: { state: 'warning', label: '部分失败' },
								},
								{
									time: '进行中',
									title: '摘要生成',
									desc: '正在为 12 条记录生成三段式摘要……',
									state: 'run',
									badge: { state: 'running', label: '运行生成中' },
								},
								{
									time: '明天 09:00',
									title: '周报预生成',
									desc: '尚未触发，等待定时调度。',
									state: 'idle',
								},
							]}
						/>
					</div>
				</Section>

				{/* ── 引导流程 ────────────────────────────────────────── */}
				<Section
					id="onboarding"
					title="首次引导 · 四步流程"
					desc="选凭据 → 选模型 → 创建知识库 → 创建首个智能体。每步可跳过，但跳过时给出「稍后在设置中补」的明确路径。"
				>
					<SetupCard
						title="选择你的模型提供商"
						description="至少配置一个 LLM 提供商，智能体才能工作。稍后可在「凭据管理」中添加更多。"
					>
						<OnboardingSteps
							steps={[
								{ label: '凭据', state: 'done' },
								{ label: '模型', state: 'active' },
								{ label: '知识库', state: 'todo' },
								{ label: '智能体', state: 'todo' },
							]}
						/>
						<ProviderGrid
							selectedId="openai"
							providers={[
								{ id: 'openai', name: 'OpenAI', mark: 'OA' },
								{ id: 'deepseek', name: 'DeepSeek', mark: 'DS' },
								{ id: 'anthropic', name: 'Anthropic', mark: 'AN' },
								{ id: 'qwen', name: '通义千问', mark: 'QW' },
								{ id: 'zhipu', name: '智谱 GLM', mark: 'ZP' },
							]}
						/>
					</SetupCard>
				</Section>

				{/* ── 管理界面 ────────────────────────────────────────── */}
				<Section
					id="admin"
					title="管理界面 · 凭据 / 模型"
					desc="配置台采用左列表 + 右详情双栏。密钥默认遮罩（首 4 + 8 点 + 末 4），点击眼睛临时显示；模型用紧凑表格而非卡片。"
				>
					<AdminLayout
						items={[
							{
								id: 'openai',
								label: 'OpenAI Prod',
								count: 3,
								icon: <KeyRound className="size-3.5" />,
							},
							{
								id: 'deepseek',
								label: 'DeepSeek',
								count: 1,
								icon: <KeyRound className="size-3.5" />,
							},
						]}
						addItems={[
							{ id: 'add-anthropic', label: 'Anthropic', add: true },
							{ id: 'add-qwen', label: '通义千问', add: true },
							{ id: 'add-zhipu', label: '智谱 GLM', add: true },
						]}
						activeId="openai"
					>
						<div className="mb-4 flex items-start justify-between">
							<div>
								<div className="text-[18px] font-semibold tracking-[-0.01em] text-ink-900">
									OpenAI Prod
								</div>
								<div className="mt-0.5 font-mono text-[13px] text-muted-foreground">openai</div>
							</div>
							<div className="flex gap-1.5">
								<Button size="sm" variant="ghost">
									编辑
								</Button>
								<Button size="sm" variant="ghost" className="text-semantic-error">
									删除
								</Button>
							</div>
						</div>
						<CredentialPanel
							fields={[
								{ label: 'API KEY', value: 'sk-proj-9f3a7b2c8e1d4f6a0b5c2e7d9a1f3b8c', masked: true },
								{ label: 'BASE URL', value: 'https://api.openai.com/v1' },
								{ label: '组织', value: 'org-xxxx' },
							]}
						/>
						<div className="mb-2 flex items-center justify-between">
							<span className="text-[13px] font-medium text-ink-800">
								可用模型 <span className="font-mono text-[11px] text-muted-foreground">· 3</span>
							</span>
						</div>
						<ModelTable
							rows={[
								{
									name: 'gpt-4o',
									tag: 'reasoning',
									context: '128,000',
									maxOutput: '16,384',
									input: 'text · image · file',
									output: 'text',
								},
								{
									name: 'gpt-4o-mini',
									context: '128,000',
									maxOutput: '16,384',
									input: 'text · image',
									output: 'text',
								},
								{
									name: 'text-embedding-3-small',
									context: '8,191',
									maxOutput: '—',
									input: 'text',
									output: 'vector',
								},
							]}
						/>
					</AdminLayout>
				</Section>

				<footer className="border-t border-ink-200 pt-6 text-[12px] text-muted-foreground">
					石墨 Graphite 设计系统 · 原型对齐验证页 · 切换顶部「深色模式」可验证双主题令牌
				</footer>
			</main>

			{/* 演示用：左下角固定 Toast 堆叠 */}
			<div className="fixed bottom-5 right-5 z-30">
				<ToastStack>
					<Toast variant="success" message="已保存配置" onClose={() => {}} />
				</ToastStack>
			</div>
		</div>
	);
}
