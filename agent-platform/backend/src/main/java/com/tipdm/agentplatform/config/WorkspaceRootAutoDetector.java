package com.tipdm.agentplatform.config;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.HashMap;
import java.util.Map;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

/**
 * 启动期自动探测仓库根，免去每台设备手工填写工作区 / 日志路径。
 *
 * <p>背景：{@code AGENT_PLATFORM_WORKSPACE_ROOT} 与日志文件路径过去写死在 .env 里，
 * 换机器、换盘符 / 用户名就得改。本类在 Spring 读完配置后（此时 .env 已载入）从「启动目录」
 * （{@code user.dir}，即 IDE / mvn / java -jar 各自的 cwd）向上逐级查找，命中
 * 「含 {@code workspace/agents} 的目录」即认定其为仓库根，据此推出：
 *
 * <ul>
 *   <li>{@code AGENT_PLATFORM_WORKSPACE_ROOT} = {@code <仓库根>/workspace}</li>
 *   <li>{@code AGENT_PLATFORM_LOG_FILE} = {@code <仓库根>/logs/backend.log}（仅在未显式配置时补）</li>
 * </ul>
 *
 * <p>只在用户**没有**给出有效路径时才生效：显式配置（真实环境变量或 .env）且该目录确实存在 →
 * 原样尊重。因此需要固定到某个具体目录时，照旧在 .env 或环境变量里写绝对路径即可覆盖。
 *
 * <p>注册见 {@code META-INF/spring.factories}；无 {@code Ordered} 实现，故按
 * {@code LOWEST_PRECEDENCE} 执行，晚于负责加载 application.yml / .env 的
 * {@code ConfigDataEnvironmentPostProcessor}，能读到 .env 里的显式值。
 */
public class WorkspaceRootAutoDetector implements EnvironmentPostProcessor {

    /** 工作区根键名（.env / 环境变量均用此名）。 */
    private static final String WORKSPACE_ROOT_KEY = "AGENT_PLATFORM_WORKSPACE_ROOT";
    /** 日志文件键名；application.yml 的 logging.file.name 取它。 */
    private static final String LOG_FILE_KEY = "AGENT_PLATFORM_LOG_FILE";
    /** 仓库里工作区目录名。 */
    private static final String WORKSPACE_DIR = "workspace";
    /** 工作区里 Agent 定义目录名，作为「这就是仓库根」的判据。 */
    private static final String AGENTS_DIR = "agents";
    /** 自动探测属性的来源名，便于排查。 */
    private static final String SOURCE_NAME = "smyy-auto-detected-paths";

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        // 已显式配置且路径有效 → 不干预（尊重用户/环境变量）
        if (hasUsablePath(environment.getProperty(WORKSPACE_ROOT_KEY))) {
            return;
        }
        Path workspaceRoot = detectWorkspaceRoot();
        if (workspaceRoot == null) {
            // 探测不到就保持 application.yml 的兜底值（${user.dir}/workspace）
            return;
        }

        Map<String, Object> detected = new HashMap<>();
        detected.put(WORKSPACE_ROOT_KEY, workspaceRoot.toString());
        // 日志文件：未显式配置时补一个仓库根下的默认落点（<仓库根>/logs/backend.log）
        if (isBlank(environment.getProperty(LOG_FILE_KEY))) {
            Path repoRoot = workspaceRoot.getParent();
            if (repoRoot != null) {
                detected.put(LOG_FILE_KEY, repoRoot.resolve("logs").resolve("backend.log").toString());
            }
        }
        environment.getPropertySources().addFirst(new MapPropertySource(SOURCE_NAME, detected));
    }

    /**
     * 从 cwd 向上查找仓库根，返回其 {@code workspace} 目录；找不到返回 {@code null}。
     */
    private Path detectWorkspaceRoot() {
        for (Path dir = cwd(); dir != null; dir = dir.getParent()) {
            Path candidate = dir.resolve(WORKSPACE_DIR);
            if (Files.isDirectory(candidate.resolve(AGENTS_DIR))) {
                return candidate;
            }
            // cwd 本身已经落在 workspace 目录里
            if (WORKSPACE_DIR.equals(fileName(dir)) && Files.isDirectory(dir.resolve(AGENTS_DIR))) {
                return dir;
            }
        }
        return null;
    }

    private static Path cwd() {
        return Paths.get(System.getProperty("user.dir", "")).toAbsolutePath().normalize();
    }

    private static String fileName(Path path) {
        Path name = path.getFileName();
        return name == null ? null : name.toString();
    }

    private static boolean hasUsablePath(String value) {
        if (isBlank(value)) {
            return false;
        }
        try {
            return Files.isDirectory(Paths.get(value).toAbsolutePath().normalize());
        } catch (RuntimeException ex) {
            // 非法路径（如含非法字符）→ 视为不可用，交给自动探测
            return false;
        }
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
