import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { Toaster } from 'sonner';

import { AuthProvider } from '@/components/auth/AuthProvider';
import { ProtectedRoute } from '@/components/auth/ProtectedRoute';
import { RouteError } from '@/components/error/RouteError';
import { AppLayout } from '@/components/layout/AppLayout';
import { UploadProvider } from '@/context/UploadContext';
import { useAuth } from '@/hooks/useAuth';
import { firstAllowedPath } from '@/lib/navigation';
import { AgentFormPage } from '@/pages/admin/AgentFormPage';
import { AgentsPage } from '@/pages/admin/AgentsPage';
import { SkillsPage } from '@/pages/admin/SkillsPage';
import { TagsPage } from '@/pages/admin/TagsPage';
import { ToolsPage } from '@/pages/admin/ToolsPage';
import { ChannelPage } from '@/pages/channel';
import { CredentialPage } from '@/pages/credential';
import GraphiteLabPage from '@/pages/graphite-lab';
import { KnowledgePage } from '@/pages/knowledge';
import { LoginPage } from '@/pages/login';
import { MCPHubPage } from '@/pages/mcp';
import { NotFoundPage } from '@/pages/NotFound';
import { SchedulePage } from '@/pages/schedule';
import { SkillHubPage } from '@/pages/skill';
import { SpacePage } from '@/pages/space';
import { SpaceChatPage } from '@/pages/space/chat';
import { SettingsPage } from '@/pages/space/settings';
import { TaskResultPage } from '@/pages/space/task';

const router = createBrowserRouter([
	// ── Public routes ────────────────────────────────────────────────────
	{ path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
	{
		path: '/graphite-lab',
		element: <GraphiteLabPage />,
		errorElement: <RouteError />,
	},

	// ── Admin 路由（平台管理端）────────────────────────
	{
		element: <ProtectedRoute permissions={['admin:access']} />,
		errorElement: <RouteError />,
		children: [
			{
				element: <AppLayout />,
				children: [
					{ path: '/admin', element: <Navigate to="/admin/agents" replace /> },
					{
						path: '/admin/agents',
						element: (
							<ProtectedRoute permissions={['agent:menu']}>
								<AgentsPage />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/agents/new',
						element: (
							<ProtectedRoute permissions={['agent:menu', 'agent:create']}>
								<AgentFormPage />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/agents/:id/edit',
						element: (
							<ProtectedRoute permissions={['agent:menu', 'agent:update']}>
								<AgentFormPage />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/tags',
						element: <TagsPage />,
					},
					{
						// 我的技能已迁入工作台（/space/skills），旧管理端深链重定向兼容
						path: '/admin/skills',
						element: <Navigate to="/space/skills" replace />,
					},
					{
						path: '/admin/skill-hub/:hubId?',
						element: (
							<ProtectedRoute permissions={['resource:menu', 'skills:hub']}>
								<SkillHubPage />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/tools',
						element: (
							<ProtectedRoute permissions={['resource:menu', 'tool:manage']}>
								<ToolsPage />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/mcp',
						element: (
							<ProtectedRoute permissions={['resource:menu', 'mcp:manage']}>
								<MCPHubPage />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/channels',
						element: (
							<ProtectedRoute permissions={['admin:integration', 'channel:manage']}>
								<ChannelPage />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/credentials',
						element: (
							<ProtectedRoute permissions={['admin:system', 'credential:manage']}>
								<CredentialPage />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/knowledge',
						element: (
							<ProtectedRoute permissions={['resource:menu', 'knowledge:manage']}>
								{/* 平台库入口：scope 固定 PLATFORM，创建走 /platform 端点 */}
								<KnowledgePage scope="PLATFORM" basePath="/admin/knowledge" />
							</ProtectedRoute>
						),
					},
					{
						path: '/admin/knowledge/:kbId',
						element: (
							<ProtectedRoute permissions={['resource:menu', 'knowledge:manage']}>
								<KnowledgePage scope="PLATFORM" basePath="/admin/knowledge" />
							</ProtectedRoute>
						),
					},
				],
			},
		],
	},

	// ── Space routes (end_user, developer can also access) ──────────────
	{
		// 智能体广场暂时只要求登录，具体执行能力后续检查 agent:execute。
		element: <ProtectedRoute />,
		errorElement: <RouteError />,
		children: [
			{
				element: <AppLayout />,
				children: [
				{
					// 智能体广场：与侧边栏菜单同口径（space:index + space:agents）。
					// 无权限用户登录后由登录页直接落首个可用菜单，此处守卫兜底深链访问。
					path: '/space',
					element: (
						<ProtectedRoute permissions={['space:index', 'space:agents']}>
							<SpacePage />
						</ProtectedRoute>
					),
				},
				{ path: '/space/chat/:agentId/:sessionId?', element: <SpaceChatPage /> },
				{
					// 定时任务：与侧边栏同口径（space:index + space:schedules）
					path: '/space/schedules',
					element: (
						<ProtectedRoute permissions={['space:index', 'space:schedules']}>
							<SchedulePage />
						</ProtectedRoute>
					),
				},
				{ path: '/space/task/:agentId/:sessionId?', element: <TaskResultPage /> },
				{ path: '/space/settings', element: <SettingsPage /> },
				{
					// 我的模型：复用模型凭证页，新建凭证归属个人（对话选模型的「自定义模型」）
					path: '/space/models',
					element: (
						<ProtectedRoute permissions={['space:index', 'space:models']}>
							<CredentialPage scope="USER" />
						</ProtectedRoute>
					),
				},
				{
					// 我的知识库：个人库入口（scope=PERSONAL），创建走个人端点
					path: '/space/knowledge',
					element: (
						<ProtectedRoute permissions={['space:index', 'space:knowledge']}>
							<KnowledgePage scope="PERSONAL" basePath="/space/knowledge" />
						</ProtectedRoute>
					),
				},
				{
					path: '/space/knowledge/:kbId',
					element: (
						<ProtectedRoute permissions={['space:index', 'space:knowledge']}>
							<KnowledgePage scope="PERSONAL" basePath="/space/knowledge" />
						</ProtectedRoute>
					),
				},
				{
					// 我的技能：平台技能库迁入工作台（2026-09-20，原 /admin/skills）；
					// GET 全员可读，维护按钮按 skill:* 权限码显隐
					path: '/space/skills',
					element: (
						<ProtectedRoute permissions={['space:index', 'space:skills']}>
							<SkillsPage />
						</ProtectedRoute>
					),
				},
				],
			},
		],
	},

	// ── Root redirect (auth-aware, handled by ProtectedRoute) ───────────
	{
		path: '/',
		element: <ProtectedRoute />,
		errorElement: <RouteError />,
		children: [
			{ path: '/', element: <HomeRedirect /> },
		],
	},

	// ── 404（未知路径兜底；RouteError 仍作错误边界）─────────────
	{ path: '*', element: <NotFoundPage />, errorElement: <RouteError /> },
]);

/**
 * 根路径跳转（权限感知）：登录用户落到首个有权限的菜单路由，
 * 未登录由外层 ProtectedRoute 送回 /login。不再固定跳 /space。
 */
function HomeRedirect() {
	const { user } = useAuth();
	return <Navigate to={firstAllowedPath(user?.permissions)} replace />;
}

function App() {
	return (
		<AuthProvider>
			<UploadProvider>
				<RouterProvider router={router} />
			</UploadProvider>
			<Toaster richColors position="top-right" />
		</AuthProvider>
	);
}

export default App;
