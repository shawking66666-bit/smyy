package com.tipdm.agentplatform.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.agentscope.core.message.TextBlock;
import io.agentscope.core.message.ToolResultBlock;
import io.agentscope.core.tool.ToolBase;
import io.agentscope.core.tool.ToolCallParam;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reactor.core.publisher.Mono;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 平台版图像生成工具：调用 OpenAI 兼容的 images/generations 接口，返回图片 data URL。
 */
public final class ImageGenerationTool {

    public static final String TOOL_NAME = "generate_image";

    /** 模型名兜底（配置留空时用）。 */
    private static final String DEFAULT_MODEL = "gpt-image-2";

    private static final Logger log = LoggerFactory.getLogger(ImageGenerationTool.class);
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(20);
    private static final Duration REQUEST_TIMEOUT = Duration.ofMinutes(5);
    /** 出图张数：固定 1。 */
    private static final int IMAGE_COUNT = 1;
    /**
     * 出图尺寸：**横向**（gpt-image 系列的标准横向档）。
     *
     * <p>封面是卡片/横幅用途，方形（1024x1024）裁不出合适的横向构图，所以定在 1536x1024。
     * 提示词里写"横向"是不算数的 —— 比例只由这个参数决定。</p>
     */
    private static final String IMAGE_SIZE = "1536x1024";

    private ImageGenerationTool() {
    }

    /**
     * 出图结果：图片字节 + 内容类型。
     *
     * <p>抽出来是为了让**非智能体路径**（例如封面预生成接口）复用同一条 HTTP 与解析逻辑，
     * 而不是各自再写一份「POST → 取 data[0].b64_json / data[0].url」。</p>
     */
    public record GeneratedImage(byte[] data, String contentType) {
    }

    /**
     * 直接出图，返回图片字节（不经智能体、不需要 Toolkit）。
     *
     * @param baseUrl OpenAI 兼容端点根地址，代码统一追加 {@code /v1/images/generations}
     * @param apiKey  Bearer key（⚠ 中转站上生图与读图常是不同分组的 key，别混用）
     * @param model   模型名，留空回退 {@code gpt-image-2}
     * @param prompt  提示词
     */
    public static GeneratedImage generateImage(String baseUrl, String apiKey, String model, String prompt)
            throws Exception {
        HttpClient client = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();
        return generate(client, endpointOf(baseUrl), apiKey, modelOf(model), prompt);
    }

    /** 端点拼接：{@code <baseUrl>/v1/images/generations}。 */
    public static String endpointOf(String baseUrl) {
        return normalize(baseUrl) + "/v1/images/generations";
    }

    /** 模型名兜底。 */
    public static String modelOf(String model) {
        return model == null || model.isBlank() ? DEFAULT_MODEL : model;
    }

    /**
     * 把出图结果包成 data URL —— 智能体工具返回值用这个；
     * 站点侧要落盘成文件则直接取 {@link GeneratedImage#data()}。
     */
    public static String dataUrl(GeneratedImage image) {
        return "data:" + image.contentType() + ";base64,"
                + Base64.getEncoder().encodeToString(image.data());
    }

    public static ToolBase build(String baseUrl, String apiKey, String model) {
        String endpoint = endpointOf(baseUrl);
        String generationModel = modelOf(model);
        HttpClient client = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();

        return new ToolBase(
                TOOL_NAME,
                "根据 prompt 生成预览图。返回 Base64 data URL；生成后应按当前产物规则写入 artifacts/。",
                properties(),
                false,
                true,
                false,
                null,
                false,
                false
        ) {
            @Override
            public Mono<ToolResultBlock> callAsync(ToolCallParam param) {
                String callId = param.getToolUseBlock().getId();
                String prompt = asString(param.getInput().get("prompt"));
                if (prompt == null || prompt.isBlank()) {
                    return Mono.just(result(callId, "generate_image: 'prompt' 参数不能为空"));
                }

                return Mono.fromCallable(() -> generate(client, endpoint, apiKey, generationModel, prompt))
                        .map(image -> result(callId, dataUrl(image)))
                        .onErrorResume(error -> {
                            String message = rootMessage(error);
                            log.error("图像生成失败：url={}，model={}，error={}",
                                    endpoint, generationModel, message, error);
                            return Mono.just(result(callId, "generate_image: 图像生成失败：" + message));
                        });
            }
        };
    }

    private static GeneratedImage generate(HttpClient client, String endpoint, String apiKey,
                                           String model, String prompt) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("model", model);
        payload.put("prompt", prompt);
        payload.put("n", IMAGE_COUNT);
        payload.put("size", IMAGE_SIZE);

        HttpRequest request = HttpRequest.newBuilder(URI.create(endpoint))
                .timeout(REQUEST_TIMEOUT)
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + apiKey)
                .POST(HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(payload)))
                .build();

        HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
        log.info("图像生成响应：url={}，model={}，statusCode={}", endpoint, model, response.statusCode());
        if (response.statusCode() / 100 != 2) {
            throw new IOException("HTTP " + response.statusCode() + "：" + abbreviate(response.body()));
        }

        JsonNode data = MAPPER.readTree(response.body()).path("data").path(0);
        JsonNode encoded = data.path("b64_json");
        if (encoded.isTextual() && !encoded.asText().isBlank()) {
            return new GeneratedImage(Base64.getDecoder().decode(encoded.asText()), "image/png");
        }

        JsonNode url = data.path("url");
        if (url.isTextual() && !url.asText().isBlank()) {
            return downloadImage(client, url.asText());
        }

        throw new IOException("响应中没有 data[0].b64_json 或 data[0].url：" + abbreviate(response.body()));
    }

    private static GeneratedImage downloadImage(HttpClient client, String imageUrl) throws Exception {
        HttpRequest request = HttpRequest.newBuilder(URI.create(imageUrl))
                .timeout(REQUEST_TIMEOUT)
                .GET()
                .build();
        HttpResponse<byte[]> response = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
        log.info("下载图像响应：url={}，statusCode={}", imageUrl, response.statusCode());
        if (response.statusCode() / 100 != 2) {
            throw new IOException("图片下载 HTTP " + response.statusCode() + "：" + imageUrl);
        }

        String contentType = response.headers().firstValue("Content-Type").orElse("image/png");
        int semicolon = contentType.indexOf(';');
        if (semicolon >= 0) {
            contentType = contentType.substring(0, semicolon);
        }
        return new GeneratedImage(response.body(), contentType);
    }

    private static Map<String, Object> properties() {
        Map<String, Object> properties = new LinkedHashMap<>();
        properties.put("prompt", Map.of(
                "type", "string",
                "description", "用于生成预览图的完整图像提示词"));
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "object");
        schema.put("properties", properties);
        schema.put("required", List.of("prompt"));
        return schema;
    }

    private static ToolResultBlock result(String callId, String text) {
        return ToolResultBlock.of(callId, TOOL_NAME, TextBlock.builder().text(text).build());
    }

    private static String normalize(String baseUrl) {
        String url = baseUrl == null ? "" : baseUrl.trim();
        while (url.endsWith("/")) {
            url = url.substring(0, url.length() - 1);
        }
        return url;
    }

    private static String asString(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static String rootMessage(Throwable error) {
        Throwable current = error;
        while (current.getCause() != null && current.getCause() != current) {
            current = current.getCause();
        }
        return current.getMessage() == null ? current.toString() : current.getMessage();
    }

    private static String abbreviate(String text) {
        if (text == null) {
            return "";
        }
        return text.length() <= 400 ? text : text.substring(0, 400) + "…";
    }
}
