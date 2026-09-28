import { toast } from 'sonner';

/**
 * Return the canonical user identifier (UUID) for API requests.
 *
 * Priority:
 * 1. `user_info.userId` — the UUID returned by the backend at login time.
 *    This is the authoritative identifier used by both JWT (sub claim) and
 *    the agentscope storage layer (Redis key namespace).
 * 2. Fallback to `username` only when no JWT-based login has occurred
 *    (dev-mode / backward compat).
 */
export const getUserId = (): string => {
	// 1. Dedicated user_id key (set at login / OAuth callback / refresh)
	const uid = localStorage.getItem('user_id');
	if (uid) return uid;
	// 2. Fallback: extract from user_info JSON
	const raw = localStorage.getItem('user_info');
	if (raw) {
		try {
			// New sessions store `userId`; legacy sessions used `user_id`.
			const info = JSON.parse(raw) as { userId?: string; user_id?: string };
			const uid = info.userId ?? info.user_id;
			if (uid) return uid;
		} catch { /* fall through */ }
	}
	// 3. Last resort: username (dev-mode / backward compat)
	return localStorage.getItem('username') ?? '';
};

// ── JWT token helpers ──────────────────────────────────────────────────────
export const getAccessToken = () => localStorage.getItem('access_token') ?? '';
export const isAuthenticated = () => !!localStorage.getItem('access_token');

/**
 * Decode the JWT `exp` claim (seconds since epoch) into epoch millis.
 * Returns null when the token is missing or unparseable.
 */
export const getAccessTokenExpiryMillis = (): number | null => {
	const token = getAccessToken();
	if (!token) return null;
	try {
		const payload = JSON.parse(atob(token.split('.')[1])) as { exp?: number };
		if (typeof payload?.exp === 'number') return payload.exp * 1000;
	} catch {
		// malformed token — treat as unknown, let the backend 401
	}
	return null;
};

/** True when a stored access token is present and already expired. */
export const isAccessTokenExpired = (): boolean => {
	const exp = getAccessTokenExpiryMillis();
	if (exp == null) return false;
	return Date.now() >= exp;
};

/** Clear all auth state and redirect to /login (if not already there). */
export function clearAuthAndRedirect() {
	localStorage.removeItem('access_token');
	localStorage.removeItem('refresh_token');
	localStorage.removeItem('user_info');
	if (window.location.pathname !== '/login') {
		window.location.href = '/login';
	}
}

// ── 401 / 过期自动刷新 ──────────────────────────────────────────────────────
/**
 * 正在进行的 refresh 请求（并发去重）。多个 401/过期请求同时触发时共享同一次
 * 刷新，换新后的 token 对所有等待方生效；结束后复位以便下次刷新。
 */
let refreshInFlight: Promise<boolean> | null = null;

/**
 * 用 refresh_token 调用 /api/auth/refresh 换新并写入 localStorage。
 * 返回 true 表示换新成功；无 refresh_token、服务端拒绝或网络失败均返回 false。
 * 仅用于非 auth 接口的失败重试，login/refresh 等认证接口不会经过本函数。
 */
async function refreshAccessToken(): Promise<boolean> {
	if (!refreshInFlight) {
		refreshInFlight = (async () => {
			const refreshToken = localStorage.getItem('refresh_token');
			if (!refreshToken) return false;
			try {
				const res = await fetch('/api/auth/refresh', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ refreshToken }),
				});
				if (!res.ok) return false;
				const tokens = (await res.json()) as {
					accessToken: string;
					refreshToken?: string;
					userId?: string;
					username?: string;
					role?: string;
					permissions?: string[];
				};
				// console.log(tokens.permissions);
				if (!tokens.accessToken) return false;
				localStorage.setItem('access_token', tokens.accessToken);
				if (tokens.refreshToken) localStorage.setItem('refresh_token', tokens.refreshToken);
				if (tokens.userId) {
					localStorage.setItem('user_id', tokens.userId);
					localStorage.setItem(
						'user_info',
						JSON.stringify({
							userId: tokens.userId,
							username: tokens.username ?? '',
							role: tokens.role ?? '',
							permissions: Array.isArray(tokens.permissions) ? tokens.permissions : [],
						}),
					);
					if (tokens.username) localStorage.setItem('username', tokens.username);
				}
				return true;
			} catch {
				// fetch 抛错（网络不可达等）按刷新失败处理，由调用方决定是否登出
				return false;
			} finally {
				refreshInFlight = null;
			}
		})();
	}
	return refreshInFlight;
}

/**
 * access token 失效（本地过期或收到服务器 401）时的统一处理：
 * 先尝试刷新换新；刷新失败则清空本地会话并跳转登录页。
 */
export async function ensureFreshToken(): Promise<boolean> {
	const refreshed = await refreshAccessToken();
	if (!refreshed) clearAuthAndRedirect();
	return refreshed;
}

/**
 * Structured error thrown for non-2xx HTTP responses.
 * `message` contains the human-readable detail extracted from the backend.
 */
export class ApiError extends Error {
	readonly status: number;
	readonly detail: string;

	constructor(status: number, detail: string) {
		super(detail);
		this.name = 'ApiError';
		this.status = status;
		this.detail = detail;
	}
}

interface RequestOptions {
	method?: string;
	body?: unknown;
	params?: Record<string, string>;
	/** When true, suppresses the automatic error toast. Useful when the caller shows its own inline error UI. */
	silent?: boolean;
	signal?: AbortSignal;
	/** Gives up after this many ms and reports {@link TIMEOUT_STATUS}. Off by default — a streaming chat is meant to stay open. */
	timeoutMs?: number;
	/** Skip the Authorization header (e.g. health probes that don't need auth). */
	skipAuth?: boolean;
}

/** Reported when `timeoutMs` elapses. Real 408s come from a server, so either way the request did not complete in time. */
export const TIMEOUT_STATUS = 408;

function buildHeaders(hasBody: boolean, skipAuth?: boolean): Record<string, string> {
	const headers: Record<string, string> = {};

	if (skipAuth) {
		if (hasBody) headers['Content-Type'] = 'application/json';
		return headers;
	}

	// 仅支持 JWT 认证：不发送任何身份头兜底，无 token 即匿名请求
	const token = getAccessToken();
	if (token) {
		headers['Authorization'] = `Bearer ${token}`;
	}

	if (hasBody) headers['Content-Type'] = 'application/json';
	return headers;
}

/** Parse the response body and extract the error message (FastAPI `detail` or Spring `message`). */
async function extractErrorDetail(res: Response): Promise<string> {
	const text = await res.text();
	try {
		const json = JSON.parse(text) as { detail?: unknown; message?: unknown };
		if (typeof json.detail === 'string') return json.detail;
		if (json.detail !== undefined) return JSON.stringify(json.detail);
		if (typeof json.message === 'string') return json.message;
		if (json.message !== undefined) return JSON.stringify(json.message);
	} catch {
		// not JSON – fall through
	}
	return text || res.statusText;
}

async function streamRequest(path: string, options: RequestOptions = {}): Promise<Response> {
	const {
		method = 'GET',
		body,
		params,
		signal,
		silent = false,
		timeoutMs,
		skipAuth,
	} = options;
	const url = new URL(path, window.location.origin);
	if (params) {
		Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
	}

	// AbortSignal.timeout aborts with a TimeoutError, which is what lets the
	// catch below tell "too slow" apart from the caller's own cancellation.
	const deadline = timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined;
	const combined =
		deadline && signal ? AbortSignal.any([signal, deadline]) : (deadline ?? signal);

	const isAuthPath = path.startsWith('/api/auth/');
	const doFetch = (): Promise<Response> =>
		fetch(url.toString(), {
			method,
			headers: buildHeaders(body !== undefined, skipAuth),
			body: body ? JSON.stringify(body) : undefined,
			signal: combined,
		});

	// 本地先校验 token 时效：已过期（非 auth 端点）先尝试静默刷新换新，
	// 避免携带过期 token 请求后空等服务端 401；刷新失败会清空会话并跳转登录页。
	// 登录/刷新等公开 auth 端点跳过（它们负责换取新 token）。
	if (!skipAuth && !isAuthPath && isAccessTokenExpired()) {
		if (!(await ensureFreshToken())) {
			throw new ApiError(401, '登录已过期，请重新登录');
		}
	}

	let res: Response;
	try {
		res = await doFetch();
	} catch (e) {
		// An abort is the caller's own doing — pass it through untouched.
		if (e instanceof DOMException && e.name === 'AbortError') throw e;
		// A server that accepts the connection then stalls would otherwise
		// leave the caller waiting forever.
		const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
		// Otherwise fetch only rejects when the request never reached the
		// server: wrong address, DNS failure, refused connection, blocked
		// preflight. Status 0 distinguishes that from any HTTP-level failure.
		const error = timedOut
			? new ApiError(TIMEOUT_STATUS, 'The server took too long to respond.')
			: new ApiError(
					0,
					'Cannot reach the server. Check the server address and your network.',
				);
		if (!silent) toast.error(error.detail);
		throw error;
	}

	// access token 过期（服务端 401）：刷新换新后重放一次（并发去重）。
	// 认证接口自身不重试（login/refresh 负责换取新 token）；刷新失败时
	// ensureFreshToken 已清空会话并跳转登录页。
	if (res.status === 401 && !skipAuth && !isAuthPath) {
		if (!(await ensureFreshToken())) {
			throw new ApiError(401, '登录已过期，请重新登录');
		}
		try {
			res = await doFetch();
		} catch (e) {
			if (e instanceof DOMException && e.name === 'AbortError') throw e;
			const timedOut = e instanceof DOMException && e.name === 'TimeoutError';
			const error = timedOut
				? new ApiError(TIMEOUT_STATUS, 'The server took too long to respond.')
				: new ApiError(
						0,
						'Cannot reach the server. Check the server address and your network.',
					);
			if (!silent) toast.error(error.detail);
			throw error;
		}
	}

	if (!res.ok) {
		const detail = await extractErrorDetail(res);
		const error = new ApiError(res.status, detail);

		// 403 表示用户已经登录但没有操作权限。
		// 此处只提示无权限，不刷新 Token、不清理登录状态，也不跳转登录页。
		if (res.status === 403) {
			if (!silent) {
				toast.error('无权限',{
					id: 'api-permission-denied',  //避免多个并发请求同时返回 403 时弹出大量重复 Toast
					description: detail || '当前账号没有执行此操作的权限',
				});
			}
			throw error;
		}

        // 其他错误继续显示后端返回的具体信息。
		if (!silent) {
			toast.error(detail);
		}
		throw error;
	}

	return res;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
	const res = await streamRequest(path, options);
	if (res.status === 204) return undefined as T;
	return res.json() as Promise<T>;
}

export const client = {
	get: <T>(
		path: string,
		params?: Record<string, string>,
		options?: { silent?: boolean; timeoutMs?: number; skipAuth?: boolean },
	) => request<T>(path, { method: 'GET', params, ...options }),
	post: <T>(
		path: string,
		body?: unknown,
		params?: Record<string, string>,
		options?: { silent?: boolean },
	) => request<T>(path, { method: 'POST', body, params, silent: options?.silent }),
	put: <T>(
		path: string,
		body?: unknown,
		params?: Record<string, string>,
		options?: { silent?: boolean },
	) => request<T>(path, { method: 'PUT', body, params, silent: options?.silent }),
	patch: <T>(
		path: string,
		body?: unknown,
		params?: Record<string, string>,
		options?: { silent?: boolean },
	) => request<T>(path, { method: 'PATCH', body, params, silent: options?.silent }),
	delete: <T = void>(path: string, params?: Record<string, string>) =>
		request<T>(path, { method: 'DELETE', params }),
	stream: (path: string, options?: RequestOptions) => streamRequest(path, options),
};
