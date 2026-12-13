# Task: SMYY 前端管理入口按业务权限显示

## Status

READY_TO_SHIP

## Kind

Bounded

## Goal

只修改 SMYY 前端。使用现有数模演易 scope 权限隐藏普通用户的案例管理和后台管理入口，并保持前端路由判定一致。

## Scope

- 读取现有业务权限接口，独立保存同账号 SMYY 权限快照
- 登录及恢复时获取，现有保活检查中每五分钟同步；成功空数组清除权限，临时失败保留同账号已确认快照
- 继续使用现有 admin:access、菜单注册及路由守卫
- 开发/预览代理转发至业务后端原有 /api/auth/permissions；构建产物使用配置的 VITE_BACKEND_TARGET_SMYY 访问原有接口并携带现有凭证

## Non-goals

- 智能体后端、SMYY 业务后端、数据库、认证凭证续期策略及后端缓存周期
- 改变现有页面样式或增加管理员识别规则

## Acceptance Criteria

1. 普通用户即使有智能体平台的 admin:access，SMYY 无该码时入口隐藏且前端路由拒绝访问
2. SMYY 管理员入口显示，平台权限刷新不会覆盖 SMYY 权限
3. 成功撤权更新视图；临时故障、首次加载、换账号、退出及挂机检查不串权限
4. 两个后端仓库均无源码改动，前端相关回归与构建通过

## Evidence

- node --test tests/user-permissions.test.mjs tests/http-auth-jwt.test.mjs：最终范围 13 项通过（含生产接口地址与两种凭证透传）
- npm run build：通过，包含 Python 资源检查、vue-tsc 和 Vite
- npm test：727 通过、1 跳过、0 失败；随后新增的生产接口用例已纳入上述 13 项检查通过
- git diff --check：通过
- 代码质量与需求覆盖自查：通过；修改只在前端权限来源及同步，菜单注册表和路由仍共用原权限判据
- 浏览器模拟验收：两次等待加载超时，未完成，不能作为真实账号或菜单 DOM 验收证据
- 未部署，未使用真实账号进行浏览器/长时间挂机验收

## Decisions and limitations

用户进一步明确只做前端。此前尝试的所有后端源码、接口契约和新增测试均已撤回，两后端 git status --short 均为空。后端构建输出也按原源码还原。

两个账号的登录平台 role 都是 developer，且都持有 admin:access；但用户提供的 SMYY 权限中只有管理员有该码。因此使用业务 scope，而不猜测用户名或角色。

现有认证凭证真实过期且无法通过原接口续期时，仍可能需要重新登录；本次不承诺解决认证系统的全部失效问题。权限撤销的生效时间受既有后端缓存影响。

生产构建直连现有业务权限接口时依赖目标配置、网络可达和浏览器 CORS/协议允许；当前服务的 localhost CORS 预检已验证。部署使用 HTTPS 时应提供同协议的业务后端地址或现有同源代理。