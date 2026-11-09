"""运行时可预期的错误类型。"""


class AgentError(Exception):
    """智能体运行错误的基类。"""


class ConfigError(AgentError):
    """配置缺失或非法。"""


class StateError(AgentError):
    """状态机非法转移。"""


class GateError(AgentError):
    """闸门未满足条件或裁决非法。"""


class ContractError(AgentError):
    """产物不符合契约。"""


class ToolError(AgentError):
    """确定性工具执行失败。"""


class ApprovalRequired(AgentError):
    """步骤需要人工授权后才能继续（如执行求解脚本）。"""


class LLMError(AgentError):
    """模型调用失败。"""
