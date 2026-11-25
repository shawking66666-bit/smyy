import { http } from '@/api/http'

/** 沙箱执行引擎：jupyter = 后端内核执行，pyodide = 浏览器内执行 */
export type SandboxEngine = 'jupyter' | 'pyodide'

/** 后端 `/api/smyy/sandbox/config` 的返回。 */
export interface SandboxEngineConfig {
  /** 当前生效的引擎，由后端 smyy.jupyter.enabled + gateway-url 决定 */
  engine: SandboxEngine
  /** Jupyter 模式下的 kernel spec 名（如 python3） */
  kernelSpec: string
  /** 网关地址；pyodide 模式为空串 */
  gatewayUrl: string
  /** 后端启动探活结果：null 表示还没探完 */
  jupyterReachable: boolean | null
  /** 运行文件前由扩展服务恢复本站产物。旧后端不返回此字段。 */
  restoresSavedOutputs?: boolean
  /** pyodide 模式下的原因说明，用于界面如实告知 */
  reason: string
}

/**
 * 取沙箱执行引擎配置。
 *
 * <p>后端按 `smyy.jupyter.enabled` + `smyy.jupyter.gateway-url` 判断返回哪个引擎，
 * 前端不再根据 mock 标志或写死的开关决定，部署时改后端参数即可切换。</p>
 */
export function fetchSandboxEngineConfig(): Promise<SandboxEngineConfig> {
  return http.get<SandboxEngineConfig>('/api/smyy/sandbox/config', undefined, { timeoutMs: 8_000 })
}
