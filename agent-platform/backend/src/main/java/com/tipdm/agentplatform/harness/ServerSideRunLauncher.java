package com.tipdm.agentplatform.harness;

import io.agentscope.core.agent.RuntimeContext;
import io.agentscope.core.event.AgentEvent;
import io.agentscope.core.event.AgentResultEvent;
import io.agentscope.core.message.Msg;
import io.agentscope.harness.agent.HarnessAgent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import reactor.core.publisher.Flux;

import java.util.List;

/**
 * 服务端自发 run 统一启动器（登记收口 2026-09-20）。
 *
 * <p>平台侧绕过 AG-UI 请求路径发起的 run 有多个入口：wakeup 补醒
 * （{@link AguiWakeupTarget}）、停滞自检（SessionProgressService），以及未来的
 * 定时/恢复类入口。这些 run 不经过 {@code AguiRequestProcessor}：框架既不会
 * track pending interrupts，前端也没有 SSE 流可上报 form-interrupt。若各入口
 * 自行 {@code agent.streamEvents(...).subscribe(...)}，就必须各自记得
 * 「run 租约登记 + 收尾闸门登记」——漏掉任何一处都是 2026-09-20 实证的事故形态：
 * 停滞自检 run 渲染的 ui_gate 无人登记 → {@link HitlTimeoutReaper} 巡检列表为空
 * → 30 分钟超时取消失效 → watchdog 判"无 pending HITL"反复注入自检 → 模型反复
 * 重渲染闸门，约 30 分钟一轮死循环烧 token。</p>
 *
 * <p>因此收口为本启动器：<b>所有服务端自发 run 必须经由 {@link #launch}</b>，
 * 禁止直接订阅 {@code agent.streamEvents(...)}。统一保证三件事：</p>
 * <ol>
 *   <li><b>run 级租约登记</b>（{@link RunLeaseStore#upsert}）：进程死亡后
 *       RunLeaseReconciler 能识别孤儿 run 并驱动恢复；</li>
 *   <li><b>收尾闸门双登记</b>（{@link WakeupInterruptRegistrar#registerSuspendedGates}）：
 *       框架 {@code pendingInterruptsByThread} + 平台 {@code PendingFormInterruptStore}，
 *       闸门可被主编提交（resume 契约成立）、可被超时巡检取消、可被前端刷新恢复；</li>
 *   <li><b>尽力而为容错</b>：登记/租约失败只降级 WARN，不影响 run 本身
 *       （与 AG-UI 请求路径上框架 track 失败的降级语义一致）。</li>
 * </ol>
 *
 * <p>兜底：即使未来某入口绕过本启动器，{@link HitlTimeoutReaper} 的框架对账
 * （框架有、登记表无 → 补登记）也会在一分钟内消除盲区——但那是安全网，不是
 * 豁免理由。</p>
 */
@Component
public class ServerSideRunLauncher {

    private static final Logger log = LoggerFactory.getLogger(ServerSideRunLauncher.class);

    private final RunLeaseStore runLeaseStore;
    private final WakeupInterruptRegistrar interruptRegistrar;

    public ServerSideRunLauncher(RunLeaseStore runLeaseStore, WakeupInterruptRegistrar interruptRegistrar) {
        this.runLeaseStore = runLeaseStore;
        this.interruptRegistrar = interruptRegistrar;
    }

    /**
     * 发起一次服务端自发 run。
     *
     * @param agent     已装配的智能体
     * @param inputs    本轮输入消息（作为 user 输入进入 modelInput）
     * @param rtc       运行时上下文（sessionId/userId 必填）
     * @param agentId   平台智能体 id（租约与闸门登记的归属）
     * @param userId    会话归属用户（必须是已解析的真实 owner，不得为 null——
     *                  null 会把状态写进 anonymous 分区，前端按真实 owner 读不到）
     * @param sessionId 会话 id
     * @return run 事件流（含 {@link AgentResultEvent}），订阅方式由调用方决定
     */
    public Flux<AgentEvent> launch(HarnessAgent agent, List<Msg> inputs, RuntimeContext rtc,
                                   String agentId, String userId, String sessionId) {
        try {
            runLeaseStore.upsert(userId, sessionId, agentId);
        } catch (RuntimeException e) {
            log.warn("Server run: lease upsert failed for session {}: {}", sessionId, e.getMessage());
        }
        return agent.streamEvents(inputs, rtc)
                .doOnNext(event -> {
                    if (event instanceof AgentResultEvent result) {
                        try {
                            // 收尾闸门登记：run 以 TOOL_SUSPENDED 收尾时，代行"不存在的
                            // SSE 订阅者"完成框架 + 平台两处登记。幂等，多个结果事件无害
                            //（非 TOOL_SUSPENDED 的结果事件在 registrar 内部直接跳过）。
                            interruptRegistrar.registerSuspendedGates(
                                    result.getResult(), agentId, userId, sessionId);
                        } catch (RuntimeException e) {
                            log.warn("Server run: suspended-gate registration failed for session {}: {}",
                                    sessionId, e.getMessage());
                        }
                    }
                });
    }
}
