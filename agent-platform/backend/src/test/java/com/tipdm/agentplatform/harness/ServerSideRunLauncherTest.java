package com.tipdm.agentplatform.harness;

import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.core.message.UserMessage;
import io.agentscope.harness.agent.HarnessAgent;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import reactor.core.publisher.Flux;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 服务端自发 run 统一启动器契约（2026-09-20 收口）。
 *
 * <p>背景：停滞自检入口此前直接 {@code streamEvents().subscribe()}，run 以 ui_gate
 * 挂起收尾时框架与平台登记表均无该中断——reaper 扫不到、30 分钟超时取消失效、
 * watchdog 反复注入自检形成死循环。launcher 统一保证：租约登记 + 收尾闸门登记 +
 * 登记失败不阻断 run。</p>
 */
class ServerSideRunLauncherTest {

    private RunLeaseStore runLeaseStore;
    private WakeupInterruptRegistrar registrar;
    private ServerSideRunLauncher launcher;
    private HarnessAgent agent;

    private static final String AGENT = "agent-1";
    private static final String USER = "user-1";
    private static final String SESSION = "session-1";

    @BeforeEach
    void setUp() {
        runLeaseStore = mock(RunLeaseStore.class);
        registrar = mock(WakeupInterruptRegistrar.class);
        launcher = new ServerSideRunLauncher(runLeaseStore, registrar);
        agent = mock(HarnessAgent.class);
    }

    @Test
    void launchUpsertsLeaseAndRegistersSuspendedGatesOnResultEvent() {
        Msg result = new UserMessage("闸门已渲染");
        when(agent.streamEvents(anyList(), any(RuntimeContext.class)))
                .thenReturn(Flux.just(new AgentResultEvent(result)));

        List<AgentEvent> events = launcher
                .launch(agent, List.of(new UserMessage("自检")), rtc(), AGENT, USER, SESSION)
                .collectList()
                .block();

        assertThat(events).hasSize(1);
        verify(runLeaseStore).upsert(USER, SESSION, AGENT);
        verify(registrar).registerSuspendedGates(eq(result), eq(AGENT), eq(USER), eq(SESSION));
    }

    @Test
    void registrationFailureDoesNotBreakTheRun() {
        when(agent.streamEvents(anyList(), any(RuntimeContext.class)))
                .thenReturn(Flux.just(new AgentResultEvent(new UserMessage("ok"))));
        doThrow(new IllegalStateException("reflection wiring lost"))
                .when(registrar).registerSuspendedGates(any(), anyString(), anyString(), anyString());

        List<AgentEvent> events = launcher
                .launch(agent, List.of(new UserMessage("自检")), rtc(), AGENT, USER, SESSION)
                .collectList()
                .block();

        // 登记是尽力而为：抛错只降级 WARN，事件流完整送达。
        assertThat(events).hasSize(1);
    }

    @Test
    void leaseFailureDoesNotBreakTheRun() {
        when(agent.streamEvents(anyList(), any(RuntimeContext.class)))
                .thenReturn(Flux.just(new AgentResultEvent(new UserMessage("ok"))));
        org.mockito.Mockito.doThrow(new IllegalStateException("db down"))
                .when(runLeaseStore).upsert(anyString(), anyString(), anyString());

        List<AgentEvent> events = launcher
                .launch(agent, List.of(new UserMessage("自检")), rtc(), AGENT, USER, SESSION)
                .collectList()
                .block();

        assertThat(events).hasSize(1);
    }

    @Test
    void nonResultEventsDoNotTriggerRegistration() {
        @SuppressWarnings("unchecked")
        Flux<AgentEvent> raw = (Flux<AgentEvent>) (Flux<?>) Flux.empty();
        when(agent.streamEvents(anyList(), any(RuntimeContext.class))).thenReturn(raw);

        launcher.launch(agent, List.of(new UserMessage("自检")), rtc(), AGENT, USER, SESSION)
                .collectList()
                .block();

        verify(registrar, never()).registerSuspendedGates(any(), anyString(), anyString(), anyString());
    }

    private static RuntimeContext rtc() {
        return RuntimeContext.builder().sessionId(SESSION).userId(USER).build();
    }
}
