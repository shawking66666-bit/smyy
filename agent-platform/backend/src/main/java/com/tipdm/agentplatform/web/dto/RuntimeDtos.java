package com.tipdm.agentplatform.web.dto;

import java.time.Instant;

/**
 * 运行时交互 DTO（精简版）。
 *
 * <p>SSE 流式对话、HITL 恢复、表单提交等运行时功能已迁移至 AG-UI 标准协议，
 * 通过框架自动暴露的 POST /agui/run/{agentId} 端点提供。
 * 本文件仅保留会话管理所需的 SessionInfo。</p>
 */
public final class RuntimeDtos {

    private RuntimeDtos() {
    }

    /**
     * 会话列表项。
     *
     * @param archivedAt 归档时间；非 null 表示已归档（状态与产物目录均保留，可恢复）
     */
    public record SessionInfo(
            String sessionId,
            String summary,
            Instant updatedAt,
            Instant archivedAt,
            String title) {
    }

    /**
     * 会话产物树节点。
     *
     * <p>{@code path} 为会话产物目录内的相对路径（POSIX 分隔符），回传给服务端读取
     * 内容时原样使用；{@code size} 仅文件有值，目录为 null；{@code children} 仅目录
     * 有值（可能为 null，表示未递归）。</p>
     */
    public record ArtifactNode(
            String name,
            String path,
            String type,
            Long size,
            Long updatedAt,
            java.util.List<ArtifactNode> children) {
    }

    /**
     * 产物文件内容。{@code content} 为 null 表示无法以文本方式呈现
     * （二进制 / 超大文件），此时 {@code reason} 给出原因。
     */
    public record ArtifactContent(
            String path,
            String content,
            String reason) {
    }

    /**
     * 覆盖写产物的请求体（{@code PUT .../artifacts/content}）。
     *
     * <p>只能覆盖**已存在**的文件（不新建、不删除），语义与站点工作台的「保存」一致。</p>
     */
    public record ArtifactWriteRequest(
            String path,
            String content) {
    }

    /**
     * 导出产物为文档的请求体（{@code POST .../export}）。
     *
     * <p>{@code path} 走与产物内容接口同一套定位规则（本会话或血缘白名单内子会话的
     * {@code artifacts/} 相对路径）；{@code format} 缺省 {@code docx}。</p>
     */
    public record ExportRequest(
            String path,
            String format) {
    }

    /**
     * 一条子智能体汇报（框架 spawn registry + 子会话 {@code 【TASK_RESULT】} 的合成视图）。
     *
     * <p>平台在返回前会核对每个 {@code artifacts} 条目是否真实存在，把不存在的汇总进
     * {@code missing}——「模型说写了但文件不在」由此在会话视图里直接可见。</p>
     *
     * @param sessionId 子会话 ID（{@code sub-…}），同时是产物面板里的目录名
     * @param agentId   子智能体名（如 {@code 目录生成智能体}）
     * @param label     派发时给的标签（可空）
     * @param status    COMPLETED / PARTIAL / BLOCKED / FAILED；{@code null} = 该子会话还没产出汇报
     * @param summary   子智能体的一句话完成说明
     * @param artifacts 本次产出（含存在性与大小）
     * @param missing   缺失产物（平台核对结果 + 子智能体自报的 missing_artifacts）
     * @param updatedAt 子会话目录最后修改时间
     */
    public record SubagentReport(
            String sessionId,
            String agentId,
            String label,
            String status,
            String stage,
            String summary,
            String nextAction,
            boolean resumable,
            java.util.List<String> completed,
            java.util.List<String> inProgress,
            java.util.List<String> remaining,
            java.util.List<SubagentArtifact> artifacts,
            java.util.List<String> missing,
            Long updatedAt) {
    }

    /**
     * 子智能体汇报里的一个产物条目。
     *
     * @param path        汇报里登记的原始路径（{@code <会话目录>/<相对路径>}），可直接用于产物内容接口
     * @param relativePath 子会话内的相对路径
     * @param exists      平台核对结果：文件是否真的存在
     */
    public record SubagentArtifact(
            String path,
            String relativePath,
            boolean exists,
            Long size,
            Long updatedAt) {
    }

    /**
     * 会话转录（后端持久化上下文）。
     *
     * <p>供前端在「子智能体完成 → 后端唤醒父会话续跑」这类非 AG-UI 推送路径发生后，
     * 增量同步缺失段落：AG-UI 的 POST /agui/run SSE 只推送前端自己发起的 run，
     * 唤醒续跑产生的事件仅在服务端（Studio 可见），前端通过本接口拉取持久化上下文
     * 补齐转录，避免「前端停在等待子任务、后端已推进到下一阶段」的状态不一致。</p>
     *
     * <p>{@code content} 中每个块与前端 AG-UI Msg 的 ContentBlock 形状对齐：</p>
     * <ul>
     *   <li>text：{type, id, text, createdAt}</li>
     *   <li>thinking：{type, id, thinking, createdAt}</li>
     *   <li>tool_call：{type, id, name, input(JSON 字符串), state, createdAt}</li>
     *   <li>tool_result：{type, id, name, output(文本), state, createdAt}</li>
     * </ul>
     */
    public record SessionTranscriptResponse(
            String sessionId,
            java.util.List<SessionTranscriptResponse.Message> messages) {

        public record Message(
                String id,
                String role,
                String name,
                String createdAt,
                java.util.List<java.util.Map<String, Object>> content,
                java.util.Map<String, Object> metadata) {
        }
    }

    /**
     * 会话进度台账视图（L3 停滞看护的可读快照，供前端/脚本渲染进度）。
     *
     * <p>{@code nextAction}：CONTINUE / WAIT_HITL / DONE / IDLE / UNKNOWN；
     * {@code stallNow} 为服务端按「CONTINUE + idle 超阈值」算好的疑似停滞标记；
     * {@code hitlStuck} 表示存在无法应答的权限确认残留（ASKING 且非表单/闸门类工具，
     * 确认卡片浮到前端但 resume 送达不了后台任务）——前端据此显示"恢复会话"入口。</p>
     */
    public record SessionProgressResponse(
            String sessionId,
            String phase,
            String nextAction,
            String progressLine,
            String lastText,
            Instant lastActiveAt,
            Instant updatedAt,
            boolean stallNow,
            boolean hitlStuck) {
    }
}
