# 部署

本目录提供**两条互相独立**的部署路径，按需要选一条即可，不要混用。

| 路径 | 适用 | 入口 | 依赖采集 |
|---|---|---|---|
| **A. 单机** | 一台 Linux 服务器（本环境的默认选择） | [`RUNBOOK-linux-single-host.md`](RUNBOOK-linux-single-host.md) | 复用内网常驻的 PG/Redis/认证中心 |
| **B. K8s + Helm** | 有集群、要自包含部署 | 本目录（`Chart.yaml` / `values.yaml`） | chart 内可选起 postgres + redis |

另有 `agent-platform/docker/` 下的 Dockerfile 供**自建镜像**（两条路径都可能用到：B 路径必须先 build 并推送镜像）。

---

## A. 单机（systemd + nginx）

三样东西：

| 文件 | 装到 | 说明 |
|---|---|---|
| [`systemd/agent-platform.service`](systemd/agent-platform.service) | `/etc/systemd/system/` | 管后端 jar；**文件头与 `Environment=` 逐条注释了三个静默失败坑**（LANG、JAVA_OPTS 引号、不要用 EnvironmentFile 读 .env） |
| [`nginx/agent-platform.conf`](nginx/agent-platform.conf) | `/etc/nginx/conf.d/` | 托管前端 `dist/frontend` + 反代 `/api`、`/agui`（SSE 不缓冲） |
| [`RUNBOOK-linux-single-host.md`](RUNBOOK-linux-single-host.md) | — | 完整步骤：该拷什么/不该拷什么、Python 环境、`python_path.txt`、上线验收阶梯 |

安装骨架：

```bash
sudo useradd -r -s /usr/sbin/nologin -d /opt/smyy smyy     # 不要用 root 跑后端
sudo mkdir -p /opt/smyy/{dist,workspace,logs}
sudo chown -R smyy:smyy /opt/smyy
# 之后按 RUNBOOK 拷文件、装 Python 依赖、写 .env
sudo cp deploy/systemd/agent-platform.service /etc/systemd/system/
sudo cp deploy/nginx/agent-platform.conf /etc/nginx/conf.d/
sudo systemctl daemon-reload && sudo systemctl enable --now agent-platform
sudo nginx -t && sudo systemctl reload nginx
```

上线前务必按 RUNBOOK 的**验收阶梯**逐级走一遍——尤其第 2 步 `Loaded 2 file-based agent(s)`，
它是唯一能证明「中文目录名编解码正常」的信号（见 systemd 单元里的坑 1）。

---

## B. K8s + Helm

```bash
helm install agent-platform ./deploy                           # 自包含：内含 postgres + redis
helm install agent-platform ./deploy -f ./deploy/values-harbor.yaml   # 内网 Harbor + NodePort 变体
```

**四项前置**（缺任一项装不起来或装完不可用）：

1. **镜像要自建并推到集群可达的仓库**：后端、前端、以及 `docker/postgres/Dockerfile`（自编 pgvector）。默认值是 `registry.example.com/...`，`values-harbor.yaml` 里是 `cr-harbor.tipdm.net/...` —— **两者都要按你的实际仓库改**。
2. **`secrets.jwtSecret` 与 `secrets.externalKey` 必填**：`values.yaml` 顶部用 `required` 强制，缺失时**渲染即失败**（对应后端的 fail-fast 校验）。生成方式见 `backend.env.example`。
3. **`externalDatabase.*` / `externalRedis.*`**（若关掉内置组件）：`postgres.enabled=false` 时必须填 `externalDatabase.host`，否则渲染失败。复用内网时指向 `192.168.1.245`。
4. **OAuth 四个变量 chart 未内置**：`AGENT_PLATFORM_OAUTH_SERVER_URL` / `_CLIENT_ID` / `_CLIENT_SECRET` / `_USERINFO_URL`。不配的话 OAuth 未启用 → **登录直接 503**。走 `backend.extraEnv` 或 `secrets.existingSecret` 补。

`values-harbor.yaml` 里的占位（镜像 tag、`ingress.host`、NodePort 号）需按你的实况填。

### 已知缺口

- `backend-deployment.yaml` 里设了 `SPRING_PROFILES_ACTIVE=prod`，但 `resources/` 下**没有 `application-prod.yml`** —— 是空操作，别以为有 prod 专用配置。
- `EmbeddingClient` 用 `System.getenv` 直读 `EMBEDDING_API_BASE/_API_KEY/_MODEL/_ALLOW_HASH_FALLBACK`，chart 里没有对应 values 键；需要时走 `backend.extraEnv`。
- 多副本：workspace PVC 是 RWO，且 HITL 表单中断只存进程内存 → **默认单副本**。要多副本得改 RWX 存储类，并接受表单/Studio 观测不一致。

---

## ⚠ 三份 nginx 配置必须同步

SSE 的那几个参数（`proxy_buffering off`、7200s 读写超时、`Connection ""`、body 上限）**必须三处一致**，改一处要核对另两处：

| 文件 | 用在哪 |
|---|---|
| [`nginx/agent-platform.conf`](nginx/agent-platform.conf) | 单机（本目录 A 路径） |
| [`templates/frontend-configmap.yaml`](templates/frontend-configmap.yaml) | K8s（挂进 frontend Pod） |
| `../docker/frontend/default.conf` | docker compose / 裸容器 |

**`docker/frontend/default.conf` 有已知缺陷**：它的 `proxy_pass http://${BACKEND_HOST:-localhost:8080}`
混进了 Helm/shell 语法，nginx 解析不了会在启动期直接报 `host not found in upstream` 并拒绝启动；
且 `/api/` 块缺 `X-Forwarded-*`。**不要以它为蓝本**——蓝本是 `templates/frontend-configmap.yaml`。
