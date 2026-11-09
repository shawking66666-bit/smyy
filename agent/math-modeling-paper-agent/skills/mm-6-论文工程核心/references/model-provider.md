# 模型接入

本智能体的模型层是一个 OpenAI Chat Completions 端口，不绑定具体厂商。Host 模式由当前对话模型驱动，不需要配置；API 模式通过环境变量或运行目录配置接入任意兼容服务。

## 1. 配置优先级

从高到低：

1. 命令行或 `Orchestrator` 的显式参数；
2. 环境变量；
3. 运行目录 `config.json`；
4. `agent/manifest.yaml` 的 `ports.llm` 默认值。

运行目录配置示例：

```json
{
  "model": {
    "base_url": "https://api.deepseek.com/v1",
    "api_key": "",
    "model": "deepseek-chat",
    "temperature": 0.2,
    "max_tokens": 8192,
    "timeout": 180,
    "max_retries": 3,
    "json_mode": false
  }
}
```

不要把真实 Key 提交到版本库。`config.json` 中的 `api_key` 仅用于本地临时调试。

## 2. 环境变量

| 变量 | 作用 | 默认值 |
| --- | --- | --- |
| `MM_AGENT_BASE_URL` | API 根地址，不含 `/chat/completions` | `https://api.deepseek.com/v1` |
| `MM_AGENT_API_KEY` | 访问密钥 | 空 |
| `MM_AGENT_MODEL` | 模型名 | `deepseek-chat` |
| `MM_AGENT_TEMPERATURE` | 采样温度 | `0.2` |
| `MM_AGENT_MAX_TOKENS` | 单次最大输出 | `8192` |
| `MM_AGENT_TIMEOUT` | 单次请求超时（秒） | `180` |
| `MM_AGENT_MAX_RETRIES` | 重试次数 | `3` |
| `MM_AGENT_JSON_MODE` | 是否请求 JSON 输出 | `false` |
| `MM_AGENT_MODE` | `host` / `api` | `host` |
| `MM_AGENT_ALLOW_EXEC` | 是否授权执行脚本 | `false` |

## 3. 常见服务

```bash
# DeepSeek
export MM_AGENT_BASE_URL="https://api.deepseek.com/v1"
export MM_AGENT_MODEL="deepseek-chat"

# 通义千问（DashScope 兼容模式）
export MM_AGENT_BASE_URL="https://dashscope.aliyuncs.com/compatible-mode/v1"
export MM_AGENT_MODEL="qwen-plus"

# Kimi
export MM_AGENT_BASE_URL="https://api.moonshot.cn/v1"
export MM_AGENT_MODEL="moonshot-v1-32k"

# 本地 vLLM
export MM_AGENT_BASE_URL="http://127.0.0.1:8000/v1"
export MM_AGENT_MODEL="Qwen2.5-32B-Instruct"

# Ollama
export MM_AGENT_BASE_URL="http://127.0.0.1:11434/v1"
export MM_AGENT_MODEL="qwen2.5:14b"
export MM_AGENT_API_KEY="ollama"
```

本地服务通常忽略 Key，但客户端要求非空，填任意占位值即可。

## 4. 请求与响应

请求体：

```json
{
  "model": "deepseek-chat",
  "messages": [{"role": "system", "content": "..."},
               {"role": "user", "content": "..."}],
  "temperature": 0.2,
  "max_tokens": 8192,
  "stream": false
}
```

- 端点：`{base_url}/chat/completions`；
- 只读取 `choices[0].message.content`；
- `json_mode: true` 时附加 `response_format: {"type": "json_object"}`，仅对支持的模型开启；
- 不发送工具调用、流式响应、多模态内容。

## 5. 长文与上下文

- 步骤提示词由 `system.md`、步骤文件、运行上下文拼接，PDF 全文不直接注入；
- 题面以 `解析/problem_text.md` 和 `problem_spec.json` 摘要进入上下文；
- 模型输出通过 `<<<FILE: 路径>>> ... <<<END>>>` 协议写盘，单次输出上限受 `max_tokens` 约束；
- 论文较长时按章节分多次提交，每次 commit 前保持文件完整；
- 上下文超限时优先裁剪历史事件与附件画像细节，不裁剪 `problem_spec` 与校验错误。

## 6. 失败与重试

| 情况 | 行为 |
| --- | --- |
| HTTP 429、5xx、网络错误、超时 | 指数退避重试，最多 `max_retries` 次 |
| HTTP 400、401、403、404 | 立即失败，提示检查地址、Key、模型名 |
| 返回空内容 | 视为失败并重试 |
| JSON 解析失败 | 视为失败并重试 |
| 修复轮次耗尽 | 运行置 `blocked`，等待人工处理 |

日志写入 `<RUN>/.state/llm/`，记录端点、模型、耗时、用量与错误摘要，不记录 Key 与完整请求体。

## 7. 安全

- Key 只从环境变量或本地配置读取；
- 日志与事件不写入 Key；
- 模型输出不可信：写盘前经过路径校验，执行前需要 `--allow-exec`；执行时默认禁止网络与新建进程，写盘限定运行目录；
- 生产环境建议把模型调用放在内网网关后，限制出网与配额；
- 不要在提示词中放入未脱敏的个人信息或商业机密。

## 8. 替换模型端口

脚手架若已有模型网关，不必使用 `OpenAICompatibleClient`。实现一个带 `chat(messages, json_mode=None) -> str` 的对象，注入即可：

```python
from agent.runtime.orchestrator import Orchestrator

class GatewayClient:
    def chat(self, messages, *, json_mode=None):
        return my_gateway.complete(messages, json=json_mode)

orch = Orchestrator(run_dir, llm_client=GatewayClient(), allow_exec=True)
orch.api_run()
```

接口约定只有一条：输入 OpenAI 风格消息列表，返回字符串内容；异常抛出后由编排器决定重试或阻塞。
