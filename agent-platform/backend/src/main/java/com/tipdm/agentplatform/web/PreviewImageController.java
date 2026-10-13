package com.tipdm.agentplatform.web;

import com.tipdm.agentplatform.service.ImageGenerationTool;
import com.tipdm.agentplatform.web.error.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * 封面预览图：**不经智能体**直接调生图模型，把图落盘到该会话的 {@code artifacts/}。
 *
 * <p>为什么要这条捷径：封面图只依赖题面，不需要解题、不需要工具循环。走智能体要多付一轮
 * 模型往返、还要在 AGENTS.md 里维护工具白名单，且模型可能"不按你说的调工具"。这里直接
 * 一次 HTTP 出图，可预期、可复用。</p>
 *
 * <p><strong>落盘位置与会话产物同源</strong>：{@code runtimes/{agentId}/{sessionId}/artifacts/}，
 * 目录名取自 {@code agent-platform.artifacts-dir}（默认 {@code artifacts}），与
 * {@link SessionArtifactController} 读取时用的前缀是同一个值 —— 生成完立刻能被产物接口列出来。</p>
 *
 * <p><strong>归属校验</strong>沿用会话那条路：先按 {@code (agentId, sessionId)} 查归属，
 * 非本人一律 404（不暴露他人会话存在性）。</p>
 */
@RestController
@RequestMapping("/api/agents/{agentId}/sessions/{sessionId}/preview-image")
public class PreviewImageController {

    private static final Logger log = LoggerFactory.getLogger(PreviewImageController.class);

    /** 默认文件名。同一道题重复生成即覆盖 —— 封面是"一题一张"，不做版本堆积。 */
    private static final String DEFAULT_FILE_NAME = "preview-cover.png";

    /** 文件名白名单：挡掉路径穿越与奇怪字符（只放行字母数字与 {@code . _ -}）。 */
    private static final Pattern SAFE_NAME = Pattern.compile("^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$");

    private final SessionAccessGuard accessGuard;

    /** 产物目录名，与 {@link SessionArtifactController} 同源。 */
    @Value("${agent-platform.artifacts-dir:artifacts}")
    private String artifactsDirName;

    @Value("${agent-platform.image-generation.base-url:}")
    private String generationBaseUrl;

    /** 生图专用 key；留空回退读图那把（同 {@code AgentAssemblyService} 的回退口径）。 */
    @Value("${agent-platform.image-generation.api-key:}")
    private String generationApiKey;

    @Value("${agent-platform.image.api-key:}")
    private String imageApiKey;

    @Value("${agent-platform.image-generation.model:gpt-image-2}")
    private String generationModel;

    public PreviewImageController(SessionAccessGuard accessGuard) {
        this.accessGuard = accessGuard;
    }

    /**
     * 生成一张封面并写入该会话的 {@code artifacts/}。
     *
     * @param body {@code prompt} 必填（由前端按题面拼），{@code fileName} 可选
     * @return 落盘后的**相对产物路径**，可直接喂给 {@code GET …/artifacts/content?path=}
     */
    @PostMapping
    public PreviewImageResponse generate(
            @PathVariable UUID agentId,
            @PathVariable String sessionId,
            @RequestBody(required = false) PreviewImageRequest body,
            HttpServletRequest request) {

        String userId = accessGuard.requireUserId(request);
        Path sessionRoot = accessGuard.requireOwnedSessionRoot(agentId, userId, sessionId, request);

        String apiKey = notBlank(generationApiKey) ? generationApiKey : imageApiKey;
        if (!notBlank(generationBaseUrl) || !notBlank(apiKey)) {
            throw ApiException.badRequest(
                    "未配置生图端点：请设置 agent-platform.image-generation.base-url 与 "
                            + "agent-platform.image-generation.api-key（或回退用的 image.api-key）");
        }
        String prompt = body == null ? null : body.prompt();
        if (!notBlank(prompt)) {
            throw ApiException.badRequest("prompt 不能为空");
        }
        String fileName = safeFileName(body == null ? null : body.fileName());

        ImageGenerationTool.GeneratedImage image;
        try {
            image = ImageGenerationTool.generateImage(generationBaseUrl, apiKey, generationModel, prompt);
        } catch (Exception e) {
            // 上游失败原因（渠道没开 / 余额 / 模型名不对）要原样带给调用方，别拍平成"生成失败"
            log.warn("封面生图失败：agent={} session={} model={} error={}",
                    agentId, sessionId, generationModel, e.toString());
            throw ApiException.badRequest("生图失败：" + e.getMessage());
        }

        try {
            Path dir = sessionRoot.resolve(artifactsDirName);
            Files.createDirectories(dir);
            Files.write(dir.resolve(fileName), image.data());
        } catch (IOException e) {
            log.error("封面写盘失败：agent={} session={} file={} error={}",
                    agentId, sessionId, fileName, e.toString());
            throw ApiException.badRequest("封面写盘失败：" + e.getMessage());
        }

        String relPath = artifactsDirName + "/" + fileName;
        log.info("封面已写入产物：agent={} session={} path={} bytes={} model={}",
                agentId, sessionId, relPath, image.data().length, generationModel);
        return new PreviewImageResponse(relPath, fileName, image.data().length, image.contentType());
    }

    private static boolean notBlank(String value) {
        return value != null && !value.isBlank();
    }

    /** 文件名兜底与校验：留空给默认名；不合规直接 400，不静默改写（免得前后端对不上）。 */
    private static String safeFileName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (name.isEmpty()) {
            return DEFAULT_FILE_NAME;
        }
        if (!SAFE_NAME.matcher(name).matches()) {
            throw ApiException.badRequest("非法文件名（只允许字母数字与 . _ -）：" + raw);
        }
        return name;
    }

    /** 请求体：{@code prompt} 必填，{@code fileName} 可选。 */
    public record PreviewImageRequest(String prompt, String fileName) {
    }

    /** 响应：{@code path} 是相对产物路径（含 artifacts 前缀），直接回传给产物接口即可。 */
    public record PreviewImageResponse(String path, String fileName, long size, String mimeType) {
    }
}
