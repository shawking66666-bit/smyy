import { client } from './client';
import type { UserInfoResponse } from './types';

export interface TokenResponse {
	accessToken: string;
	refreshToken: string;
	tokenType: string;
	userId: string;
	username: string;
	role: string;
	permissions: string[];
}

export interface RegisterRequest {
	username: string;
	password: string;
	role?: string;
}

export interface LoginUrlResponse {
	loginUrl: string;
	state: string;
	redirectUri: string;
}

export interface OAuthCallbackRequest {
	code: string;
	state: string;
}

/**
 * Auth API — login, current user, refresh, register.
 */
export const authApi = {
	/**
	 * JSON login with username + password.
	 *
	 * Stores the resulting tokens in localStorage on success.
	 */
	login: async (username: string, password: string): Promise<TokenResponse> => {
		const tokens = await client.post<TokenResponse>(
			'/api/auth/login',
			{ username, password },
			undefined,
			{ silent: true },
		);

		// Persist tokens
		localStorage.setItem('access_token', tokens.accessToken);
		localStorage.setItem('refresh_token', tokens.refreshToken);
		localStorage.setItem(
			'user_info',
			JSON.stringify({
				userId: tokens.userId,
				username: tokens.username,
				role: tokens.role,
				// 保存登录时返回的权限码；异常缺失时降级为空数组，避免权限判断报错。
				permissions: Array.isArray(tokens.permissions) ? tokens.permissions : [],
			}),
		);
		// 本地冗余副本（供 getUserId() 兜底读取）；后端身份只认 JWT，不再作为请求头发送
		localStorage.setItem('user_id', tokens.userId);
		// username kept only for display purposes
		localStorage.setItem('username', tokens.username);

		return tokens;
	},

	/** Get the current authenticated user's info. */
	me: () => client.get<UserInfoResponse>('/api/auth/me'),

	/** Refresh the access token using the stored refresh token. */
	refresh: async (): Promise<TokenResponse> => {
		const refreshToken = localStorage.getItem('refresh_token');
		if (!refreshToken) throw new Error('No refresh token');

		const tokens = await client.post<TokenResponse>(
			'/api/auth/refresh',
			{ refreshToken },
			undefined,
			{ silent: true },
		);

		// Persist new tokens
		localStorage.setItem('access_token', tokens.accessToken);
		localStorage.setItem('refresh_token', tokens.refreshToken);
		localStorage.setItem(
			'user_info',
			JSON.stringify({
				userId: tokens.userId,
				username: tokens.username,
				role: tokens.role,
				// 刷新 Token 时同步更新权限码，避免继续使用旧权限
				permissions: Array.isArray(tokens.permissions) ? tokens.permissions : [],
			}),
		);
		localStorage.setItem('user_id', tokens.userId);

		return tokens;
	},

	/** Register a new user (developer only). */
	register: (body: RegisterRequest) =>
		client.post<UserInfoResponse>('/api/auth/register', body),

	/** Get OAuth2.0 login URL (Authorization Code + PKCE). */
	getOAuthLoginUrl: () => client.get<LoginUrlResponse>('/api/auth/oauth/login'),

	/** OAuth2.0 callback: exchange code for local JWT. */
	oauthCallback: async (code: string, state: string): Promise<TokenResponse> => {
		const tokens = await client.post<TokenResponse>('/api/auth/callback', {
			code,
			state,
		});

		// Persist tokens
		localStorage.setItem('access_token', tokens.accessToken);
		localStorage.setItem('refresh_token', tokens.refreshToken);
		localStorage.setItem(
			'user_info',
			JSON.stringify({
				userId: tokens.userId,
				username: tokens.username,
				role: tokens.role,
				// OAuth 登录与密码登录保持一致，统一保存权限码。
				permissions: Array.isArray(tokens.permissions) ? tokens.permissions : [],
			}),
		);
		localStorage.setItem('user_id', tokens.userId);
		localStorage.setItem('username', tokens.username);

		return tokens;
	},

	/** Log out: call the backend endpoint then clear all auth state. */
	logout: async () => {
		try {
			await client.post<void>('/api/auth/logout', undefined, undefined, {
				silent: true,
			});
		} catch {
			// Network errors are fine — we still clear local state.
		}
		localStorage.removeItem('access_token');
		localStorage.removeItem('refresh_token');
		localStorage.removeItem('user_info');
		localStorage.removeItem('user_id');
		localStorage.removeItem('username');
	},

	/** Get stored user info (without an API call). */
	/** 从本地缓存读取用户信息，并将权限码规范化为 string[]。 */
	getStoredUser: (): { userId: string; username: string; role: string; permissions: string[]; } | null => {
		const raw = localStorage.getItem('user_info');
		if (!raw) return null;
		try {
			const parsed = JSON.parse(raw) as {
				userId?: string;
				username?: string;
				role?: string;
				permissions?: unknown;
			};
			// 关键身份字段缺失时视为无效缓存
			if(!parsed.userId || !parsed.username || !parsed.role ) {
				return null;
			}

			return {
				userId: parsed.userId,
				username: parsed.username,
				role: parsed.role,
				// 防止缓存被篡改或旧版本缓存没有 permissions 字段
				permissions: Array.isArray(parsed.permissions) ? parsed.permissions.filter(
					(permission): permission is string => typeof permission === 'string',
				):[],
			};

		} catch {
			return null;
		}
	},
};
