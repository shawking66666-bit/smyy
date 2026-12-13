# 245 与 86 的路径和部署约定

本说明对应前端 smyy 与独立业务后端 agents-backend-smyy。路径修复不发布服务、不搬动远程案例、不修改数据库。源码中的案例编号和相对文件路径保持原有语义。

## 前端上传内容

在前端执行 `pnpm build`，上传构建出的 `dist/` **内容**到当前站点的静态根目录。不要将整个源码目录当作网站目录上传。需要完整保留 assets、brand、python、python-worker.js、pdfjs、samples 和当前站点需要的 cases 静态兜底资源。

Python 大文件不在 Git 中，服务器从源码构建时须先 `pnpm install --frozen-lockfile`、`pnpm python:prepare`，再 `pnpm build`。若在本机构建后上传完整 dist，服务器不需要重新下载 Python 包。

`.env.local` 中的 `VITE_BACKEND_TARGET*` 是 Vite dev/preview 代理目标；仅上传 dist 不会创建服务器代理。生产仍沿用已部署的反向代理，不把开发电脑 IP、目录或 Codex 工具路径当作生产配置。`vite preview` 仅用于本地核对，不替代正式 Web 服务。

| 路由 | 服务器上的职责 |
|---|---|
| /api/smyy/**、/case-files/** | 独立 SMYY 业务后端；后者读取持久案例内容根 |
| /agent-auth/** | 智能体认证后端，沿用现有 /api/auth 重写 |
| /agui、/api/agents、/api/agui-events、/api/notify、/api/config/upload-policy | 智能体平台；保留原有 SSE 转发、超时与缓冲配置 |
| /api 其余接口、/covers/** | 主业务/认证服务，按当前部署分工转发 |
| /python/**、/python-worker.js、/pdfjs/**、/samples/**、/assets/**、/brand/** | 静态前端构建产物 |

具体接口前缀必须在 /api 兜底之前匹配；静态文件缺失不能被重写成返回 200 的首页 HTML。当前使用 hash 路由，不修改路由模式或 base。站点如部署在子目录，静态 URL 应包含该前缀，接口前缀仍需根路径代理；不要仅移动 dist 后假定已有代理随之迁移。

## 两个环境的分工

| 环境 | 开发联调或部署核对入口 | 要求 |
|---|---|---|
| 245 | 现有站点 http://192.168.1.245:8081，智能体网关 :8084，SMYY 业务服务 :18083 | .env.example 默认使用这套开发代理；生产继续使用服务器现有内部上游，不把本前端端口反向代理给自己 |
| 86 | https://smyy.tipdm.cn | 开发联调可将三个 TARGET 都指向该域名；服务器反向代理必须指向已有内部服务，不能把公开域名作为同站点的循环上游 |

两个环境的登录配置、密钥、数据库、模型与现有双 Token 设置独立保留。本次不将 245 的环境文件覆盖到 86，也不把某个环境的数据库默认名当作另一个环境的部署值。

## 后端案例目录必须持久化

更新后端前，在**每个环境**记录当前日志中的 `smyy case content root`、已有环境变量和实际案例文件所在位置。设置 `SMYY_CASE_CONTENT_ROOT` 为该服务能读取和写入的真实绝对路径，继续使用原内容目录，避免这次更新顺便搬数据。

- Windows 服务使用该服务器自己的盘符路径；Linux 服务使用 Linux 绝对路径。
- 容器内变量填写容器内路径，挂载持久目录到该路径；不能把宿主路径直接当作容器内已存在的目录。
- 上传前端 dist 不代表后端内容目录已同步。后端仍从内容根读取 p3/replay 等相对路径，不能把内容根指到 dist 本身。
- 前端构建包含本地案例静态快照；不要用它覆盖服务器上管理员后来上传的持久案例。发布工具的清目录/同步删除范围应限定为前端发布目录，不得包含案例内容根。
- 本轮去掉 application.yml 中固定的 D:/project/smyy/smyy/public/cases 默认值。**以前如果依赖此默认值，更新 JAR 前先将原路径显式配置到 SMYY_CASE_CONTENT_ROOT**；已有环境覆盖优先级不变。变量留空只启用原有自动探测，不保证找到相邻独立前端仓库。
- 更新前备份原 JAR、Web 发布目录及环境配置；案例数据库和文件目录按现有运维方式一起备份。回滚 JAR 时保留原内容根，避免只回滚代码却指向另一份空目录。

## 发布前后检查

本地构建后执行：

```powershell
node scripts/verify/deployment-paths.mjs
```

如需只读核对已部署站点：

```powershell
node scripts/verify/deployment-paths.mjs http://192.168.1.245:8081/
node scripts/verify/deployment-paths.mjs https://smyy.tipdm.cn/
```

检查会验证案例接口返回 JSON 和 items 列表，列表中存在 /case-files 封面时核对持久案例资源；同时检查代表性品牌、Python、PDF 字体映射和样例资源的地址及响应类型，避免把 SPA 的 200 HTML 当资源成功。该检查不登录、不上传、不触发模型，不代表发布已完成；登录、历史会话、案例 PDF/动画/复现、管理员上传后重启仍可读，需要发布后再验收。

来源：[Vite 静态部署说明](https://vite.dev/guide/static-deploy.html)。具体服务器目录和上游以该环境实际配置为准，不在源码中固定作者机器路径。
