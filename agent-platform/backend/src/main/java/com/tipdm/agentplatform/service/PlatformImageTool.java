package com.tipdm.agentplatform.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import reactor.core.publisher.Mono;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 平台版读图工具：走 <b>OpenAI 兼容</b>的多模态端点（自建中转 / 官方均可），
 * 与框架的 {@link io.agentscope.extensions.model.dashscope.tool.DashScopeMultiModalTool}
 * 相比，不依赖百炼原生协议 —— 后者的端点在依赖里写死为 {@code dashscope.aliyuncs.com}，
 * OpenAI 兼容中转（kuaipao 等）无法复用。
 *
 * <p>工具名、入参 schema 与 {@link ImageTools#READ_IMAGE_TOOL} 完全一致（{@code read_image}，
 * 参数 {@code image} + {@code prompt}），因此智能体的 tools 白名单与技能里的调用方式无需改动。</p>
 *
 * <p>配置来源：{@code agent-platform.image.base-url} / {@code .api-key} / {@code .model}
 * （env {@code AGENT_PLATFORM_IMAGE_BASE_URL} / {@code _API_KEY} / {@code _MODEL}）。
 * 装配期的优先级见 {@code AgentAssemblyService.buildToolkit}：先中转、后 DashScope、都没有则跳过。</p>
 */
public final class PlatformImageTool {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    /** 读图请求超时：多模态模型读一页题目图片通常在数十秒内。 */
    private static final Duration TIMEOUT = Duration.ofSeconds(180);

    private PlatformImageTool() {
    }

    /**
     * 构建读图工具（OpenAI 兼容端点）。
     *
     * @param baseUrl 形如 {@code https://host/v1} 的 OpenAI 兼容根地址（末尾斜杠可有可无）
     * @param apiKey  Bearer key
     * @param model   多模态模型名（如 {@code qwen3-vl-plus} / {@code qwen3.8-flash}）
     */
    public static ToolBase build(String baseUrl, String apiKey, String model) {
        final String endpoint = normalize(baseUrl) + "/chat/completions";
        final String vlModel = (model == null || model.isBlank()) ? "qwen3-vl-plus" : model;
        final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(20)).build();

        return new ToolBase(
                ImageTools.READ_IMAGE_TOOL,
                "读取图片内容并以文字描述返回。用于核对图片（如题目页码图、思维导图 PNG）的内容"
                        + "是否与文字材料对应。仅返回文字描述，不做主观审美判断。"
                        + "支持本地文件路径或可访问的 http(s) 图片 URL。",
                readImageProperties(),
                true,   // readOnly
                true,   // concurrencySafe
                false,  // mcp
                null,   // mcpName
                false,  // externalTool
                false   // stateInjected
        ) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
                Map<String, Object> input = param.getInput();
                String image = asString(input.get("image"));
                String prompt = asString(input.get("prompt"));
                String callId = param.getToolUseBlock().getId();

                if (image == null || image.isBlank()) {
                    return Mono.just(ok(callId, "read_image: 'image' 参数（图片路径或 URL）不能为空"));
                }
                String effectivePrompt = (prompt == null || prompt.isBlank()) ? "Describe the image" : prompt;

                return Mono.fromCallable(() -> callModel(client, endpoint, apiKey, vlModel, image, effectivePrompt))
                        .map(text -> ok(callId, text))
                        .onErrorResume(err -> Mono.just(ok(callId,
                                "read_image: 读图异常：" + rootMessage(err))));
            }
        };
    }

    /** 真正发请求：把本地图片读成 data URL，或直接透传 http(s) URL。 */
    private static String callModel(HttpClient client, String endpoint, String apiKey,
                                    String model, String image, String prompt) throws Exception {
        String imageUrl = toImageUrl(image);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("model", model);
        payload.put("max_tokens", 1500);
        payload.put("messages", List.of(Map.of("role", "user", "content", List.of(
                Map.of("type", "text", "text", prompt),
                Map.of("type", "image_url", "image_url", Map.of("url", imageUrl))
        ))));

        HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint))
                .timeout(TIMEOUT)
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + apiKey)
                .POST(HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(payload)))
                .build();

        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() / 100 != 2) {
            throw new IOException("HTTP " + response.statusCode() + "：" + abbreviate(response.body()));
        }

        JsonNode root = MAPPER.readTree(response.body());
        JsonNode content = root.path("choices").path(0).path("message").path("content");
        String text = content.isTextual() ? content.asText() : content.toString();
        if (text == null || text.isBlank()) {
            throw new IOException("模型未返回文字描述：" + abbreviate(response.body()));
        }
        return text;
    }

    /** 本地路径 → data URL；http(s) 则原样使用。 */
    private static String toImageUrl(String image) throws IOException {
        String lower = image.toLowerCase();
        if (lower.startsWith("http://") || lower.startsWith("https://") || lower.startsWith("data:")) {
            return image;
        }
        Path path = Path.of(image);
        if (!Files.isRegularFile(path)) {
            throw new IOException("图片文件不存在：" + image);
        }
        byte[] bytes = Files.readAllBytes(path);
        return "data:" + mimeOf(lower) + ";base64," + Base64.getEncoder().encodeToString(bytes);
    }

    private static String mimeOf(String fileName) {
        if (fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")) {
            return "image/jpeg";
        }
        if (fileName.endsWith(".webp")) {
            return "image/webp";
        }
        if (fileName.endsWith(".gif")) {
            return "image/gif";
        }
        return "image/png";
    }

    private static String normalize(String baseUrl) {
        String url = baseUrl == null ? "" : baseUrl.trim();
        while (url.endsWith("/")) {
            url = url.substring(0, url.length() - 1);
        }
        return url;
    }

    private static ToolResultBlock ok(String callId, String text) {
        return ToolResultBlock.of(callId, ImageTools.READ_IMAGE_TOOL,
                TextBlock.builder().text(text).build());
    }

    private static String asString(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static String rootMessage(Throwable err) {
        Throwable t = err;
        while (t.getCause() != null && t.getCause() != t) {
            t = t.getCause();
        }
        return t.getMessage() == null ? t.toString() : t.getMessage();
    }

    private static String abbreviate(String text) {
        if (text == null) {
            return "";
        }
        return text.length() <= 400 ? text : text.substring(0, 400) + "…";
    }

    /** 与 {@code ImageTools} 保持同一份入参 schema（image + prompt）。 */
    private static Map<String, Object> readImageProperties() {
        Map<String, Object> props = new LinkedHashMap<>();
        props.put("image", Map.of(
                "type", "string",
                "description", "图片路径（本地文件绝对路径）或 http(s) 图片 URL"));
        props.put("prompt", Map.of(
                "type", "string",
                "description", "读图指令，说明要提取/核对哪些信息（可选，默认整体描述图片）"));
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "object");
        schema.put("properties", props);
        schema.put("required", List.of("image"));
        return schema;
    }
}
