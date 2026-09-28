# 平台工作区（workspace）

平台启动时扫描 `agents/` 下的**一级子目录**，每个目录按目录名注册成一个文件型 Agent（`agentId = UUID.nameUUIDFromBytes(目录名)`）。运行期产物写到 `runtimes/{agentId}/{sessionId}/`。

## 必须指向这里

后端启动时把 `AGENT_PLATFORM_WORKSPACE_ROOT` 设成**本目录的绝对路径**：

```bash
# Linux / macOS
export AGENT_PLATFORM_WORKSPACE_ROOT=$(cd workspace && pwd)

# Windows PowerShell
$env:AGENT_PLATFORM_WORKSPACE_ROOT = (Resolve-Path .\workspace).Path
```

不设的话，平台会用 `application.yml` 里的默认值（另一个路径）→ 启动日志出现 `Loaded 0 file-based agent(s)`，界面里一个 Agent 都没有。

## 目录

```text
workspace/
├── agents/                        # 定义区（平台只读，不写这里）
│   ├── 数学建模解答助手/           总控 + 3 个子智能体 + 15 个 Skill（组装中）
│   └── 数模动画生成助手/           独立动画生成 Agent
├── runtimes/{agentId}/{sessionId}/ # 运行期产物（平台自动创建/回收）
└── knowledge_bases/               # 知识库文档（按需，当前未用）
```

## 改定义后要重启后端

定义在启动时扫描并缓存；改完 `agents/<名>/` 下的文件，重启后端才生效。

## 运行期产物长什么样

```text
runtimes/<agentId>/<sessionId>/
├── uploads/           用户上传的原始文件（存储名形如 <uuid>-原名，中文可能被 ASCII 化丢掉）
├── input/<题名>/       整备后的题目目录（<题名>.pdf + 附件/*）
├── analysis/          盘点摘要、scene_map、页码图
├── truth/facts.json   附件实测事实（图表数组的来源）
├── animation/         分档 HTML + quality_report.json + _generation_manifest.json
├── qa/                静态验收报告
├── logs/              运行日志（含 Agent 自己写的包装脚本）
└── MEMORY.md          Agent 的会话记忆
```

产物是**按会话隔离**的：换个会话看不到上一轮的产物，要长期保存请自行导出（当前只有清单，没有物理聚合）。
