import { LogOut, Settings } from 'lucide-react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { ChatTreeSection } from '@/components/layout/ChatTreeSection';
import { NotificationBell } from '@/components/layout/NotificationBell';
import { PageTransition } from '@/components/motion/PageTransition';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '@/components/ui/tooltip.tsx';
import { useAuth } from '@/hooks/useAuth';
import { useTranslation } from '@/i18n/useI18n';
import { ALL_ITEMS, NAV_SECTIONS, type NavItem } from '@/lib/navigation';
import { cn } from '@/lib/utils';

/**
 * 统一布局（2026-09-14 合并）：全站唯一的侧边栏壳，/space 与 /admin 两棵
 * 路由树共用。原 AdminLayout / SpaceLayout 双布局割裂——两端各自维护菜单，
 * 之间无任何导航入口，权限码管了「路由能不能进」与「菜单显不显示」却管不了
 * 「端与端怎么切换」。合并后权限码成为菜单显示的唯一控制源：工作台组恒显示
 * （按工作台权限码过滤），管理各组的每一项按权限码过滤（无可见项的分组头自动隐藏），
 * 无 admin:access 的用户看到的就是纯使用端。
 *
 * URL 保持 /space/* 与 /admin/* 不变（页内跳转、深链、面包屑零迁移），
 * 只统一壳。登录后按权限落首个可用菜单（lib/navigation.ts 的 firstAllowedPath），
 * 管理员经侧边栏管理组进入。
 * 2026-09-21 细粒度化：每个菜单子项都有独立权限码（space:agents / space:schedules /
 * space:models / space:knowledge / space:skills / agent:menu / resource:menu …），
 * 权限清单由 OAuth 登录下发，未持有的码对应菜单隐藏、深链由 ProtectedRoute 拦截。
 * 菜单表本体已抽到 lib/navigation.ts（与 ProtectedRoute / 登录页共享，作为
 * 「按权限计算默认落点」的单一事实来源）。
 */
export function AppLayout() {
	const { user, logout } = useAuth();
	const navigate = useNavigate();
	const { pathname } = useLocation();
	const { t } = useTranslation();

	// 与 PermissionGuard 保持同语义：无用户上下文时一律视为不可见
	const can = (permissions: string[]) =>
		!!user && permissions.every((code) => user.permissions.includes(code));

	// 面包屑：取前缀命中的最长项（/admin/agents 命中 /admin/agents/new 等子路由）
	const matched = ALL_ITEMS.filter((item) => pathname.startsWith(item.to));
	const active = matched.length
		? matched.reduce((a, b) => (b.to.length > a.to.length ? b : a))
		: undefined;

	const isAdminPath = pathname.startsWith('/admin');
	// 「管理员」Badge 与管理菜单同源：能进管理端才标识（原按 role 判断，与权限码体系割裂）
	const isAdminUser = !!user && user.permissions.includes('admin:access');

	const renderNavLink = (item: NavItem) => {
		const Icon = item.icon;
		return (
			<NavLink
				key={item.to}
				to={item.to}
				end={item.end}
				className={({ isActive }) =>
					cn(
						'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-[background-color,color,box-shadow] duration-150 ease-out-quart',
						isActive
							? 'bg-white font-medium text-ink-900 shadow-1 dark:bg-ink-200 dark:text-white'
							: 'text-ink-500 hover:bg-ink-100 hover:text-ink-900',
					)
				}
			>
				<Icon className="size-4" />
				<span className="flex-1 truncate">{t(item.labelKey)}</span>
			</NavLink>
		);
	};

	return (
		<div className="h-screen flex bg-canvas">
			<a
				href="#main"
				className="sr-only rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow-3 focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50"
			>
				{t('spaceNav.skip_to_main')}
			</a>
			<aside className="flex w-[232px] shrink-0 flex-col border-r border-ink-200 bg-ink-050">
				<div className="flex h-14 shrink-0 items-center gap-2 border-b border-ink-200 px-4">
					<img
						src="/logo.png"
						alt=""
						className="size-7 shrink-0 object-contain"
					/>
					<span className="truncate font-semibold tracking-[-0.01em]">
						{t('common.app_title')}
					</span>
				</div>

				{/* 统一菜单：工作台组 + 管理各组，全部按权限码过滤（组内无可见项则整组隐藏） */}
				<nav className="shrink-0 space-y-0.5 p-2">
					{NAV_SECTIONS.map((section) => {
						const visibleItems = section.items.filter((item) => can(item.permissions));
						if (visibleItems.length === 0) return null;
						return (
							<div key={section.key} className="pt-2 first:pt-0.5">
								<div className="px-3 pb-1 text-[11px] font-medium uppercase tracking-[0.06em] text-ink-400">
									{t(section.key)}
								</div>
								<div className="space-y-0.5">{visibleItems.map(renderNavLink)}</div>
							</div>
						);
					})}
				</nav>

			{/* 会话树：恒渲染（2026-09-19 原按 isSpacePath 条件渲染，切到管理菜单
			    整块卸载、「对话」入口消失）。useConversationTree 无路径依赖，管理页
			    挂载只是多拉一次会话列表，接口同为登录态会话域接口，无权限问题。 */}
			<ChatTreeSection />

				<div className="mt-auto flex shrink-0 items-center gap-1.5 border-t border-ink-200 p-3">
					<span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
						{user?.username}
					</span>
					{isAdminUser && <Badge variant="secondary">{t('spaceNav.admin_badge')}</Badge>}
					<NotificationBell />
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={t('spaceNav.settings')}
								onClick={() => navigate('/space/settings')}
							>
								<Settings className="size-4" />
							</Button>
						</TooltipTrigger>
						<TooltipContent side="top">{t('spaceNav.settings')}</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="icon-sm"
								aria-label={t('spaceNav.logout')}
								onClick={() => {
									logout();
									navigate('/login');
								}}
							>
								<LogOut className="size-4" />
							</Button>
						</TooltipTrigger>
						<TooltipContent side="top">{t('spaceNav.logout')}</TooltipContent>
					</Tooltip>
				</div>
			</aside>
			{/* 内容区 flex-col：管理路径带 h-14 面包屑顶栏（shrink-0），使用端页面自带页头
			    无顶栏；下方 wrapper flex-1 min-h-0 承载页面级滚动，保证 ChatPage 这类
			    「消息区独立滚动」页面的 h-full 可解析。 */}
			<main id="main" tabIndex={-1} className="flex flex-1 flex-col overflow-hidden">
				{isAdminPath && (
					<div className="flex h-14 shrink-0 items-center border-b border-ink-200 bg-canvas px-6">
						{active ? (
							<nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm">
								{active.sectionKey && (
									<>
										<span className="text-ink-400">{t(active.sectionKey)}</span>
										<span className="text-ink-300">›</span>
									</>
								)}
								<span className="font-medium text-ink-900">{t(active.labelKey)}</span>
							</nav>
						) : (
							<span className="text-sm font-medium text-ink-900">
								{t('adminNav.section_agents')}
							</span>
						)}
					</div>
				)}
				<div className="min-h-0 flex-1 overflow-auto">
					<PageTransition routeKey={pathname}>
						<Outlet />
					</PageTransition>
				</div>
			</main>
		</div>
	);
}
