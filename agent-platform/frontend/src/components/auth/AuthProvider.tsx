import { createContext, useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { authApi } from '@/api/auth';
import type { TokenResponse } from '@/api/auth';

export interface AuthUser {
	userId: string;
	username: string;
	role: 'admin' | 'developer' | 'end_user' | string;
	/** 当前用户拥有的权限码列表。 */
	permissions: string[];
}

export interface AuthContextValue {
	user: AuthUser | null;
	loading: boolean;
	isAuthenticated: boolean;
	login: (username: string, password: string) => Promise<AuthUser>;
	logout: () => void;
	refreshUser: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

interface Props {
	children: ReactNode;
}

function tokensToUser(tokens: TokenResponse): AuthUser {
	return {
		userId: tokens.userId,
		username: tokens.username,
		role: tokens.role,
		// 接口异常缺失权限字段时降级为空数组，避免后续权限判断报错。
		permissions: Array.isArray(tokens.permissions) ? tokens.permissions : [],
	};
}

/**
 * Auth provider — 后端真实认证（对接 Spring Boot /api/auth/*）：
 * 用户名密码登录换取 JWT（access + refresh），用户信息持久化在 localStorage，
 * access token 过期后由各调用方通过 authApi.refresh() 换新。
 */
export function AuthProvider({ children }: Props) {
	const [user, setUser] = useState<AuthUser | null>(() => {
		try {
			const raw = localStorage.getItem('user_info');
			if (raw) {
				// 兼容旧版本地角色登录的会话数据（无 token，要求重新登录）；
				// 旧会话以 `user_id` 存储，新会话统一为 `userId`。
				const info = JSON.parse(raw) as Partial<AuthUser> & {
					user_id?: string;
				};
				const normalized: AuthUser | null =
					info.userId != null || info.user_id != null
						? {
								userId: info.userId ?? info.user_id!,
								username: info.username ?? '',
								role: info.role ?? 'developer',
						        permissions: Array.isArray(info.permissions) ? info.permissions : [],
							}
						: null;
				if (normalized && localStorage.getItem('access_token')) return normalized;
			}
			const legacy = localStorage.getItem('agentscope_user');
			if (legacy) {
				const info = JSON.parse(legacy) as { user_id?: string } & Partial<AuthUser>;
				return {
					userId: info.userId ?? info.user_id ?? '',
					username: info.username ?? '',
					role: info.role ?? 'developer',
					// 旧版角色会话通常没有权限码，统一降级为空数组。
					permissions: Array.isArray(info.permissions)
						? info.permissions
						: [],
				};
			}
			return null;
		} catch {
			return null;
		}
	});

	const login = useCallback(async (username: string, password: string): Promise<AuthUser> => {
		const tokens = await authApi.login(username, password);
		const u = tokensToUser(tokens);
		setUser(u);
		return u;
	}, []);

	const logout = useCallback(() => {
		void authApi.logout();
		localStorage.removeItem('agentscope_user');
		setUser(null);
	}, []);

	const refreshUser = useCallback(async () => {
		if (!localStorage.getItem('access_token')) return;
		try {
			const info = await authApi.me();
			const u: AuthUser = {
				userId: info.userId,
				username: info.username,
				role: info.role,
				// 用户信息重新同步时，同时更新最新权限码。
				permissions: Array.isArray(info.permissions)
					? info.permissions
					: [],
			};
			setUser(u);
		} catch {
			// token 失效时尝试静默刷新
			try {
				const tokens = await authApi.refresh();
				setUser(tokensToUser(tokens));
			} catch {
				setUser(null);
			}
		}
	}, []);

	const value = useMemo<AuthContextValue>(
		() => ({
			user,
			loading: false,
			isAuthenticated: !!user,
			login,
			logout,
			refreshUser,
		}),
		[user, login, logout, refreshUser],
	);

	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
