package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.domain.SmyyOutsourcedCase;
import com.tipdm.agentplatform.repository.SmyyOutsourcedCaseRepository;
import com.tipdm.agentplatform.web.error.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.text.Normalizer;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

@Service
public class SmyyOutsourcedCaseService {

    private static final Set<String> SECTIONS = Set.of("guide", "animation", "code", "result", "replay");
    private static final Pattern NON_ASCII_ALNUM = Pattern.compile("[^a-z0-9]+", Pattern.CASE_INSENSITIVE);

    private final SmyyOutsourcedCaseRepository repository;

    public SmyyOutsourcedCaseService(SmyyOutsourcedCaseRepository repository) {
        this.repository = repository;
    }

    public List<SmyyOutsourcedCase> list() {
        return repository.findAllByOrderByProtoIdAsc();
    }

    public SmyyOutsourcedCase get(String protoId) {
        return repository.findByProtoId(protoId)
                .orElseThrow(() -> ApiException.notFound("案例不存在: " + protoId));
    }

    @Transactional
    public SmyyOutsourcedCase upsert(Map<String, Object> request) {
        String protoId = text(request.get("protoId"));
        String title = text(request.get("title"));
        if (!protoId.matches("p(?:[1-9]|1[01])")) {
            throw ApiException.badRequest("题目编号必须是 p1 至 p11");
        }
        if (title.isBlank() || title.length() > 200) {
            throw ApiException.badRequest("案例名称必填且不超过 200 个字符");
        }

        SmyyOutsourcedCase entity = repository.findByProtoId(protoId).orElseGet(SmyyOutsourcedCase::new);
        boolean creating = entity.getId() == null;
        String slug = slug(protoId, title);
        if (repository.existsBySlug(slug) && !slug.equals(entity.getSlug())) {
            throw ApiException.conflict("案例文件名冲突，请调整案例名称");
        }

        entity.setProtoId(protoId);
        entity.setTitle(title);
        entity.setSlug(slug);
        entity.setTag(limit(text(request.get("tag")), 80));
        entity.setCategory(limit(text(request.get("category")), 80));
        entity.setSource("OUTSOURCED");
        entity.setStatus("PUBLISHED");
        if (creating) {
            entity.setVersion(1);
        } else {
            entity.setVersion(entity.getVersion() + 1);
        }

        Map<?, ?> sections = request.get("sections") instanceof Map<?, ?> map ? map : Map.of();
        Object animationSegments = sections.get("animationSegments");
        if (animationSegments != null) {
            String segmentsJson = animationSegments.toString();
            if (segmentsJson.length() > 8_000_000) {
                throw ApiException.badRequest("可视化分段内容不能超过 8 MB");
            }
            entity.setAnimationSegmentsJson(segmentsJson);
        }
        applyFiles(entity, sections.get("guideFiles"), "guide");
        applyFiles(entity, sections.get("codeFiles"), "code");
        applyFiles(entity, sections.get("resultFiles"), "result");
        for (String key : SECTIONS) {
            if (!sections.containsKey(key)) {
                continue;
            }
            Object raw = sections.get(key);
            String content = raw == null ? null : raw.toString();
            if (content != null && content.length() > 2_000_000) {
                throw ApiException.badRequest("板块内容不能超过 2 MB: " + key);
            }
            String filename = fileName(protoId, slug, key, entity.getVersion());
            switch (key) {
                case "guide" -> {
                    entity.setGuideHtml(content);
                    entity.setGuideFileName(filename);
                }
                case "animation" -> {
                    entity.setAnimationHtml(content);
                    entity.setAnimationFileName(filename);
                }
                case "code" -> {
                    entity.setCodeText(content);
                    entity.setCodeFileName(filename);
                }
                case "result" -> {
                    entity.setResultHtml(content);
                    entity.setResultFileName(filename);
                }
                case "replay" -> entity.setReplayHtml(content);
                default -> {
                }
            }
        }
        return repository.save(entity);
    }

    private void applyFiles(SmyyOutsourcedCase entity, Object raw, String section) {
        if (raw == null) {
            return;
        }
        String filesJson = raw.toString();
        if (filesJson.length() > 8_000_000) {
            throw ApiException.badRequest("文件集合不能超过 8 MB: " + section);
        }
        switch (section) {
            case "guide" -> entity.setGuideFilesJson(filesJson);
            case "code" -> entity.setCodeFilesJson(filesJson);
            case "result" -> entity.setResultFilesJson(filesJson);
            default -> throw ApiException.badRequest("不支持的文件板块: " + section);
        }
    }

    @Transactional
    public SmyyOutsourcedCase replaceSection(String protoId, String section, String content) {
        if (!SECTIONS.contains(section)) {
            throw ApiException.badRequest("不支持的案例板块: " + section);
        }
        if (content != null && content.length() > 8_000_000) {
            throw ApiException.badRequest("板块内容不能超过 8 MB");
        }
        SmyyOutsourcedCase entity = get(protoId);
        entity.setVersion(entity.getVersion() + 1);
        String filename = fileName(protoId, entity.getSlug(), section, entity.getVersion());
        switch (section) {
            case "guide" -> {
                entity.setGuideHtml(content);
                entity.setGuideFileName(filename);
            }
            case "animation" -> {
                entity.setAnimationHtml(content);
                entity.setAnimationFileName(filename);
            }
            case "code" -> {
                entity.setCodeText(content);
                entity.setCodeFileName(filename);
            }
            case "result" -> {
                entity.setResultHtml(content);
                entity.setResultFileName(filename);
            }
            default -> throw ApiException.badRequest("不支持的案例板块: " + section);
        }
        return repository.save(entity);
    }

    @Transactional
    public void delete(String protoId) {
        SmyyOutsourcedCase entity = get(protoId);
        repository.delete(entity);
    }

    public static String fileName(String protoId, String slug, String section, int version) {
        String extension = "code".equals(section) ? "py" : "html";
        return protoId + "_" + slug + "_" + section + "_v" + version + "." + extension;
    }

    private static String slug(String protoId, String title) {
        String normalized = Normalizer.normalize(title, Normalizer.Form.NFKD)
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^\\p{ASCII}]", " ");
        String ascii = NON_ASCII_ALNUM.matcher(normalized).replaceAll("-").replaceAll("^-|-$", "");
        String readable = switch (protoId) {
            case "p3" -> "microgrid-power-dispatch";
            case "p5" -> "sem-ad-optimization";
            default -> ascii;
        };
        if (readable.isBlank()) {
            readable = "case-" + protoId;
        }
        return readable.length() > 120 ? readable.substring(0, 120).replaceAll("-$", "") : readable;
    }

    private static String text(Object value) {
        return value == null ? "" : value.toString().trim();
    }

    private static String limit(String value, int max) {
        if (!StringUtils.hasText(value)) {
            return "";
        }
        if (value.length() > max) {
            throw ApiException.badRequest("字段长度不能超过 " + max + " 个字符");
        }
        return value;
    }
}
