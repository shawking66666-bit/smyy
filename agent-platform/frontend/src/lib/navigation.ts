import {
	BookText,
	Bot,
	Cable,
	CalendarClock,
	KeyRound,
	LibraryBig,
	Package,
	Plug,
	Store,
	Tag,
	Wrench,
} from 'lucide-react';

/**
 * 侧边栏菜单表（单一事实来源）：
 * - AppLayout 据此渲染菜单并按权限码过滤；
 * - ProtectedRoute / 登录页 / 根路径跳转据此计算「用户首个可用路由」。
 * 权限清单由 OAuth 登录下发，未持有的码对应菜单隐藏、深链由 ProtectedRoute 拦截。
 */
export interface NavItem {
	to: string;
	labelKey: string;
	icon: typeof Bot;
	permissions: string[];
	/** 精确匹配（/space 是对话页 /space/chat 的前缀，必须 end 才不高亮）。 */
	end?: boolean;
}

export interface NavSection {
	key: string;
	items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
	{
		// 工作台：按权限清单同时校验父级权限和具体菜单权限
		key: 'spaceNav.section_workspace',
		items: [
			{
				to: '/space',
				labelKey: 'spaceNav.market',
				icon: Store,
				permissions: ['space:index', 'space:agents'],
				end: true,
			},
			{
				to: '/space/schedules',
				labelKey: 'spaceNav.schedules',
				icon: CalendarClock,
				permissions: ['space:index', 'space:schedules'],
			},
			{
				// 我的模型：个人归属的模型凭证（对话选模型的「自定义模型」来源）
				to: '/space/models',
				labelKey: 'spaceNav.models',
				icon: KeyRound,
				permissions: ['space:index', 'space:models'],
			},
			{
				// 我的知识库：个人库入口（scope=PERSONAL）；管理端「平台知识库」与其对应
				to: '/space/knowledge',
				labelKey: 'spaceNav.knowledge',
				icon: LibraryBig,
				permissions: ['space:index', 'space:knowledge'],
			},
			{
				// 我的技能：平台技能库迁入工作台（原 /admin/skills，2026-09-20）；
				// 列表 GET 全员可读，新建/编辑按钮按 skill:* 权限码显隐
				to: '/space/skills',
				labelKey: 'spaceNav.skills',
				icon: Wrench,
				permissions: ['space:index', 'space:skills'],
			},
		],
	},
	{
		key: 'adminNav.section_agents',
		items: [
			{
				to: '/admin/agents',
				labelKey: 'adminNav.agents',
				icon: Bot,
				permissions: ['admin:access', 'agent:menu'],
			},
			{
				// 标签管理：封闭标签集（/api/admin/tags 按 admin:access 收口，与路由守卫同口径）
				to: '/admin/tags',
				labelKey: 'adminNav.tags',
				icon: Tag,
				permissions: ['admin:access'],
			},
		],
	},
	{
		key: 'adminNav.section_resources',
		items: [
			{
				to: '/admin/skill-hub',
				labelKey: 'adminNav.skill_hub',
				icon: BookText,
				permissions: ['admin:access', 'resource:menu', 'skills:hub'],
			},
			{
				to: '/admin/tools',
				labelKey: 'adminNav.tools',
				icon: Package,
				permissions: ['admin:access', 'resource:menu', 'tool:manage'],
			},
			{
				to: '/admin/mcp',
				labelKey: 'adminNav.mcp',
				icon: Plug,
				permissions: ['admin:access', 'resource:menu', 'mcp:manage'],
			},
			{
				// 平台知识库：scope=PLATFORM 的共享库（个人库入口在工作台组）
				to: '/admin/knowledge',
				labelKey: 'adminNav.knowledge',
				icon: LibraryBig,
				permissions: ['admin:access', 'resource:menu', 'knowledge:manage'],
			},
		],
	},
	{
		key: 'adminNav.section_integration',
		items: [
			{
				to: '/admin/channels',
				labelKey: 'adminNav.channels',
				icon: Cable,
				permissions: ['admin:access', 'admin:integration', 'channel:manage'],
			},
		],
	},
	{
		key: 'adminNav.section_system',
		items: [
			{
				to: '/admin/credentials',
				labelKey: 'adminNav.credentials',
				icon: KeyRound,
				permissions: ['admin:access', 'admin:system', 'credential:manage'],
			},
		],
	},
];

/** 面包屑用扁平清单（携带所属分组）。 */
export const ALL_ITEMS: Array<NavItem & { sectionKey?: string }> = NAV_SECTIONS.flatMap((section) =>
	section.items.map((item) => ({ ...item, sectionKey: section.key })),
);

/**
 * 任意一个菜单都进不去时的兜底落点：个人设置页。
 * 该路由只要求登录、无权限码守卫，保证权限不足跳转不会形成重定向环。
 */
export const FALLBACK_ROUTE = '/space/settings';

/**
 * 计算用户登录后的默认落点：按菜单顺序返回首个权限全满足的路由。
 * 无任何可用菜单时回落到个人设置页（FALLBACK_ROUTE）。
 */
export function firstAllowedPath(permissions: string[] | undefined | null): string {
	if (permissions && permissions.length > 0) {
		for (const section of NAV_SECTIONS) {
			for (const item of section.items) {
				if (item.permissions.every((code) => permissions.includes(code))) {
					return item.to;
				}
			}
		}
	}
	return FALLBACK_ROUTE;
}
