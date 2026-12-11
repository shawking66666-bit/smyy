import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'

function copyDir(src: string, dest: string) {
  mkdirSync(dest, { recursive: true })
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const srcPath = resolve(src, entry.name)
    const destPath = resolve(dest, entry.name)
    if (entry.isDirectory()) copyDir(srcPath, destPath)
    else if (entry.isFile()) copyFileSync(srcPath, destPath)
  }
}

function pdfjsAssetsPlugin(): Plugin {
  let pdfjsRoot = fileURLToPath(new URL('./node_modules/pdfjs-dist', import.meta.url))
  let outDir = ''

  return {
    name: 'pdfjs-assets',
    configResolved(config) {
      pdfjsRoot = resolve(config.root, 'node_modules/pdfjs-dist')
      outDir = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url || '').split('?')[0]
        const match = pathname.match(/^\/pdfjs\/(cmaps|standard_fonts)\/([^/\\]+)$/)
        if (!match) return next()
        const [, dir, fileName] = match
        if (!fileName || fileName === '.' || fileName === '..') return next()
        const filePath = resolve(pdfjsRoot, dir, fileName)
        if (!existsSync(filePath) || !statSync(filePath).isFile()) return next()
        res.setHeader('Content-Type', 'application/octet-stream')
        createReadStream(filePath).pipe(res)
      })
    },
    closeBundle() {
      if (!outDir) return
      for (const dir of ['cmaps', 'standard_fonts']) {
        const src = resolve(pdfjsRoot, dir)
        if (existsSync(src)) {
          copyDir(src, resolve(outDir, 'pdfjs', dir))
        }
      }
    },
  }
}

/**
 * 沙箱工作台 —— 只依赖 agent-platform 既有接口，零后端改动。
 *
 * 代理是必需品不是优化：agent-platform 未开放 CORS，
 * 浏览器直连后端端口会被跨域拦死，所以前端一律写相对路径。
 * preview 也必须配同一份 proxy，否则预览构建产物时接口全 404。
 *
 * 双后端分流（2026-10-21）：智能体侧与业务侧不是同一个部署，按路径前缀在代理层拆。
 * 环境变量 VITE_BACKEND_TARGET（业务）/ VITE_BACKEND_TARGET_AGENT（智能体）。
 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  /** 业务侧后端（登录 / 用户 / 案例库 / 静态资源），库 = agent_platform */
  const backendTarget =
    process.env.VITE_BACKEND_TARGET || env.VITE_BACKEND_TARGET || 'http://localhost:8080'
  /** 智能体侧后端（AG-UI 运行流 / 会话 / 中断 / 通知流） */
  const agentTarget =
    process.env.VITE_BACKEND_TARGET_AGENT || env.VITE_BACKEND_TARGET_AGENT || 'http://localhost:8080'
  /**
   * smyy 业务侧独立后端（案例库 / 会员体系 / 沙箱 / 成果）。
   *
   * 本地双后端联调时：agent-platform 负责登录鉴权（默认 8080），smyy 后端负责
   * /api/smyy/** 业务接口（默认 8081）。留空则全部走 backendTarget，保持单后端行为。
   * 前提：两侧 JWT 密钥必须一致，否则 smyy 后端验不过主后端签发的 token。
   */
  const smyyTarget = process.env.VITE_BACKEND_TARGET_SMYY || env.VITE_BACKEND_TARGET_SMYY || ''

  const proxyTo = (target: string) => ({ target, changeOrigin: true, secure: false })

  /**
   * 顺序敏感：vite 按 key 定义顺序做 startsWith 匹配、首个命中即止，
   * 所以智能体的具体前缀必须排在 `/api` 兜底之前。
   */
  const proxyOptions = {
    /**
     * 智能体侧的登录通道（双 token）：两端 JWT 密钥与本地 users 镜像都不通用，
     */
    '/agent-auth': {
      ...proxyTo(agentTarget),
      rewrite: (p: string) => p.replace(/^\/agent-auth/, '/api/auth'),
    },
    '/agui': proxyTo(agentTarget),
    '/api/agents': proxyTo(agentTarget),
    '^/api/config/upload-policy(?:\\?|$)': proxyTo(agentTarget),
    '/api/agui-events': proxyTo(agentTarget),
    /** 用户级常驻 SSE，跟会话/中断同源，否则跨后端会串号 */
    '/api/notify': proxyTo(agentTarget),

    /**
     * smyy 业务侧：案例库 / 会员体系 / 沙箱 / 成果，由独立的 smyy 后端提供。
     * 必须排在 `/api` 之前，否则会被兜底规则吃掉（vite 首个命中即止）。
     */
    '/api/smyy/auth/permissions': {
      ...proxyTo(smyyTarget || backendTarget),
      rewrite: (p: string) => p.replace(/^\/api\/smyy\/auth\/permissions/, '/api/auth/permissions'),
    },
    ...(smyyTarget ? { '/api/smyy': proxyTo(smyyTarget) } : {}),

    '/api': proxyTo(backendTarget),
    /**
     * 首页题库封面：后端由 ProblemCoverController 生成、落在 workspace/hero-covers/，
     * 经 WebConfig 的静态映射暴露在 /covers/**。不代理的话 dev 下会去 public/ 找 → 404。
     * 不必带鉴权：后端那条路由在 /api 之外，本来就免鉴权。
     */
    '/covers': proxyTo(backendTarget),
    /**
     * 案例正文：外置后 DB 只存相对路径，文件由后端 WebConfig 静态映射到内容根
     * （<仓库>/public/cases）暴露在 /case-files/**。同样在 /api 之外、免鉴权，
     * 不代理的话 dev 下会去 public/ 找 → 404。
     */
    '/case-files': proxyTo(smyyTarget || backendTarget),
  }

  return {
    plugins: [vue(), pdfjsAssetsPlugin()],
    base: './',
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: {
      port: 5181,
      strictPort: true,
      open: true,
      host: true,
      proxy: proxyOptions,
    },
    preview: {
      port: 5181,
      strictPort: true,
      proxy: proxyOptions,
    },
    build: {
      assetsInlineLimit: 4096,
      chunkSizeWarningLimit: 2048,
    },
  }
})
