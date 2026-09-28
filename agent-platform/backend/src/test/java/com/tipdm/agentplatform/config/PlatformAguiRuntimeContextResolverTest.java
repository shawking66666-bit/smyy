package com.tipdm.agentplatform.config;

import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.agui.model.RunAgentInput;
import io.agentscope.core.agui.runtime.AguiRuntimeContextRequest;
import com.tipdm.agentplatform.harness.SessionAgentRegistry;
import com.tipdm.agentplatform.service.JwtService;
import com.tipdm.agentplatform.service.SessionKnowledgeService;
import com.tipdm.agentplatform.service.SessionOwnerService;
import com.tipdm.agentplatform.service.SessionWorkspaceManager;
import com.tipdm.agentplatform.web.auth.JwtInterceptor;
import com.tipdm.agentplatform.web.error.ApiException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * AG-UI 运行时上下文解析器单元测试。
 *
 * <p>守护两点：{@code sessionId → agentId} 注册（Wakeup 解析会话归属），
 * RuntimeContext 携带 {@code agentId} 扩展属性（异步工具 wakeup payload 依赖），
 * 以及「不允许匿名使用」——请求无有效登录身份时抛出 401。</p>
 */
class PlatformAguiRuntimeContextResolverTest {

    private JwtService jwtService;
    private SessionWorkspaceManager workspaceManager;
    private SessionOwnerService sessionOwnerService;
    private SessionAgentRegistry registry;
    private com.tipdm.agentplatform.service.AgentAssemblyService assemblyService;
    private com.tipdm.agentplatform.harness.SessionPermissionReconciler permissionReconciler;
    private PlatformAguiRuntimeContextResolver resolver;

    private final String agentId = "631f97d0-c074-3069-8196-e850831bbee0";
    private final String threadId = "wb-0692e7c9-37da-4f51-a54d-bbf03355951d";

    @BeforeEach
    void setUp() {
        jwtService = mock(JwtService.class);
        workspaceManager = mock(SessionWorkspaceManager.class);
        sessionOwnerService = mock(SessionOwnerService.class);
        registry = new SessionAgentRegistry();
        assemblyService = mock(com.tipdm.agentplatform.service.AgentAssemblyService.class);
        permissionReconciler = mock(com.tipdm.agentplatform.harness.SessionPermissionReconciler.class);
        resolver = new PlatformAguiRuntimeContextResolver(
                jwtService, workspaceManager, sessionOwnerService, registry,
                assemblyService, permissionReconciler, mock(SessionKnowledgeService.class),
                mock(com.tipdm.agentplatform.harness.RunLeaseStore.class),
                new com.tipdm.agentplatform.harness.SessionActivityTracker(),
                mock(com.tipdm.agentplatform.service.credential.ModelCredentialService.class));
    }

    @Test
    void resolve_whenSessionAlreadyRunning_throwsConflict() {
        com.tipdm.agentplatform.harness.SessionActivityTracker tracker =
                new com.tipdm.agentplatform.harness.SessionActivityTracker();
        tracker.begin(threadId);
        PlatformAguiRuntimeContextResolver guarded = new PlatformAguiRuntimeContextResolver(
                jwtService, workspaceManager, sessionOwnerService, registry,
                assemblyService, permissionReconciler, mock(SessionKnowledgeService.class),
                mock(com.tipdm.agentplatform.harness.RunLeaseStore.class), tracker,
                mock(com.tipdm.agentplatform.service.credential.ModelCredentialService.class));
        when(jwtService.decode("valid-token"))
                .thenReturn(Optional.of(new JwtService.TokenPayload(
                        "user-1", "u", "admin", "access", Instant.now().plusSeconds(600))));
        AguiRuntimeContextRequest request =
                requestWithHeader(JwtInterceptor.AUTHORIZATION_HEADER, "Bearer valid-token",
                        agentId, threadId);

        assertThatThrownBy(() -> guarded.resolve(request))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getStatus().value()).isEqualTo(409));

        // forceEnd 释放活跃计数后放行（静默探测器判死僵尸 run 的路径）
        tracker.forceEnd(threadId);
        RuntimeContext ctx = guarded.resolve(request);
        assertThat(ctx.getSessionId()).isEqualTo(threadId);
    }

    @Test
    void resolve_withValidJwt_usesJwtUserAndInjectsAgentId() {
        when(jwtService.decode("valid-token"))
                .thenReturn(Optional.of(new JwtService.TokenPayload(
                        "user-1", "u", "admin", "access", Instant.now().plusSeconds(600))));
        AguiRuntimeContextRequest request =
                requestWithHeader(JwtInterceptor.AUTHORIZATION_HEADER, "Bearer valid-token",
                        agentId, threadId);

        RuntimeContext ctx = resolver.resolve(request);

        assertThat(ctx.getUserId()).isEqualTo("user-1");
        assertThat(ctx.getSessionId()).isEqualTo(threadId);
        // wakeup payload 需要的 agentId 已注入
        assertThat((String) ctx.get("agentId")).isEqualTo(agentId);
        // 会话归属已注册（Wakeup 目标据此解析父智能体）
        assertThat(registry.agentFor(threadId)).isEqualTo(agentId);
        // 会话产物目录幂等托管（真实用户，不再匿名）+ 归属记录
        verify(workspaceManager).ensureSessionDir(agentId, threadId);
        verify(sessionOwnerService).record(agentId, threadId, "user-1");
    }

    @Test
    void resolve_ignoresXUserHeader_whenNoJwt() {
        // 身份只认 JWT：X-User-ID 兜底已移除，只带该头必须按未登录处理（401）。
        // 该头客户端完全可控，留着就是一条伪造身份的旁路。
        AguiRuntimeContextRequest request =
                requestWithHeader("X-User-ID", "user-1", agentId, threadId);

        assertThatThrownBy(() -> resolver.resolve(request))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getStatus().value()).isEqualTo(401));
    }

    @Test
    void resolve_withoutIdentity_throwsUnauthorized() {
        // 不携带任何登录凭证：不允许匿名，直接 401
        AguiRuntimeContextRequest request = AguiRuntimeContextRequest.builder()
                .input(RunAgentInput.builder().threadId(threadId).runId("run-1").build())
                .pathAgentId(agentId)
                .headers(java.util.Map.of())
                .build();

        assertThatThrownBy(() -> resolver.resolve(request))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getStatus().value()).isEqualTo(401));
    }

    @Test
    void resolve_withInvalidJwt_throwsUnauthorized() {
        when(jwtService.decode(anyString())).thenReturn(Optional.empty());
        AguiRuntimeContextRequest request =
                requestWithHeader(JwtInterceptor.AUTHORIZATION_HEADER, "Bearer bad-token",
                        agentId, threadId);

        assertThatThrownBy(() -> resolver.resolve(request))
                .isInstanceOf(ApiException.class)
                .satisfies(ex -> assertThat(((ApiException) ex).getStatus().value()).isEqualTo(401));
    }

    private static AguiRuntimeContextRequest requestWithHeader(
            String header, String value, String pathAgentId, String threadId) {
        return AguiRuntimeContextRequest.builder()
                .input(RunAgentInput.builder().threadId(threadId).runId("run-1").build())
                .pathAgentId(pathAgentId)
                .headers(java.util.Map.of(header, java.util.List.of(value)))
                .build();
    }

}
