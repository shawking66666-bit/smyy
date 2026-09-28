package com.tipdm.agentplatform.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tipdm.agentplatform.domain.AguiEventRecord;
import com.tipdm.agentplatform.repository.AguiEventRecordRepository;
import com.tipdm.agentplatform.web.auth.JwtInterceptor;
import com.tipdm.agentplatform.web.error.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * AG-UI 事件落库只读视图。
 *
 * <p>{@code GET /api/agui-events?sessionId=main-xxx&afterSequence=0&limit=500}
 * 按序号升序返回该会话已落库的 AG-UI 协议事件（payload 为线上 JSON 原样），
 * 供事件回放 / 审计 / 前端断点续传。</p>
 *
 * <p>权限：查询强制按当前登录用户过滤（写入时的 userId 即归属），他人会话查不到
 * 任何行；未登录直接 401。</p>
 */
@RestController
@RequestMapping("/api/agui-events")
public class AguiEventController {

    private static final int MAX_LIMIT = 1000;

    private final AguiEventRecordRepository repository;
    private final ObjectMapper objectMapper;

    public AguiEventController(AguiEventRecordRepository repository, ObjectMapper objectMapper) {
        this.repository = repository;
        this.objectMapper = objectMapper;
    }

    @GetMapping
    public Map<String, Object> list(
            @RequestParam("sessionId") String sessionId,
            @RequestParam(value = "afterSequence", required = false, defaultValue = "0") long afterSequence,
            @RequestParam(value = "limit", required = false, defaultValue = "500") int limit,
            HttpServletRequest request) {
        if (sessionId == null || sessionId.isBlank()) {
            throw ApiException.badRequest("sessionId 不能为空");
        }
        String userId = JwtInterceptor.resolveUserId(request);
        if (userId == null || userId.isBlank() || JwtInterceptor.ANONYMOUS_USER.equals(userId)) {
            throw ApiException.unauthorized("未登录或登录已过期，请重新登录");
        }
        int effectiveLimit = Math.min(Math.max(limit, 1), MAX_LIMIT);
        Pageable pageable = PageRequest.of(0, effectiveLimit);

        List<AguiEventRecord> records =
                afterSequence > 0
                        ? repository.findByUserIdAndSessionIdAndEventSequenceGreaterThanOrderByEventSequenceAsc(
                                userId, sessionId, afterSequence, pageable)
                        : repository.findByUserIdAndSessionIdOrderByEventSequenceAsc(
                                userId, sessionId, pageable);

        List<Map<String, Object>> events = new ArrayList<>(records.size());
        for (AguiEventRecord record : records) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("eventSequence", record.getEventSequence());
            item.put("eventType", record.getEventType());
            item.put("runId", record.getRunId());
            item.put("recordedAt", record.getCreatedAt() == null ? null : record.getCreatedAt().toString());
            item.put("payload", parsePayload(record.getPayload()));
            events.add(item);
        }

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("sessionId", sessionId);
        body.put("count", events.size());
        body.put("nextAfterSequence", events.isEmpty()
                ? afterSequence
                : records.get(records.size() - 1).getEventSequence());
        body.put("events", events);
        return body;
    }

    /** payload 列是 JSONB 文本，解析为 JsonNode 让响应里保持结构化 JSON。 */
    private JsonNode parsePayload(String payload) {
        if (payload == null || payload.isBlank()) {
            return objectMapper.nullNode();
        }
        try {
            return objectMapper.readTree(payload);
        } catch (Exception e) {
            // JSONB 不应出现坏 JSON；防御性兜底为字符串节点
            return objectMapper.getNodeFactory().textNode(payload);
        }
    }
}
