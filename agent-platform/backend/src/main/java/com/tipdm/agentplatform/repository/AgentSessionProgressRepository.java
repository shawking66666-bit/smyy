package com.tipdm.agentplatform.repository;

import com.tipdm.agentplatform.domain.AgentSessionProgress;

import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

/**
 * 会话进度台账数据访问。
 *
 * <p>{@code upsert} 语义与 {@code agent_session_owners} 一致：每 (agent, session) 一行，
 * 由停滞看护周期覆盖写；{@code last_stall_wake_at} 只在补醒时由 service 显式刷新。</p>
 */
public interface AgentSessionProgressRepository
        extends JpaRepository<AgentSessionProgress, UUID> {

    Optional<AgentSessionProgress> findByAgentIdAndSessionId(
            String agentId, String sessionId);

    void deleteByAgentId(String agentId);

    void deleteByAgentIdAndSessionId(String agentId, String sessionId);

    /** 会话清理：不依赖 agentId 的按会话删除（clearSession 兜底链路用）。 */
    @Modifying
    @Transactional
    @Query("DELETE FROM AgentSessionProgress p WHERE p.sessionId = :sessionId")
    int deleteBySessionId(@Param("sessionId") String sessionId);

    @Modifying
    @Transactional
    @Query(value = """
            INSERT INTO agent_session_progress
                (id, agent_id, session_id, user_id, phase, next_action,
                 progress_line, last_text, last_active_at, last_stall_wake_at,
                 wake_count, last_progress_at, needs_human,
                 created_at, updated_at)
            VALUES
                (:id, :agentId, :sessionId, :userId, :phase, :nextAction,
                 :progressLine, :lastText, :lastActiveAt, :lastStallWakeAt,
                 :wakeCount, :lastProgressAt, :needsHuman,
                 now(), now())
            ON CONFLICT (agent_id, session_id) DO UPDATE SET
                phase = EXCLUDED.phase,
                next_action = EXCLUDED.next_action,
                progress_line = EXCLUDED.progress_line,
                last_text = EXCLUDED.last_text,
                last_active_at = EXCLUDED.last_active_at,
                last_stall_wake_at = EXCLUDED.last_stall_wake_at,
                wake_count = EXCLUDED.wake_count,
                last_progress_at = EXCLUDED.last_progress_at,
                needs_human = EXCLUDED.needs_human,
                updated_at = now()
            """, nativeQuery = true)
    int upsert(@Param("id") UUID id,
               @Param("agentId") String agentId,
               @Param("sessionId") String sessionId,
               @Param("userId") String userId,
               @Param("phase") String phase,
               @Param("nextAction") String nextAction,
               @Param("progressLine") String progressLine,
               @Param("lastText") String lastText,
               @Param("lastActiveAt") java.time.Instant lastActiveAt,
               @Param("lastStallWakeAt") java.time.Instant lastStallWakeAt,
               @Param("wakeCount") int wakeCount,
               @Param("lastProgressAt") java.time.Instant lastProgressAt,
               @Param("needsHuman") boolean needsHuman);
}
