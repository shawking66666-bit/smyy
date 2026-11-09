import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({
  entryPoints: [fileURLToPath(new URL('../src/api/http.ts', import.meta.url))],
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'import.meta.env': '{}' },
})
const { http, ApiError } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
globalThis.window = { location: { origin: 'http://localhost:5181' }, setTimeout, clearTimeout }

for (const [name, response, expected] of [
  ['permission service 503', () => Response.json({ code: 'PERMISSION_UNAVAILABLE', message: '权限服务暂时不可用，请稍后重试' }, { status: 503 }), '权限服务暂时不可用，请稍后重试'],
  ['FastAPI detail', () => Response.json({ detail: '执行服务不可用' }, { status: 503 }), '执行服务不可用'],
  ['gateway HTML', () => new Response('<html>Service Unavailable</html>', { status: 503 }), '后端网关暂时不可用（HTTP 503），请稍后重试'],
  ['gateway plain text', () => new Response('Bad Gateway', { status: 502 }), '后端网关暂时不可用（HTTP 502），请稍后重试'],
  ['business error', () => Response.json({ message: '缺少权限' }, { status: 403 }), '缺少权限'],
]) {
  test(name, async () => {
    globalThis.fetch = async () => response()
    await assert.rejects(http.post('/api/smyy/test', {}, { skipAuth: true }), error => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, response().status)
      assert.equal(error.message, expected)
      return true
    })
  })
}
