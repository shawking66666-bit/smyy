/**
 * 统一 HTTP 客户端
 *
 * 设计沿用既有范式（跨项目验证过的「难写件」）：
 * - 自动携带 `Authorization: Bearer <access_token>`
 * - 本地预判 token 过期 → 先静默 refresh 再发业务请求
 * - 服务端 401 → refresh 后重放一次（并发请求共享同一次刷新，避免刷爆）
 * - refresh 也失败 → 清空本地会话，交由上层处理
 *
 * 双 token（2026-10-21）：智能体侧（8084）与业务侧（8080）是两套部署，
 * JWT 密钥不同、同账号的 userId 也不同 ⇒ 一个 token 打不通两边。
 * 按请求路径前缀判定通道，各带各的 token、各刷各的 refresh。
 *
 * ⚠️ 后端未配置 CORS，浏览器直连 :8080 会被跨域拦死。
 *    所有请求必须经 Vite 代理（vite.config.ts 的 `/api` `/agui`）以同源方式发出。
 */

export type AuthMode = 'mock' | 'real'

const rawMode = import.meta.env.VITE_AUTH_MODE as string | undefined
export const AUTH_MODE: AuthMode = rawMode === 'mock' ? 'mock' : 'real'

/** 业务侧通道（8080）/ 智能体侧通道（8084） */
export type TokenChannel = 'biz' | 'agent'

/**
 * 首页只展示案例卡片，不读会话状态或产物。
 *
 * run-status / artifacts 这类探针会被工作台的定时与恢复路径复用；从工作台切回
 * 首页后，残留监听仍可能在后台发请求。这里按路由在 API 出口统一拦住，
 * /work、/mine、/sandbox、/p 等真正要用会话数据的页面不受影响。
 */
export function isHomeRoute(): boolean {
  if (typeof window === 'undefined') return false
  const loc = window.location
  const raw = typeof loc.hash === 'string' && loc.hash.startsWith('#') ? loc.hash.slice(1) : loc.pathname
  if (typeof raw !== 'string') return false
  const path = raw.split('?')[0].split('#')[0]
  return path === '/' || path === ''
}

export const TOKEN_KEY = 'access_token'
export const REFRESH_TOKEN_KEY = 'refresh_token'
export const USER_ID_KEY = 'user_id'
export const USER_INFO_KEY = 'user_info'

/**
 * 统一认证下发的 OAuth2 access_token（登录/授权码回调时随 TokenResponse 一起返回）。
 *
 * <p>数模演易业务后端（agents-backend-smyy）的 `@RequirePermission` 按 scope 查权限码时，
 * 必须用这个凭证向认证中心换权限码 —— 本地 JWT 里只有角色和 `admin_access` 位，
 * 没有 40 个业务权限码。丢了这个 token，带注解的接口就全部 503。</p>
 */
export const OAUTH_TOKEN_KEY = 'oauth_access_token'

/** 需要透传 OAuth2 凭证的后端前缀（数模演易业务后端） */
const SMYY_PATH_PREFIX = '/api/smyy'

export const getOAuthToken = (): string => localStorage.getItem(OAUTH_TOKEN_KEY) ?? ''

/**
 * 落盘 OAuth2 凭证：只在拿到新凭证时覆盖。
 * refresh 响应通常不带它（刷新 JWT 不会续签 OAuth2），传空值绝不能把旧凭证抹掉。
 */
export function saveOAuthToken(token?: string): void {
  if (token) localStorage.setItem(OAUTH_TOKEN_KEY, token)
}

/** 智能体侧独立存一份，与业务侧互不覆盖 */
export const AGENT_TOKEN_KEY = 'agent_access_token'
export const AGENT_REFRESH_TOKEN_KEY = 'agent_refresh_token'
export const AGENT_USER_ID_KEY = 'agent_user_id'

/**
 * 走智能体后端的路径前缀 —— 必须与 vite.config.ts 的 proxyOptions 逐条对齐，
 * 漏一条就会带着业务 token 打过去、恒 401。
 */
const AGENT_PATH_PREFIXES = ['/agui', '/api/agents', '/api/agui-events', '/api/notify', '/api/config/upload-policy'] as const

/**
 * 智能体侧认证端点前缀。
 * 统一走 `/agent-auth`（dev 由 vite proxy、生产由 nginx 重写到智能体的 `/api/auth`）。
 * 目标环境没配这条规则时（比如生产同源部署），请求会 404 或被 SPA 兜底成 HTML，
 * 登录编排据此自动回落到「复用业务 token」—— 所以不需要按 dev/prod 分支，也不需要额外构建参数。
 * `VITE_AGENT_AUTH_BASE` 可覆盖。
 */
export const AGENT_AUTH_BASE =
  (import.meta.env.VITE_AGENT_AUTH_BASE as string | undefined) || '/agent-auth'

/**
 * 是否启用独立的 agent token 通道。
 * 默认开：登录时尽力给智能体侧单签一份，签不出来就复用业务 token。
 * 这样「两套后端」与「同源一套后端」两种拓扑都不用改配置。
 * `VITE_DUAL_TOKEN=0` 是逃生舱（强制全走业务 token）。
 */
export const DUAL_TOKEN = (import.meta.env.VITE_DUAL_TOKEN as string | undefined) !== '0'

/** 该通道实际使用的存储键（DUAL_TOKEN 关闭时全部指向业务键） */
const keyOf = (channel: TokenChannel): string =>
  channel === 'agent' && DUAL_TOKEN ? AGENT_TOKEN_KEY : TOKEN_KEY
const refreshKeyOf = (channel: TokenChannel): string =>
  channel === 'agent' && DUAL_TOKEN ? AGENT_REFRESH_TOKEN_KEY : REFRESH_TOKEN_KEY

/** 按路径判定该带哪套 token */
export function channelOf(path: string): TokenChannel {
  const hit = AGENT_PATH_PREFIXES.some(
    (p) => path === p || path.startsWith(`${p}/`) || path.startsWith(`${p}?`),
  )
  return hit ? 'agent' : 'biz'
}


/** 非 2xx 响应统一抛出的错误，`message` 已尽量取后端可读文案 */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

// ── Token 读写 ─────────────────────────────────────────────────────────────
export const getAccessToken = (channel: TokenChannel = 'biz'): string =>
  localStorage.getItem(keyOf(channel)) ?? ''
export const getRefreshToken = (channel: TokenChannel = 'biz'): string =>
  localStorage.getItem(refreshKeyOf(channel)) ?? ''

export function saveTokens(accessToken: string, refreshToken: string, channel: TokenChannel = 'biz'): void {
  localStorage.setItem(keyOf(channel), accessToken)
  if (refreshToken) localStorage.setItem(refreshKeyOf(channel), refreshToken)
}

/** 清智能体侧的 token（不影响业务侧登录态） */
export function clearAgentTokens(): void {
  localStorage.removeItem(AGENT_TOKEN_KEY)
  localStorage.removeItem(AGENT_REFRESH_TOKEN_KEY)
  localStorage.removeItem(AGENT_USER_ID_KEY)
  notifyAuthIdentityChanged()
}

/** 同标签页的 localStorage 写入不会触发 storage 事件。 */
export function notifyAuthIdentityChanged(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event('smyy:auth-identity-changed'))
  }
}

export function clearTokens(): void {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(REFRESH_TOKEN_KEY)
  localStorage.removeItem(USER_ID_KEY)
  localStorage.removeItem(USER_INFO_KEY)
  localStorage.removeItem(OAUTH_TOKEN_KEY)
  clearAgentTokens()
}

/** 是否已建立智能体会话（有 agent token 即算） */
export const hasAgentSession = (): boolean => !!getAccessToken('agent')

/** 解析 JWT payload（兼容 Base64URL `-`/`_` 与无 `=` 填充的令牌）；无法解析返回 null。 */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  if (!token) return null
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const normalized = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=')
    const parsed = JSON.parse(atob(padded))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** 提前刷新安全窗口：距离过期不足 30 秒时先刷新，避免长时间保存/上传请求发到一半因过期 401。 */
const TOKEN_EXPIRY_SKEW_MS = 30_000
/** 静默保活安全窗口：距离过期不足 2 分钟时主动续签，避免挂机后出现半失效态。 */
const KEEPALIVE_SKEW_MS = 120_000

/** 解析 JWT 的 exp（秒）为毫秒时间戳；无法解析返回 null（交给服务端 401 兜底） */
export function getAccessTokenExpiryMillis(channel: TokenChannel = 'biz'): number | null {
  const payload = decodeJwtPayload(getAccessToken(channel))
  return typeof payload?.exp === 'number' ? payload.exp * 1000 : null
}

/** 已存 token 即将过期（默认 2 分钟窗口；无 token 或无法解析时返回 false） */
export function isAccessTokenExpiringSoon(
  channel: TokenChannel = 'biz',
  skewMs = KEEPALIVE_SKEW_MS,
): boolean {
  const exp = getAccessTokenExpiryMillis(channel)
  if (exp == null) return false
  return Date.now() + skewMs >= exp
}

/** 已存 token 且已过期或即将过期（无 token 或无法解析时返回 false） */
export function isAccessTokenExpired(channel: TokenChannel = 'biz'): boolean {
  return isAccessTokenExpiringSoon(channel, TOKEN_EXPIRY_SKEW_MS)
}

interface CachedUserInfo {
  userId?: string
  username?: string
  role?: string
  permissions?: string[]
}

function readCachedUserInfo(): CachedUserInfo | null {
  try {
    const raw = localStorage.getItem(USER_INFO_KEY)
    if (!raw) return null
    const info = JSON.parse(raw) as CachedUserInfo
    return info && typeof info === 'object' ? info : null
  } catch {
    return null
  }
}

/** 读上一次落盘的权限码（刷新响应不含权限时沿用同账号旧值，避免权限码被清空或跨账号串号） */
function cachedPermissions(expectedUserId?: string): string[] {
  const info = readCachedUserInfo()
  if (!info) return []
  if (expectedUserId && info.userId && info.userId !== expectedUserId) return []
  return Array.isArray(info.permissions) ? info.permissions : []
}

// ── 401 / 过期自动刷新 ──────────────────────────────────────────────────────
type RefreshOutcome = 'ok' | 'rejected' | 'transient'

/** 正在进行的 refresh（按通道去重），多个 401 共享同一次刷新 */
const refreshInFlight: Record<TokenChannel, Promise<RefreshOutcome> | null> = { biz: null, agent: null }
const refreshIdentity: Record<TokenChannel, string> = { biz: '', agent: '' }

/** 刷新端点：业务侧走 `/api/auth/refresh`，智能体侧走它自己的认证前缀 */
const REFRESH_PATH: Record<TokenChannel, string> = {
  biz: '/api/auth/refresh',
  agent: `${AGENT_AUTH_BASE}/refresh`,
}

async function doRefresh(channel: TokenChannel): Promise<RefreshOutcome> {
  const refreshToken = getRefreshToken(channel)
  if (!refreshToken) return 'rejected'

  const sharedWithAgent = DUAL_TOKEN && channel === 'biz' && getRefreshToken('agent') === refreshToken
  const sharedWithBiz = DUAL_TOKEN && channel === 'agent' && getRefreshToken('biz') === refreshToken

  /**
   * 智能体通道先打自己的端点；环境里没有这条路由（生产同源部署）时回落到业务端点。
   * 同源场景下 agent 的 refresh_token 本来就是业务那份的副本，打业务端点必然通。
   */
  const paths = channel === 'agent' ? [REFRESH_PATH.agent, REFRESH_PATH.biz] : [REFRESH_PATH.biz]
  let outcome: 'rejected' | 'transient' = 'transient'

  for (const path of paths) {
    try {
      /* 智能体侧 refresh 端点在部分环境不可达（nginx 未配 /agent-auth 重写），
         第一跳挂起时要等满超时才回落业务端点 —— 收紧到 5s，别拖慢会话恢复 */
      const tokens = (await rawFetch(path, {
        method: 'POST',
        body: { refreshToken },
        skipAuth: true,
        timeoutMs: 5000,
      }).then((res) => {
        if (!res.ok) throw new ApiError(res.status, 'refresh 失败')
        return res.json()
      })) as {
        accessToken: string
        refreshToken?: string
        oauthAccessToken?: string
        userId?: string
        username?: string
        role?: string
        permissions?: string[] | null
      }
      if (!tokens.accessToken) continue
      // 刷新期间用户可能已换账号；旧响应不能覆盖新凭据。
      if (getRefreshToken(channel) !== refreshToken) return 'rejected'
      const nextRefresh = tokens.refreshToken ?? refreshToken
      saveTokens(tokens.accessToken, nextRefresh, channel)
      if (sharedWithAgent) saveTokens(tokens.accessToken, nextRefresh, 'agent')
      if (sharedWithBiz) saveTokens(tokens.accessToken, nextRefresh, 'biz')
      // 刷新一般不续签 OAuth2，只有响应真带了才覆盖（saveOAuthToken 内已做空值保护）
      saveOAuthToken(tokens.oauthAccessToken)

      // 智能体侧的 userId 与业务侧可能不同，单独存，供展示与会话归属对齐
      if (channel === 'agent') {
        if (tokens.userId) localStorage.setItem(AGENT_USER_ID_KEY, tokens.userId)
      }
      if ((channel === 'biz' || sharedWithBiz) && tokens.userId) {
        const prev = readCachedUserInfo()
        const sameUser = !prev?.userId || prev.userId === tokens.userId
        localStorage.setItem(USER_ID_KEY, tokens.userId)
        localStorage.setItem(
          USER_INFO_KEY,
          JSON.stringify({
            userId: tokens.userId,
            username: tokens.username ?? (sameUser ? prev?.username ?? '' : ''),
            role: tokens.role ?? (sameUser ? prev?.role ?? '' : ''),
            /**
             * 权限码必须跟着刷新一起落盘：`stores/user.ts` 的 restore() 是从
             * user_info 读 permissions 的；后端刷新拿不到权限时下发 null，此时沿用同账号旧值。
             */
            permissions: Array.isArray(tokens.permissions)
              ? tokens.permissions
              : cachedPermissions(tokens.userId),
          }),
        )
      }
      notifyAuthIdentityChanged()
      return 'ok'
    } catch (e) {
      if (e instanceof ApiError && (e.status === 400 || e.status === 401 || e.status === 403)) {
        outcome = 'rejected'
      }
      // 换下一个候选端点
    }
  }
  return outcome
}

function refreshChannelWithOutcome(channel: TokenChannel = 'biz'): Promise<RefreshOutcome> {
  const inflight = refreshInFlight[channel]
  const identity = getRefreshToken(channel)
  if (inflight && refreshIdentity[channel] === identity) return inflight
  const task = doRefresh(channel).finally(() => {
    if (refreshInFlight[channel] === task) refreshInFlight[channel] = null
  })
  refreshIdentity[channel] = identity
  refreshInFlight[channel] = task
  return task
}

/** 用 refresh_token 换新 access token；失败返回 false（调用方负责清会话） */
export async function refreshAccessToken(channel: TokenChannel = 'biz'): Promise<boolean> {
  return (await refreshChannelWithOutcome(channel)) === 'ok'
}

/**
 * refresh 仅在被认证端明确拒绝（400/401/403 或无 refresh_token）时清空本地 token；
 * 网络抖动 / 503 临时故障保留本地凭证，避免把活跃用户误踢出或变成假未登录。
 * ⚠️ 只清**当前通道**：智能体侧失效不该把用户踢出业务登录（否则整站掉线）。
 */
export async function ensureFreshToken(channel: TokenChannel = 'biz'): Promise<boolean> {
  const previous = getRefreshToken(channel)
  const outcome = await refreshChannelWithOutcome(channel)
  if (outcome === 'rejected' && getRefreshToken(channel) === previous) {
    if (channel === 'agent') clearAgentTokens()
    else clearTokens()
  }
  return outcome === 'ok'
}

/** 主动检查并静默续签即将过期的通道令牌（用于挂机/切回标签页保活） */
export async function refreshSessionIfNeeded(skewMs = KEEPALIVE_SKEW_MS): Promise<void> {
  if (AUTH_MODE !== 'real') return
  if (getAccessToken('biz') && getRefreshToken('biz') && isAccessTokenExpiringSoon('biz', skewMs)) {
    await ensureFreshToken('biz')
  }
  if (DUAL_TOKEN && getAccessToken('agent') && getRefreshToken('agent') && isAccessTokenExpiringSoon('agent', skewMs)) {
    await ensureFreshToken('agent')
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('smyy:session-checked'))
}

let keepaliveStarted = false
const KEEPALIVE_INTERVAL_MS = 60_000
const KEEPALIVE_FOCUS_THROTTLE_MS = 30_000

/** 注册登录态静默保活（幂等）：定时检查 + 切回页面/聚焦时自动续签。 */
export function startAuthKeepalive(): void {
  if (keepaliveStarted || typeof window === 'undefined') return
  keepaliveStarted = true
  let lastFocusCheck = 0
  window.setInterval(() => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    void refreshSessionIfNeeded()
  }, KEEPALIVE_INTERVAL_MS)
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void refreshSessionIfNeeded()
    })
  }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('focus', () => {
      const now = Date.now()
      if (now - lastFocusCheck < KEEPALIVE_FOCUS_THROTTLE_MS) return
      lastFocusCheck = now
      void refreshSessionIfNeeded()
    })
  }
}

/** 通道对应的 401 文案：两者要让用户知道是哪一侧掉了 */
function unauthorized(channel: TokenChannel): ApiError {
  return channel === 'agent' && DUAL_TOKEN
    ? new ApiError(401, '智能体侧登录已失效，请重新登录')
    : new ApiError(401, '登录已过期，请重新登录')
}

// ── 请求核心 ────────────────────────────────────────────────────────────────
export interface RequestOptions {
  /** 账号/任务切换后，阻止认证刷新或重试把旧请求发到新身份。 */
  isCurrent?: () => boolean
  method?: string
  body?: unknown
  params?: Record<string, string>
  /** 超时毫秒数；不传走默认值（{@link DEFAULT_TIMEOUT_MS}），传 0 表示不设超时（留给 SSE 之类长连接） */
  timeoutMs?: number
  /** 跳过 Authorization 头（登录/刷新等公开端点） */
  skipAuth?: boolean
  headers?: Record<string, string>
  signal?: AbortSignal
  /** 页面切换或中断清理期间保留请求完成 */
  keepalive?: boolean
  /** multipart 上传：传 FormData 时不要设 Content-Type，浏览器自己带 boundary */
  formData?: FormData
}

/**
 * 普通业务请求的默认超时。
 *
 * 此前默认「一直等」：后端挂住、网络半断时，Promise 永远不 settle，
 * 界面只能一直转圈（案例库尤其致命 —— loading 永远为 true，后续重试全被挡住）。
 * 60 秒覆盖 5MB 级文本读取，又不至于让用户无限期卡住。
 */
const DEFAULT_TIMEOUT_MS = 60_000

function buildHeaders(path: string, hasBody: boolean, skipAuth?: boolean): Record<string, string> {
  const headers: Record<string, string> = {}
  // 数模演易业务后端按 scope 查权限码、主后端 /api/auth/me 与 /api/auth/refresh 重建权限缓存都需要 OAuth2 凭证；
  // /api/auth/refresh 本身传 skipAuth=true 以免带过期 Bearer，但仍需透传 X-OAuth-Token。
  const needsOAuth =
    path === '/api/auth/refresh'
    || (!skipAuth && (path.startsWith(SMYY_PATH_PREFIX) || path === '/api/auth/me'))
  if (needsOAuth) {
    const oauth = getOAuthToken()
    if (oauth) headers['X-OAuth-Token'] = oauth
  }
  if (!skipAuth) {
    const token = getAccessToken(channelOf(path))
    if (token) headers.Authorization = `Bearer ${token}`
  }
  if (hasBody) headers['Content-Type'] = 'application/json'
  return headers
}

/** 网关暂不可用：幂等请求可重试 */
const GATEWAY_RETRY_STATUS = new Set([502, 503, 504])
const GATEWAY_RETRY_MAX = 2
const GATEWAY_RETRY_DELAY_MS = 400
/** 固定退避会让 500 个客户端在故障恢复瞬间同步重试，必须加抖动。 */
const GATEWAY_RETRY_JITTER_MS = 600

const sleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms))
const gatewayRetryDelay = (attempt: number): number =>
  GATEWAY_RETRY_DELAY_MS * (attempt + 1) + Math.floor(Math.random() * GATEWAY_RETRY_JITTER_MS)

/** 后端统一错误体为 { code, message }，同时兼容 FastAPI 风格的 detail */
async function extractErrorMessage(res: Response): Promise<string> {
  const text = await res.text()
  try {
    const json = JSON.parse(text) as { message?: unknown; detail?: unknown }
    if (typeof json.message === 'string') return json.message
    if (typeof json.detail === 'string') return json.detail
  } catch {
    // 非 JSON，回落原文
  }
  // 业务接口也会返回 503，优先保留 JSON 中的真实原因。
  if (GATEWAY_RETRY_STATUS.has(res.status) || /^\s*<(?:!doctype|html|head|body)/i.test(text)) {
    return `后端网关暂时不可用（HTTP ${res.status}），请稍后重试`
  }
  return text || res.statusText || `请求失败（HTTP ${res.status}）`
}

async function rawFetch(path: string, options: RequestOptions = {}): Promise<Response> {
  if (options.isCurrent && !options.isCurrent()) throw new DOMException('任务身份已变化', 'AbortError')
  if (options.signal?.aborted) throw new DOMException('请求已取消', 'AbortError')
  const { method = 'GET', body, params, skipAuth, signal, formData } = options
  const timeoutMs = options.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : options.timeoutMs
  const url = new URL(path, window.location.origin)
  if (params) {
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  }

  const controller = new AbortController()
  let timedOut = false
  const timer = timeoutMs > 0
    ? window.setTimeout(() => {
        timedOut = true
        controller.abort()
      }, timeoutMs)
    : undefined
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', () => controller.abort(), { once: true })
  }

  try {
    return await fetch(url.toString(), {
      method,
      // multipart 时不设 Content-Type，由浏览器生成 boundary
      headers: {
        ...options.headers,
        ...buildHeaders(path, !formData && body !== undefined, skipAuth),
      },
      body: formData ?? (body !== undefined ? JSON.stringify(body) : undefined),
      signal: controller.signal,
      ...(options.keepalive ? { keepalive: true } : {}),
    })
  } catch (e) {
    // 调用方自己取消的不做包装，原样抛出
    if (!timedOut && e instanceof DOMException && e.name === 'AbortError') throw e
    throw timedOut
      ? new ApiError(408, '请求超时，请确认后端已启动')
      : new ApiError(0, '无法连接后端服务：网络不可达或后端未启动')
  } finally {
    if (timer) window.clearTimeout(timer)
  }
}

/** 认证端点不参与刷新重试（它们本身就是用来换取 token 的） */
const isAuthPath = (path: string): boolean =>
  path.startsWith('/api/auth/') || path.startsWith('/agent-auth/')

const OAUTH_EXPIRED_CODES = new Set(['OAUTH_TOKEN_EXPIRED', 'OAUTH_TOKEN_MISSING'])

async function detectOAuthSessionError(res: Response): Promise<string | null> {
  try {
    const json = (await res.clone().json()) as { code?: unknown; message?: unknown }
    if (typeof json?.code === 'string' && OAUTH_EXPIRED_CODES.has(json.code)) {
      return typeof json.message === 'string' && json.message
        ? json.message
        : '登录授权凭证已过期，请重新登录'
    }
  } catch {
    // 非 JSON 错误体按常规 401 处理
  }
  return null
}

/**
 * 发请求 + 认证兜底：按路径选通道 → 过期预刷新 → 401 刷新后重放一次。
 * request / requestText / httpStream 共用这一份，别再各写一遍。
 */
async function fetchWithAuth(path: string, options: RequestOptions): Promise<Response> {
  const channel = channelOf(path)
  const needsAuth = !options.skipAuth && !isAuthPath(path)
  // 身份只比较账号，不比较会正常轮换的 access token。
  const identity = (): string => {
    const token = getAccessToken(channel)
    if (!token) return ''
    const payload = decodeJwtPayload(token)
    const userId = typeof payload?.sub === 'string' && payload.sub
      ? payload.sub
      : typeof payload?.userId === 'string' && payload.userId
        ? payload.userId
        : ''
    if (userId) return userId
    return localStorage.getItem(channel === 'agent' && DUAL_TOKEN ? AGENT_USER_ID_KEY : USER_ID_KEY) || token
  }
  const originalIdentity = needsAuth ? identity() : ''
  const originalGuard = options.isCurrent
  if (needsAuth) options = { ...options, isCurrent: () =>
    identity() === originalIdentity && (!originalGuard || originalGuard()) }
  const method = (options.method ?? 'GET').toUpperCase()
  /* 有副作用的 POST 不重试；登录 / 刷新例外 */
  const idempotent = method === 'GET' || method === 'HEAD' || (method === 'POST' && isAuthPath(path))

  const fetchOnce = async (): Promise<Response> => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const res = await rawFetch(path, options)
        if (idempotent && GATEWAY_RETRY_STATUS.has(res.status) && attempt < GATEWAY_RETRY_MAX) {
          await sleep(gatewayRetryDelay(attempt))
          continue
        }
        return res
      } catch (e) {
        const retryable =
          e instanceof ApiError && (e.status === 0 || e.status === 408)
        if (!idempotent || !retryable || attempt >= GATEWAY_RETRY_MAX) throw e
        await sleep(gatewayRetryDelay(attempt))
      }
    }
  }

  if (needsAuth && isAccessTokenExpired(channel)) {
    if (!(await ensureFreshToken(channel))) throw unauthorized(channel)
  }
  let res = await fetchOnce()
  if (res.status === 401 && needsAuth) {
    const oauthErr = await detectOAuthSessionError(res)
    if (oauthErr) {
      clearTokens()
      throw new ApiError(401, oauthErr)
    }
    if (!(await ensureFreshToken(channel))) throw unauthorized(channel)
    res = await fetchOnce()
    if (res.status === 401) {
      const retryOAuthErr = await detectOAuthSessionError(res)
      if (retryOAuthErr) {
        clearTokens()
        throw new ApiError(401, retryOAuthErr)
      }
    }
  }
  return res
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await fetchWithAuth(path, options)
  if (!res.ok) throw new ApiError(res.status, await extractErrorMessage(res))
  if (res.status === 204) return undefined as T
  /**
   * 200 + 空 body 是真实存在的一类响应（控制器方法返回 null、或响应体被过滤器吃掉了）。
   * 直接 res.json() 会抛浏览器原文 "Failed to execute 'json' on 'Response:
   * Unexpected end of JSON input"，用户看到的是引擎报错而不是业务提示。
   * 这里按「无内容」返回 undefined，让调用方用自己的空值兜底；
   * 非空但不是 JSON 时也换成可读的 ApiError。
   */
  const text = await res.text()
  if (!text.trim()) return undefined as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new ApiError(res.status, `后端返回的不是 JSON（HTTP ${res.status}）：${text.slice(0, 120)}`)
  }
}

/** POST 但期望返回文本（如产物内容接口可能直接回纯文本） */
async function requestText(path: string, options: RequestOptions = {}): Promise<string> {
  const res = await fetchWithAuth(path, options)
  if (!res.ok) throw new ApiError(res.status, await extractErrorMessage(res))
  return res.text()
}

/**
 * SSE / 流式请求：返回原始 Response，由调用方自行读流。
 * 与普通请求的区别：不解析 JSON、不设超时（长连接）；仍自动带 Bearer，并在 401 时静默刷新一次。
 * 用于 AG-UI 的 `POST /agui/run/{agentId}`（后端对该路径同样强制 Bearer）。
 */
export async function httpStream(
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<Response> {
  const res = await fetchWithAuth(path, { method: 'POST', body, signal, timeoutMs: 0 })
  if (!res.ok) throw new ApiError(res.status, await extractErrorMessage(res))
  return res
}

/**
 * SSE / 流式 GET 请求：返回原始 Response，由调用方自行读流。
 * 用于订阅后端 `GET /api/notify/stream`（user 级常驻通知流）。
 * 行为对齐 httpStream：自动带 Bearer、401 静默刷新一次、不设超时（长连接）。
 */
export async function httpStreamGet(
  path: string,
  signal?: AbortSignal,
): Promise<Response> {
  const res = await fetchWithAuth(path, { method: 'GET', signal, timeoutMs: 0 })
  if (!res.ok) throw new ApiError(res.status, await extractErrorMessage(res))
  return res
}

/**
 * 需要自行读流的认证请求（二进制下载等）。
 *
 * 不能直接用 `rawFetch`：那条路只带 token，不做「本地预判过期 → 刷新」与
 * 「401 刷新后重放」，token 一过期下载/预览就失败，而普通请求却正常 ——
 * 同一页面两套表现，排查成本极高。这里把认证兜底补齐。
 */
export function rawFetchWithAuth(path: string, options: RequestOptions = {}): Promise<Response> {
  return fetchWithAuth(path, options)
}

export const http = {
  get: <T>(path: string, params?: Record<string, string>, options?: Omit<RequestOptions, 'method' | 'body' | 'params' | 'formData'>) =>
    request<T>(path, { ...options, method: 'GET', params }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body' | 'formData'>) =>
    request<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body' | 'formData'>) =>
    request<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body' | 'formData'>) =>
    request<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T = void>(path: string, options?: Omit<RequestOptions, 'method' | 'body' | 'formData'>) =>
    request<T>(path, { ...options, method: 'DELETE' }),
  /** multipart 上传默认允许 5 分钟 */
  upload: <T>(path: string, formData: FormData, options?: Omit<RequestOptions, 'method' | 'body' | 'formData'>) =>
    request<T>(path, { ...options, method: 'POST', formData, timeoutMs: options?.timeoutMs ?? 300_000 }),
  /** 期望纯文本响应 */
  getText: (path: string, params?: Record<string, string>, options?: Omit<RequestOptions, 'method' | 'body' | 'params' | 'formData'>) =>
    requestText(path, { ...options, method: 'GET', params }),
}

export { rawFetch }
