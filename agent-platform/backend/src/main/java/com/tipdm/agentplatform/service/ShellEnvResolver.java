package com.tipdm.agentplatform.service;

import io.agentscope.core.agent.RuntimeContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * shell 子进程环境解析：基础白名单环境 + 会话级 {@code .env.local} 覆盖。
 *
 * <p>从 {@code AgentAssemblyService} 抽出，一是让 shell 环境策略有单一出处，二是该文件
 * 已逼近 checkstyle 的 1500 行上限（2026-10-09）。</p>
 *
 * <p><b>基础环境只放白名单项</b>，绝不继承宿主环境（避免 API key 之类泄漏）；装配期
 * {@code LocalFilesystemWithShell} 的 env 必须非空，否则框架会把后端进程的全部环境变量
 * 继承给子进程。</p>
 *
 * <p><b>会话级覆盖</b>：每个任务（会话）可在自己的产物目录放 {@code .env.local}，
 * 逐行 {@code KEY=VALUE}，执行期作为 shell 前缀注入 —— 各任务环境互不影响。</p>
 */
public final class ShellEnvResolver {

    private static final Logger log = LoggerFactory.getLogger(ShellEnvResolver.class);

    /** 非 Windows 宿主的 PATH：真实 shell 需要它才能解析 python3 / ls 等命令名。 */
    private static final String UNIX_SHELL_PATH = "/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin";

    private ShellEnvResolver() {
    }

    /** @return 是否 Windows 宿主 */
    public static boolean isWindowsHost() {
        return System.getProperty("os.name", "").toLowerCase().contains("win");
    }

    /**
     * 基础 shell 环境（白名单）。
     *
     * <p>2026-10-09 修正：原实现只给 unix PATH（macOS/Linux 位置），Windows 宿主上 execute
     * 必然解析不到 where / python / cmd —— 表现为「智能体查环境时找不到命令、只能反复自证」。
     * 此处按宿主 OS 分支：Windows 给出 System32 系 PATH 与 SystemRoot / COMSPEC / PATHEXT
     * 等 cmd 运行必需变量（取值取自宿主同名变量，仅这几个键，不含其它变量）。</p>
     */
    public static Map<String, String> baseEnvironment() {
        Map<String, String> env = new LinkedHashMap<>();
        if (isWindowsHost()) {
            String sysRoot = System.getenv("SystemRoot");
            if (sysRoot == null || sysRoot.isBlank()) {
                sysRoot = System.getenv("windir");
            }
            if (sysRoot == null || sysRoot.isBlank()) {
                sysRoot = "C:\\Windows";
            }
            String sys32 = sysRoot + "\\System32";
            env.put("PATH", String.join(";",
                    sys32,
                    sysRoot,
                    sys32 + "\\Wbem",
                    sys32 + "\\WindowsPowerShell\\v1.0",
                    sys32 + "\\OpenSSH"));
            env.put("SystemRoot", sysRoot);
            env.put("windir", sysRoot);
            env.put("COMSPEC", sys32 + "\\cmd.exe");
            env.put("PATHEXT", ".COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC");
        } else {
            env.put("PATH", UNIX_SHELL_PATH);
        }
        return env;
    }

    /**
     * 把会话目录的 {@code .env.local} 与 {@code python_path.txt} 作为 shell 前缀注入命令 ——
     * 每个任务一份环境（各自的 PATH / PYTHONPATH / 解释器），互不影响。
     *
     * <p>始终注入三个只读定位变量，供 skill 脚本使用：</p>
     * <ul>
     *   <li>{@code SMYY_SESSION_DIR} —— 该会话的工作目录绝对路径（也就是 execute 的 cwd）；</li>
     *   <li>{@code SMYY_SKILLS_DIR} —— 物化后的技能目录绝对路径（{@code <运行态根>/.harness/skills}）；</li>
     *   <li>{@code SMYY_PYTHON} —— 会话目录 {@code python_path.txt} 的首个非空行（解释器绝对路径），
     *       文件不存在则不注入。</li>
     * </ul>
     *
     * <p>{@code .env.local} 格式：逐行 {@code KEY=VALUE}，{@code #} 开头为注释、空行忽略；
     * 值两端成对引号剥除，同名键覆盖上面两个变量。Windows 用
     * {@code set "KEY=VALUE" & } 前缀，其余平台用 {@code KEY=VALUE } 前缀。</p>
     */
    public static String withSessionEnv(SessionWorkspaceManager sessionWorkspaceManager,
                                        RuntimeContext ctx, String command) {
        if (ctx == null || sessionWorkspaceManager == null) {
            return command;
        }
        String sessionId = ctx.getSessionId();
        String agentId = ctx.get("agentId");
        if (sessionId == null || sessionId.isBlank() || agentId == null || agentId.isBlank()) {
            return command;
        }
        Path sessionDir;
        try {
            sessionDir = sessionWorkspaceManager.resolveSessionDir(agentId, sessionId);
        } catch (RuntimeException e) {
            return command;
        }
        Map<String, String> vars = new LinkedHashMap<>();
        vars.put("SMYY_SESSION_DIR", sessionDir.toAbsolutePath().toString());
        // 物化后的技能目录绝对路径（<运行态根>/.harness/skills）。
        // execute 的 cwd 自 2026-10-09 起是本会话目录，`.harness\skills\...` 这种
        // 「相对运行态根」的写法不再可用 —— 技能脚本一律经本变量拼绝对路径调用。
        try {
            vars.put("SMYY_SKILLS_DIR",
                    sessionWorkspaceManager.resolveRuntimeRoot(agentId)
                            .resolve(".harness").resolve("skills")
                            .toAbsolutePath().toString());
        } catch (RuntimeException e) {
            log.warn("Failed to resolve skills dir for agent {}: {}", agentId, e.getMessage());
        }
        Path pyFile = sessionDir.resolve("python_path.txt");
        if (Files.isRegularFile(pyFile)) {
            try {
                Files.readAllLines(pyFile, StandardCharsets.UTF_8).stream()
                        .map(String::strip)
                        .filter(line -> !line.isEmpty() && !line.startsWith("#"))
                        .findFirst()
                        .ifPresent(py -> vars.put("SMYY_PYTHON", py));
            } catch (IOException e) {
                log.warn("Failed to read session python_path.txt {}: {}", pyFile, e.getMessage());
            }
        }
        Path envFile = sessionDir.resolve(".env.local");
        if (Files.isRegularFile(envFile)) {
            try {
                for (String raw : Files.readAllLines(envFile, StandardCharsets.UTF_8)) {
                    String line = raw.strip();
                    if (line.isEmpty() || line.startsWith("#")) {
                        continue;
                    }
                    int eq = line.indexOf('=');
                    if (eq <= 0) {
                        continue;
                    }
                    String key = line.substring(0, eq).strip();
                    String value = line.substring(eq + 1).strip();
                    if (value.length() >= 2
                            && ((value.startsWith("\"") && value.endsWith("\""))
                                    || (value.startsWith("'") && value.endsWith("'")))) {
                        value = value.substring(1, value.length() - 1);
                    }
                    if (!key.isEmpty()) {
                        vars.put(key, value);
                    }
                }
            } catch (IOException e) {
                log.warn("Failed to read session env {}: {}", envFile, e.getMessage());
            }
        }
        boolean windows = isWindowsHost();
        StringBuilder prefix = new StringBuilder();
        for (Map.Entry<String, String> entry : vars.entrySet()) {
            if (windows) {
                prefix.append("set \"").append(entry.getKey()).append('=')
                        .append(entry.getValue()).append("\" & ");
            } else {
                prefix.append(entry.getKey()).append('=').append(entry.getValue()).append(' ');
            }
        }
        return prefix.append(command).toString();
    }
}
