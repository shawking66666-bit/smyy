/**
 * 本地灌数据用：按后端 JwtService 的口径自签一个 access token。
 *
 * 为什么自签：案例管理接口只校验登录态（不查权限码），而库里没有可用账号密码。
 * 自签不改任何数据，token 1 小时过期，用完即弃。
 *
 * 用法：node sign-jwt.mjs <secret>
 */
import crypto from 'node:crypto'

const secret = (process.argv[2] || '').replace(/^["']|["']$/g, '').trim()
if (secret.length < 32) {
  console.error('secret 太短，HS256 至少 32 字节')
  process.exit(1)
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
const now = Math.floor(Date.now() / 1000)

const header = { alg: 'HS256', typ: 'JWT' }
const payload = {
  sub: '00000000-0000-4000-8000-000000000001',
  username: 'admin',
  role: 'admin',
  roles: ['admin'],
  permissions: [],
  auth_type: 'oauth',
  iss: 'agent-platform',
  iat: now,
  exp: now + 3600,
  type: 'access',
}

const data = `${b64(header)}.${b64(payload)}`
const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url')
process.stdout.write(`${data}.${sig}`)
