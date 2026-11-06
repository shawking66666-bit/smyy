import {
  fetchSandboxEngineConfig,
  type SandboxEngine,
  type SandboxEngineConfig,
} from '@/api/sandboxConfig'

/**
 * 沙箱执行引擎的选择（2026-11-03）。
 *
 * <p>两种执行方式都保留：</p>
 * <ul>
 *   <li><b>jupyter</b>：代码提交到后端，在 Jupyter 内核里跑（能装包、能跑大数据、能读案例附件）；</li>
 *   <li><b>pyodide</b>：浏览器 Worker 里跑（零后端依赖，离线可用，受内存限制）。</li>
 * </ul>
 *
 * <p>选哪个由**后端参数**决定（{@code tjdc.jupyter.enabled} + {@code tjdc.jupyter.gateway-url}），
 * 前端只读 `/api/tjdc/sandbox/config` 的结果 —— 不再用 mock 标志或前端写死的开关判断，
 * 部署环境换一种执行方式不需要重新打前端包。</p>
 */

let cached: SandboxEngineConfig | null = null
let pending: Promise<SandboxEngineConfig> | null = null

function fallbackConfig(): SandboxEngineConfig {
  return {
    engine: 'pyodide',
    kernelSpec: '',
    gatewayUrl: '',
    jupyterReachable: null,
    reason: '读取沙箱配置失败，回退浏览器 Pyodide',
  }
}

/** 引擎名归一化：后端返回未知值时按 pyodide 处理，保证一定有个能跑的引擎。 */
function normalizeEngine(value: unknown): SandboxEngine {
  return value === 'jupyter' ? 'jupyter' : 'pyodide'
}

/**
 * 取引擎配置（会话级缓存，只请求一次）。
 *
 * <p>接口失败（后端还是老版本、或网络不通）按 Pyodide 处理 —— 它不依赖后端，
 * 至少让用户还能跑代码，而不是整个「运行」按钮失效。</p>
 */
export function ensureSandboxEngineConfig(): Promise<SandboxEngineConfig> {
  if (cached) return Promise.resolve(cached)
  if (pending) return pending
  pending = fetchSandboxEngineConfig()
    .then((config) => {
      cached = {
        ...fallbackConfig(),
        ...config,
        engine: normalizeEngine(config?.engine),
      }
      return cached
    })
    .catch(() => {
      cached = fallbackConfig()
      return cached
    })
    .finally(() => {
      pending = null
    })
  return pending
}

/** 已缓存的配置；还没取到返回 null。 */
export function sandboxEngineConfig(): SandboxEngineConfig | null {
  return cached
}
