package com.tipdm.agentplatform.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tipdm.agentplatform.config.ProblemCoverProperties;
import com.tipdm.agentplatform.service.ImageGenerationTool;
import com.tipdm.agentplatform.web.error.ApiException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 首页题库封面：**不经智能体**，后端直接调生图模型，把图落盘成
 * {@code workspace/hero-covers/<slug>-cover.png}，再由 {@code /covers/**} 静态路由供
 * {@code <img src>} 直接加载。
 *
 * <p>与 {@link PreviewImageController} 的区别（两者都要，别互相替代）：那一条是"某个会话的产物"，
 * 落进 {@code runtimes/{agentId}/{sessionId}/artifacts/}，只有工作台产物卡能看；这一条是"题库的封面"，
 * 一题一张、按 slug 覆盖，是首页卡片真正读的那份。</p>
 *
 * <p>出图要素（主题 / 核心对象 / 建模关系 / 可视化元素）来自 classpath 的
 * {@code problem-covers.json}，与前端 {@code PROBLEMS} 的 slug 一一对应 —— 换提示词改那个文件即可，
 * 不用碰 Java。</p>
 *
 * <p><strong>默认幂等</strong>：已存在的封面直接跳过，只有显式 {@code force=true} 才重出。
 * 出图是真实计费的外部调用，批量接口不该因为重跑一次就再把钱花一遍。</p>
 */
@RestController
@RequestMapping("/api/problem-covers")
public class ProblemCoverController {

    private static final Logger log = LoggerFactory.getLogger(ProblemCoverController.class);

    /** 出图要素表（classpath 资源）。 */
    private static final String SPEC_RESOURCE = "problem-covers.json";

    /** 落盘文件名后缀：{@code <slug>-cover.png}。 */
    private static final String FILE_SUFFIX = "-cover.png";

    /** 封面来源：本机生成过。 */
    private static final String SRC_GENERATED = "generated";

    /** 封面来源：来自 jar 内的种子图（新环境开箱即有）。 */
    private static final String SRC_SEED = "seed";

    /** 封面来源：两处都没有，需要生成。 */
    private static final String SRC_MISSING = "missing";

    /** 统一的开头。 */
    private static final String PROMPT_HEAD =
            "为数学建模案例生成一张简约、理性、具有学术科技感的横向预览封面插画。\n\n";

    /** 统一的构图要求与禁止项，抽出来免得每道题重复一遍。 */
    private static final String PROMPT_STYLE =
            "\n构图要求：适用于宽幅横向网页卡片封面，画面主体集中在中央横向安全区域，"
            + "左右边缘只放背景或辅助元素；缩放到约 300×110 像素仍能辨认主题。"
            + "采用克制的编辑插画风格，结构清楚、留白充分、细节不过密。"
            + "使用青绿、蓝青、墨色为主，可用少量暖琥珀色强调关键过程；背景干净、低对比。"
            + "\n\n禁止出现文字、字母、数字、公式、标签、坐标轴刻度、logo、水印、边框、人物或无关装饰。"
            + "避免照片拼贴、卡通玩具感、过度复杂的仪表盘、密集网格与高饱和霓虹色。";

    private final ObjectMapper mapper = new ObjectMapper();

    private final ProblemCoverProperties properties;

    private final List<CoverSpec> specs;

    @Value("${agent-platform.image-generation.base-url:}")
    private String generationBaseUrl;

    /** 生图专用 key；留空回退读图那把（与 {@code AgentAssemblyService} 的回退口径一致）。 */
    @Value("${agent-platform.image-generation.api-key:}")
    private String generationApiKey;

    @Value("${agent-platform.image.api-key:}")
    private String imageApiKey;

    @Value("${agent-platform.image-generation.model:gpt-image-2}")
    private String generationModel;

    public ProblemCoverController(ProblemCoverProperties properties) {
        this.properties = properties;
        this.specs = loadSpecs();
    }

    /**
     * 列出题库封面清单（**不触发出图、不产生费用**），用来先看缺哪几张。
     *
     * @return 每条含 {@code exists} / {@code size} / {@code updatedAt} / {@code url}
     */
    @GetMapping
    public CoverListResponse list() {
        List<CoverState> states = new ArrayList<>();
        int ready = 0;
        for (CoverSpec spec : specs) {
            CoverState state = stateOf(spec);
            if (state.exists()) {
                ready++;
            }
            states.add(state);
        }
        return new CoverListResponse(states, states.size(), states.size() - ready, ready);
    }

    /**
     * 生成单道题的封面（已存在则跳过，除非 {@code force=true}）。
     *
     * @param slug 题目标识，与前端 {@code PROBLEMS[].coverImage} 的 slug 一致
     * @param body {@code prompt} 可覆盖内置提示词；{@code force} 强制重出
     */
    @PostMapping("/{slug}")
    public CoverResponse generate(
            @PathVariable String slug,
            @RequestBody(required = false) CoverRequest body) {
        CoverSpec spec = findSpec(slug);
        boolean force = body != null && Boolean.TRUE.equals(body.force());
        return ensureCover(spec, body == null ? null : body.prompt(), force);
    }

    /**
     * 批量生成。一张失败不打断整批 —— 出图是外部计费服务，失败原因要逐条带回去。
     *
     * @param body {@code slugs} 留空表示全部；{@code force} 强制重出
     */
    @PostMapping("/batch")
    public BatchResponse generateBatch(@RequestBody(required = false) BatchRequest body) {
        boolean force = body != null && Boolean.TRUE.equals(body.force());
        List<CoverSpec> targets = selectSpecs(body == null ? null : body.slugs());
        if (targets.isEmpty()) {
            throw ApiException.badRequest("没有匹配的题目；可用 slug 见 GET /api/problem-covers");
        }
        long startedAt = System.currentTimeMillis();
        List<CoverResponse> done = new ArrayList<>();
        Map<String, String> failed = new LinkedHashMap<>();
        for (CoverSpec spec : targets) {
            try {
                done.add(ensureCover(spec, null, force));
            } catch (RuntimeException e) {
                log.warn("首页封面生成失败：slug={} error={}", spec.slug(), e.getMessage());
                failed.put(spec.slug(), e.getMessage());
            }
        }
        long elapsed = System.currentTimeMillis() - startedAt;
        log.info("首页封面批量生成结束：成功 {} 张，失败 {} 张，耗时 {} ms",
                done.size(), failed.size(), elapsed);
        return new BatchResponse(done, failed, elapsed);
    }

    /** 单张：已存在且未 force 就复用；否则真调一次模型并覆盖写盘。 */
    private CoverResponse ensureCover(CoverSpec spec, String promptOverride, boolean force) {
        String apiKey = notBlank(generationApiKey) ? generationApiKey : imageApiKey;
        if (!notBlank(generationBaseUrl) || !notBlank(apiKey)) {
            throw ApiException.badRequest(
                    "未配置生图端点：请设置 agent-platform.image-generation.base-url 与 "
                            + "agent-platform.image-generation.api-key（或回退用的 image.api-key）");
        }

        Path file = properties.root().resolve(spec.slug() + FILE_SUFFIX);
        boolean generated = false;
        if (force || !available(spec.slug() + FILE_SUFFIX, file)) {
            writeOnce(spec, promptOverride, apiKey, file);
            generated = true;
        }
        CoverState state = stateOf(spec);
        return new CoverResponse(spec.slug(), spec.title(), file.getFileName().toString(),
                state.size(), "image/png", urlOf(spec.slug()), generated);
    }

    private void writeOnce(CoverSpec spec, String promptOverride, String apiKey, Path file) {
        ImageGenerationTool.GeneratedImage image;
        try {
            image = ImageGenerationTool.generateImage(generationBaseUrl, apiKey, generationModel,
                    promptOf(spec, promptOverride));
        } catch (Exception e) {
            log.warn("首页封面生图失败：slug={} model={} error={}",
                    spec.slug(), generationModel, e.toString());
            throw ApiException.badRequest("生图失败：" + e.getMessage());
        }
        try {
            Files.createDirectories(file.getParent());
            Files.write(file, image.data());
        } catch (IOException e) {
            throw ApiException.badRequest("封面写盘失败：" + e.getMessage());
        }
        log.info("首页封面已写入：slug={} file={} bytes={} model={} url={}",
                spec.slug(), file, image.data().length, generationModel, urlOf(spec.slug()));
    }

    /**
     * 某一题的可用性快照 —— **生成目录优先，jar 内种子兜底**，两处都没有才是 missing。
     *
     * <p>为什么要把种子也算作「已有」：它是随包发布的成品。新环境里生成目录是空的，
     * 但封面实际可访问；若这里只认文件，清单就会出现「说没有、实际能打开」的矛盾，
     * 而且批量接口会以为缺图去重跑一遍（白花钱）。</p>
     */
    private CoverState stateOf(CoverSpec spec) {
        String fileName = spec.slug() + FILE_SUFFIX;
        Path file = properties.root().resolve(fileName);
        if (Files.isRegularFile(file)) {
            long size = 0;
            String updatedAt = "";
            try {
                size = Files.size(file);
                updatedAt = Files.getLastModifiedTime(file).toInstant().toString();
            } catch (IOException e) {
                log.warn("读取封面元信息失败：{} error={}", file, e.toString());
            }
            return new CoverState(spec.slug(), spec.title(), true, SRC_GENERATED, size,
                    updatedAt, urlOf(spec.slug()));
        }
        if (seedExists(fileName)) {
            long size = 0;
            try {
                size = new ClassPathResource(ProblemCoverProperties.seedResource(fileName)).contentLength();
            } catch (IOException e) {
                log.warn("读取种子封面大小失败：{} error={}", fileName, e.toString());
            }
            return new CoverState(spec.slug(), spec.title(), true, SRC_SEED, size, "",
                    urlOf(spec.slug()));
        }
        return new CoverState(spec.slug(), spec.title(), false, SRC_MISSING, 0, "",
                urlOf(spec.slug()));
    }

    /** 生成目录里有文件、或 jar 里带了种子图，都算「已可用」。 */
    private static boolean available(String fileName, Path file) {
        return Files.isRegularFile(file) || seedExists(fileName);
    }

    private static boolean seedExists(String fileName) {
        return new ClassPathResource(ProblemCoverProperties.seedResource(fileName)).exists();
    }

    private List<CoverSpec> loadSpecs() {
        try (InputStream in = new ClassPathResource(SPEC_RESOURCE).getInputStream()) {
            JsonNode root = mapper.readTree(in);
            List<CoverSpec> list = new ArrayList<>();
            for (JsonNode node : root.path("covers")) {
                String slug = node.path("slug").asText("");
                if (slug.isBlank()) {
                    continue;
                }
                list.add(new CoverSpec(slug, node.path("title").asText(""),
                        node.path("theme").asText(""), node.path("objects").asText(""),
                        node.path("relations").asText(""), node.path("visuals").asText("")));
            }
            log.info("首页封面要素表已加载：{} 条（{}）", list.size(), SPEC_RESOURCE);
            return List.copyOf(list);
        } catch (IOException e) {
            log.error("读取 {} 失败，首页封面生成不可用：{}", SPEC_RESOURCE, e.toString());
            return List.of();
        }
    }

    private CoverSpec findSpec(String slug) {
        for (CoverSpec spec : specs) {
            if (spec.slug().equals(slug)) {
                return spec;
            }
        }
        throw ApiException.notFound("未知题目标识: " + slug + "（可用 slug 见 GET /api/problem-covers）");
    }

    /** {@code slugs} 为空 = 全部；未知 slug 会被忽略（清单接口已能自查）。 */
    private List<CoverSpec> selectSpecs(List<String> wanted) {
        if (wanted == null || wanted.isEmpty()) {
            return specs;
        }
        List<CoverSpec> picked = new ArrayList<>();
        for (CoverSpec spec : specs) {
            if (wanted.contains(spec.slug())) {
                picked.add(spec);
            }
        }
        return picked;
    }

    /** 按 {@code PROMPT_TEMPLATE.md} 的模板拼提示词；{@code override} 非空则整段替换。 */
    private static String promptOf(CoverSpec spec, String override) {
        if (notBlank(override)) {
            return override;
        }
        return PROMPT_HEAD
                + "案例主题：" + spec.theme() + "\n"
                + "核心对象：" + spec.objects() + "\n"
                + "主要建模关系：" + spec.relations() + "\n"
                + "可视化元素：" + spec.visuals()
                + PROMPT_STYLE;
    }

    private String urlOf(String slug) {
        return properties.urlPrefix() + "/" + slug + FILE_SUFFIX;
    }

    private static boolean notBlank(String value) {
        return value != null && !value.isBlank();
    }

    /** 出图要素表里的一条。 */
    public record CoverSpec(String slug, String title, String theme, String objects,
                            String relations, String visuals) {
    }

    /** 封面清单里的一条：{@code exists=false} 表示还没生成。{@code source} 见 SRC_* 常量。 */
    public record CoverState(String slug, String title, boolean exists, String source, long size,
                             String updatedAt, String url) {
    }

    public record CoverListResponse(List<CoverState> covers, int total, int missing, int ready) {
    }

    /** 单张生成的请求体。 */
    public record CoverRequest(String prompt, Boolean force) {
    }

    /** 批量生成的请求体。 */
    public record BatchRequest(List<String> slugs, Boolean force) {
    }

    /** 单张生成的结果。{@code generated=false} 表示命中了已有文件、没有再次计费。 */
    public record CoverResponse(String slug, String title, String file, long size,
                                String mimeType, String url, boolean generated) {
    }

    public record BatchResponse(List<CoverResponse> covers, Map<String, String> failed, long elapsedMs) {
    }
}
