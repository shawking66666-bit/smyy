package com.tipdm.agentplatform.service;

import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.tool.ToolParam;
import io.agentscope.harness.agent.filesystem.sandbox.AbstractSandboxFilesystem;
import io.agentscope.harness.agent.filesystem.model.ExecuteResponse;

/**
 * 平台版 {@code execute} 工具（替代框架 {@code ShellExecuteTool}）。框架版把默认
 * 超时写死为 <b>30 秒</b>（{@code timeout == null ? 30 : timeout}），模型漏传 timeout
 * 时任何超过 30 秒的命令（依赖安装、构建、数据处理）都会被 {@code destroyForcibly()}
 * 杀掉；平台版默认取 {@link #SHELL_EXECUTE_TIMEOUT_SECONDS}（600 秒），与平台工具执行
 * 兜底（30 分钟）同量级，模型显式传入的 timeout 仍然优先。输出格式与框架版保持一致
 * （Exit code + 输出 + truncated 标记），不改变任何下游解析。
 *
 * <p>装配：{@code AgentAssemblyService} 在文件系统后端构造后注册本工具，并调用
 * {@code builder.disableShellTool()} 阻止框架再注册同名工具（同名注册/覆盖在任何
 * 时机都不可靠，直接禁用框架版）。</p>
 */
public final class PlatformShellExecuteTool {

    /**
     * execute 默认超时（秒）：与工具执行兜底同量级，更长任务由模型显式声明 timeout。
     * 运行态文件系统（{@code RuntimeLocalFilesystemSpec}）构造 shell 后端时复用同一值。
     */
    public static final int SHELL_EXECUTE_TIMEOUT_SECONDS = 600;

    /** execute 输出捕获上限（字节）：超限截断并附 truncated 标记，防单条命令撑爆上下文。 */
    static final int SHELL_EXECUTE_MAX_OUTPUT_BYTES = 100_000;

    private final AbstractSandboxFilesystem sandbox;

    PlatformShellExecuteTool(AbstractSandboxFilesystem sandbox) {
        this.sandbox = sandbox;
    }

    /**
     * @param runtimeContext 框架注入的每轮运行上下文（非模型参数），可能为 null
     */
    @io.agentscope.core.tool.Tool(
            name = "execute",
            description =
                    "Execute a shell command. Use for git, npm, build, test, and other terminal"
                        + " operations. Returns combined output and exit code. If a dedicated tool"
                        + " exists (e.g., read_file, write_file), you MUST use it instead of shell"
                        + " commands. For long-running commands pass an explicit timeout (seconds);"
                        + " the default is 600s.")
    public String execute(
            RuntimeContext runtimeContext,
            @ToolParam(name = "command", description = "Shell command to execute") String command,
            @ToolParam(
                            name = "working_directory",
                            description =
                                    "Working directory (relative to workspace root, optional)",
                            required = false)
                    String workingDirectory,
            @ToolParam(
                            name = "timeout",
                            description =
                                    "Timeout in seconds (default: 600, max: 3600)",
                            required = false)
                    Integer timeout) {
        if (command == null || command.isBlank()) {
            return "Error: command must be a non-empty string.";
        }
        String effectiveCommand = command;
        if (workingDirectory != null && !workingDirectory.isBlank()) {
            String wd = workingDirectory.strip();
            if (wd.startsWith("/") || wd.startsWith("~") || wd.contains("..")) {
                return "Error: working_directory must be a relative path within the workspace"
                        + " (absolute paths, '~', and '..' are not allowed).";
            }
            effectiveCommand = commandWithWorkingDirectory(
                    wd, command, System.getProperty("os.name").toLowerCase().contains("win"));
        }

        int timeoutSeconds = timeout != null && timeout > 0 ? timeout : SHELL_EXECUTE_TIMEOUT_SECONDS;
        ExecuteResponse result = sandbox.execute(runtimeContext, effectiveCommand, timeoutSeconds);

        StringBuilder sb = new StringBuilder();
        sb.append("Exit code: ").append(result.exitCode()).append("\n");
        if (result.output() != null && !result.output().isBlank()) {
            sb.append("\n").append(result.output());
        }
        if (result.truncated()) {
            sb.append("\n(output was truncated)");
        }
        return sb.toString();
    }

    static String commandWithWorkingDirectory(
            String workingDirectory, String command, boolean windows) {
        if (windows) {
            return "cd /d \"" + workingDirectory.replace("\"", "\"\"") + "\" && " + command;
        }
        return "cd '" + workingDirectory.replace("'", "'\\''") + "' && " + command;
    }
}
