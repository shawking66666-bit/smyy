package com.tipdm.agentplatform.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;

/**
 * 首页题库封面的落盘目录与对外访问前缀。
 *
 * <p>与 {@link KnowledgeBaseProperties} 同一套路：目录从配置读、默认挂在 workspace-root 下，
 * 数据本身只记相对文件名，便于整套工作区搬迁。</p>
 *
 * <p><strong>为什么访问前缀必须绕开 {@code /api}</strong>：首页卡片是用
 * {@code <img src="…">} 直接加载封面的，浏览器不会给它带 {@code Authorization} 头；
 * 而平台的 {@code JwtAuthFilter} 只拦 {@code /api/*} 与 {@code /agui/*}，
 * 所以 {@code /covers/**} 这种非 api 前缀天然免鉴权，正好适合放公开静态图。</p>
 */
@Component
public class ProblemCoverProperties {

    private static final Logger log = LoggerFactory.getLogger(ProblemCoverProperties.class);

    /** 配置留空时的访问前缀。 */
    private static final String DEFAULT_URL_PREFIX = "/covers";

    /**
     * 随包发布的**种子封面**（打进 jar 的 classpath 目录）。
     *
     * <p>为什么要它：生成目录是本机运行期产物（像 {@code workspace/runtimes/} 一样不进 git），
     * 新环境 / 生产服务器上那个目录是空的，首页就会静默回退成旧封面。把一份成品放进 jar 里兜底，
     * 就变成「**生成页优先、种子页兜底**」—— 部署只要发 jar，封面一定是齐的，且不需要在任何环境重跑生成（省钱）。</p>
     */
    public static final String SEED_LOCATION = "classpath:/seed/hero-covers/";

    /** 种子封面在 classpath 下的相对目录（不含 {@code classpath:} 前缀）。 */
    private static final String SEED_DIR = "seed/hero-covers";

    /** 某个封面文件名对应的种子资源路径。 */
    public static String seedResource(String fileName) {
        return SEED_DIR + "/" + fileName;
    }

    private final Path root;

    private final String urlPrefix;

    public ProblemCoverProperties(
            @Value("${agent-platform.problem-cover.root:"
                    + "${agent-platform.workspace-root}/hero-covers}") String root,
            @Value("${agent-platform.problem-cover.url-prefix:" + DEFAULT_URL_PREFIX + "}") String urlPrefix) {
        this.root = Paths.get(root).toAbsolutePath().normalize();
        this.urlPrefix = normalizePrefix(urlPrefix);
        try {
            Files.createDirectories(this.root);
            log.info("首页封面目录：{}（对外访问 {}/**）", this.root, this.urlPrefix);
        } catch (IOException e) {
            throw new IllegalStateException("无法创建首页封面目录: " + this.root, e);
        }
    }

    /** 封面文件的落盘根目录（绝对路径）。 */
    public Path root() {
        return root;
    }

    /** 对外访问前缀，形如 {@code /covers}，不带结尾斜杠。 */
    public String urlPrefix() {
        return urlPrefix;
    }

    /** 统一成 {@code /xxx} 且不以斜杠结尾；传空回退默认值。 */
    private static String normalizePrefix(String raw) {
        String prefix = raw == null ? "" : raw.trim();
        if (prefix.isEmpty()) {
            return DEFAULT_URL_PREFIX;
        }
        if (!prefix.startsWith("/")) {
            prefix = "/" + prefix;
        }
        while (prefix.length() > 1 && prefix.endsWith("/")) {
            prefix = prefix.substring(0, prefix.length() - 1);
        }
        return prefix;
    }
}
