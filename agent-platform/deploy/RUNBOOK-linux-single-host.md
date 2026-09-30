# 单机 Linux 部署 runbook

目标形态：**一台 Linux 服务器**跑 JDK21 jar + nginx，PG/Redis/认证中心复用内网现有实例。
安装根目录约定 **`/opt/smyy`**（要改就全局替换这个前缀，含 systemd 单元与 nginx conf 里的三处）。

---

## 1. 服务器上先装什么

```bash
# JDK 21（下面以 /opt/jdk-21 解压式为例；用发行版包的话 ExecStart 与 JAVA_HOME 要跟着改）
sudo mkdir -p /opt/jdk-21 && sudo tar -xzf jdk-21*_linux-x64_bin.tar.gz -C /opt/jdk-21 --strip-components=1

# nginx
sudo apt install -y nginx        # Debian/Ubuntu；RHEL 系用 dnf

# Python 3.8+ 与四个渲染依赖（**必须装在平台所在机器上**——execute 在宿主跑）
sudo apt install -y python3 python3-venv
sudo python3 -m venv /opt/smyy/venv
sudo /opt/smyy/venv/bin/pip install -r /opt/smyy/workspace/agents/数模动画生成助手/skills/mm-2-Web动画实现规范/requirements.txt
```

**为什么必须用 venv**：Debian 12 / Ubuntu 24.04 的系统 Python 受 PEP 668 保护，直接 `pip install` 会被拒绝。
内网若没有 pip 源，在联网机器上 `pip download -r requirements.txt -d wheels/`，拷过去后
`pip install --no-index --find-links wheels/ -r requirements.txt`。

**locale 要确认**（不然后面必然踩坑 1）：

```bash
locale -a | grep -iE 'C\.?utf|UTF-8'      # 至少要有一个
```

## 2. 服务账号与目录

```bash
sudo useradd -r -s /usr/sbin/nologin -d /opt/smyy smyy
sudo mkdir -p /opt/smyy/{dist,workspace,logs}
sudo chown -R smyy:smyy /opt/smyy
```

**不要用 root 跑后端**：`execute` 工具会在宿主机上执行**模型生成的 shell 命令**，以 root 跑就等于把整台服务器的权限交给模型的一次笔误。用专用账号的话它只能碰 `/opt/smyy` 与该账号有权访问的东西。

### 如果你平时就是 root 登录

**照上面的命令建账号即可** —— 建服务账号本来就是 root 才能做的事，不冲突。注意两点：

- 以 root 身份操作时，本文所有 `sudo` 前缀都可以**省掉**，其余照旧。
- `nologin` 的路径因发行版而异：Debian/Ubuntu 是 `/usr/sbin/nologin`，部分 RHEL 系是 `/sbin/nologin`。写错不影响账号建立，但会让「以该账号登录」这条路径的行为变得不符合预期；可以先 `command -v nologin` 确认。

若你确认要**以 root 运行后端**（不推荐），改动只有一处：把
`deploy/systemd/agent-platform.service` 里的 `User=smyy` / `Group=smyy` 改成 `root`，
并把 `/opt/smyy` 的属主也改成 root。**其余步骤完全不变**，包括 `LANG`、`JAVA_OPTS` 引号、
`python_path.txt` 这些坑——它们与运行账号无关。

> ⚠ 以 root 跑时风险面明显变大：智能体在执行 `execute` 时拿到的是 root shell，
> 而它的输入里包含**用户上传的题目与附件**（平台把附件当不可信数据，但 shell 本身不做这层区分）。
> 至少请确认 `/opt/smyy` 之外没有它不该碰的东西。

## 3. 该拷什么 / 不该拷什么

| 拷过去 | 来源 | 说明 |
|---|---|---|
| ✅ `dist/agent-platform-backend.jar` | 本仓库 | ~156MB。**未入 git**，必须单独拷 |
| ✅ `workspace/agents/` | 本仓库 | 两个 Agent 的**定义区**（含改写后的 13 个 md 与 scripts） |
| ✅ `dist/frontend/` | `pnpm build` 产物 | **本仓库当前没有这个目录，必须先 build**（见第 5 节） |
| ✅ `agent-platform/deploy/` | 本仓库 | systemd 单元与 nginx conf 的源 |

| **不要拷** | 为什么 |
|---|---|
| ❌ `workspace/runtimes/` | 会话 jsonl 里**内嵌了 `E:\smyy\…` 绝对路径**（system prompt 与工具回放），拷过去模型会读到别的机器的路径。平台会自建 |
| ❌ `workspace/.agentscope/` | 总线队列运行时状态 |
| ❌ `logs/` | 本机日志 |
| ❌ `workspace/agents/*/skills/*/scripts/python_path.txt` | **机器专属**（已在 `.gitignore`）。跨机拷是**静默失败源**——见第 6 节 |
| ❌ `node_modules/`、`target/`、`workspace/agents/数模动画生成助手/.smoke/` | 可重建 / 测试残留 |

### ⚠ 拷贝方式决定成败

**优先 `git clone` / `git archive`** —— git blob 是 LF，`run.sh` 落地即正确。

**若只能拷工作树（scp / rsync / zip），必须先转行尾**：

```bash
find /opt/smyy/workspace -name '*.sh' -exec dos2unix {} +
head -1 /opt/smyy/workspace/agents/数模动画生成助手/skills/mm-2-Web动画实现规范/scripts/run.sh | od -c | tail -2
# 行尾必须是 \n；出现 \r\n 就还没转干净
```

**为什么**：本仓库 `core.autocrlf=true`，Windows 工作树里的 `run.sh` 是 CRLF 而 blob 是 LF。
CRLF 的 `run.sh` **不会报错退出**，而是让 `HERE` 的赋值粘上 `\r` → `python_path.txt` 被**静默忽略**
→ 候选解释器路径全部解析失败 → 最后只报一句含糊的 `exit 3`。

`rsync` 默认不带 `-p`，所以 **`run.sh` 不会有执行位** —— 文档与命令一律写 `sh run.sh`，不要写 `./run.sh`。

## 4. 配置 `/opt/smyy/.env`

`cp backend.env.example /opt/smyy/.env`，然后按 Linux 环境改这几项（其余照模板）：

```ini
AGENT_PLATFORM_WORKSPACE_ROOT=/opt/smyy/workspace
AGENT_PLATFORM_LOG_FILE=/opt/smyy/logs/agent-platform.log
DB_NAME=agent_platform_linux        # 见下方「为什么用独立库」
# DB_HOST / REDIS_HOST / OAuth 三项地址：复用内网则保持 192.168.1.245 / 192.168.1.96
AGENT_PLATFORM_OAUTH_REDIRECT_URI=http://<服务器地址>/auth/callback   # ⚠ 必须改，否则 OAuth 回跳失败
```

**为什么用独立库**：Windows 开发机与 Linux 服务器若共用同一个 PG，会话元数据在共享库里、而**产物与
`.harness` 在各自本地盘**——在 Windows 上开的会话拿到 Linux 继续，会表现为「历史会话打不开／产物凭空
消失」，**两边都不报错**。用独立库名让 Flyway 自建表即可避开。

`AGENT_PLATFORM_JWT_SECRET` / `EXTERNAL_KEY` / OAuth 的 client id+secret 必须填（前两个是启动 fail-fast）。
`EXTERNAL_KEY` **一旦设定就要固定保存**——换掉之后库里已存的模型凭证解不开。

> ⚠ `.env` 里写 Windows 路径用正斜杠、中文写 `\uXXXX` 转义（properties 按 ISO-8859-1 解码）。
> 这些都写在 `backend.env.example` 头部，照它办。

## 5. 构建前端并安装

```bash
# 在开发机（有 Node 22）上
cd agent-platform/frontend && pnpm install && pnpm build
# 产出 agent-platform/frontend/dist/ → 拷成 /opt/smyy/dist/frontend/
```

**必须重新 build**：本仓库的 `dist/frontend` **不存在**，且本地改动 #1（附件上限 5→20）只在重新构建后
才生效——用旧产物的话第 6 个附件会被静默丢弃。

```bash
sudo cp agent-platform/deploy/systemd/agent-platform.service /etc/systemd/system/
sudo cp agent-platform/deploy/nginx/agent-platform.conf /etc/nginx/conf.d/
sudo systemctl daemon-reload
sudo systemctl enable --now agent-platform
sudo nginx -t && sudo systemctl reload nginx
```

## 6. 生成 `python_path.txt`

```bash
for A in 数学建模解答助手 数模动画生成助手; do
  sudo sh -c "printf '%s\n' /opt/smyy/venv/bin/python > '/opt/smyy/workspace/agents/$A/skills/mm-2-Web动画实现规范/scripts/python_path.txt'"
done
```

**为什么必须写绝对路径**：`execute` 给 shell 的 `PATH` 是固定的
`/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin`，`/opt/smyy/venv/bin` **不在里面**；而 `/usr/bin/python3`
在——写裸命令名会命中系统解释器（没装依赖），表现是「脚本跑起来了但结果不对」。

**立即自检**（这一步也是后面验收阶梯的第 6 步）：

```bash
sh "/opt/smyy/workspace/agents/数模动画生成助手/skills/mm-2-Web动画实现规范/scripts/run.sh" install_deps.py --check-only
# 期望：解释器显示 /opt/smyy/venv/bin/python，末行「依赖齐备：无需安装」
```

## 7. 上线验收阶梯

**严格按序，每步不过不往下走。**

| # | 命令 | 通过判据 | 抓的是什么 |
|---|---|---|---|
| 1 | `locale -a \| grep -i utf` | 有 `C.utf8` 或 `*.UTF-8` | 坑 1 的前置 |
| 2 | `systemctl start agent-platform && journalctl -u agent-platform -n 100` | **`Loaded 2 file-based agent(s)`**、`Started AgentPlatformApplication`、Flyway 版本 | **坑 1 本身**。这里是 0 就说明中文目录名编解码坏了，而其余一切正常 |
| 3 | `curl -s 127.0.0.1:8080/actuator/health` | `{"status":"UP"}` | 服务本身 |
| 4 | `curl -sI http://127.0.0.1/` | 200 且 `text/html` | nginx 托管 dist |
| 5 | 浏览器登录 → 工作台 | 看到两个 Agent | 权限码链路（403 的排查见根 README） |
| 6 | 会话里让 Agent 跑 `install_deps.py --check-only` | 显示 venv 解释器 + 依赖齐备 | `python_path.txt` 生效 |
| 7 | `mm-2-Web动画实现规范` §六 三步自测（`--deterministic`，**不花 LLM**） | 渲染退出码 0、≥2 份 HTML、验收无 `FAIL` | 渲染链路 |
| 8 | 上传一道真题 PDF，让 Agent 读页码图 | 能描述图里的公式 | **`read_image` 静默不注册**（见下） |
| 9 | 一次长 run 观察前端 | 持续出字、不冻结 | nginx gzip 缓冲 SSE |

## 8. 静默失败速查（不报错但结果错）

| 症状 | 根因 | 处置 |
|---|---|---|
| `Loaded 0 file-based agent(s)`，但 health=UP、登录正常 | systemd 漏了 `Environment=LANG=C.UTF-8` | 见 systemd 单元「坑 1」 |
| 智能体读题只能靠文本层、公式被拉平 | `.env` 没被读到 → `IMAGE_BASE_URL/_API_KEY` 取空 → `read_image` **不注册**（平台不报错） | 确认 `/opt/smyy/.env` 存在；第 8 步验收专抓这条 |
| 脚本「跑起来了但结果不对」 | `python_path.txt` 失效或跨机拷了 Windows 路径 → 回退系统解释器（无依赖） | 第 6 节重新生成；`install_deps.py --check-only` 当门禁 |
| 动画图表空白、`chart_points` 归零 | `--facts` 传了错路径 → 静默走「现算」→ 键名对不上 | 定义里已明确「必须显式传 `--facts`，位置由 `--out-dir` 决定」，别再按文件名猜 |
| 长 run 前端不出字像卡死，后端日志正常 | nginx 的 gzip 缓冲了 SSE | `deploy/nginx/agent-platform.conf` 的 `/agui/` 里已加 `gzip off;` |
| 「历史会话打不开／产物消失」 | 与开发机共用同一个 PG | 已改用独立库名（第 4 节） |
| `systemctl stop` 停不掉 | 没声明 `SuccessExitStatus=143` → SIGTERM 被当失败触发 Restart | 单元里已含 |
| `systemctl start` 就失败、报 JAVA_OPTS 相关 | `Environment="JAVA_OPTS=…"` 少了引号，被空格切开 | 单元里已含引号 |

## 9. 跨宿主等价性（可选，但很值）

同一道题、同一份输入，在 Windows 与 Linux 各跑一次：

```bash
<RUN> probe_inputs.py --problem "<同一道题>" --out-dir "<会话>/analysis"
```

比对两台的 `facts.json` 与 `pages/*.png`；再各跑一次 `--deterministic` 并比对
`_generation_manifest.json` 里的输入哈希。**哈希不一致就说明某台机器的编码/解析路径有问题**——
而且这条检查**不花 LLM 成本**。
