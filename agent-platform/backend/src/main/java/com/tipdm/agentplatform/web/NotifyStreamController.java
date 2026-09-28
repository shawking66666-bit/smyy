package com.tipdm.agentplatform.web;

import com.tipdm.agentplatform.service.notify.NotifyStreamRegistry;
import com.tipdm.agentplatform.web.auth.JwtInterceptor;
import com.tipdm.agentplatform.web.error.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * 用户级实时通知流（SSE）。
 *
 * <p>{@code GET /api/notify/stream}：一条挂 user 的常驻通知连接，替代前端轮询
 * transcript 作为「服务端自发 run（wakeup 续跑 / 定时汇报 / 看门狗补投递）产生
 * 新内容」的主感知路径。事件只有游标信号 {@code run-activity}
 * {@code {sessionId, runId, eventSequence, reason}}，不含任何消息内容；
 * 数据面仍由前端按需拉取（transcript / agui-events）。</p>
 *
 * <p><b>鉴权</b>：与 /api/** 一致由 JwtAuthFilter 强制登录，未登录直接 401。
 * <b>生命周期</b>：timeout=0（不超时），30s 心跳保活，断开自动从注册表移除；
 * 通知尽力而为，丢失由前端低频兜底轮询覆盖。</p>
 */
@RestController
@RequestMapping("/api/notify")
public class NotifyStreamController {

    private final NotifyStreamRegistry registry;

    public NotifyStreamController(NotifyStreamRegistry registry) {
        this.registry = registry;
    }

    @GetMapping(value = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter stream(HttpServletRequest request) {
        String userId = JwtInterceptor.resolveUserId(request);
        if (userId == null || userId.isBlank() || JwtInterceptor.ANONYMOUS_USER.equals(userId)) {
            throw ApiException.unauthorized("未登录或登录已过期，请重新登录");
        }
        return registry.register(userId);
    }
}
