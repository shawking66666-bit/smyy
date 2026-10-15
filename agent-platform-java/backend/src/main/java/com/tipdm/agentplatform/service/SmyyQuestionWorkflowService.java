package com.tipdm.agentplatform.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tipdm.agentplatform.service.SmyyQuestionPolicy.Action;
import com.tipdm.agentplatform.service.SmyyQuestionPolicy.State;
import com.tipdm.agentplatform.web.error.ApiException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/** Row locking serializes commands across processes; state, receipt and intent commit together. */
@Service
@ConditionalOnProperty(name = "smyy.upgrade.question-workflow-enabled", havingValue = "true")
public class SmyyQuestionWorkflowService {
    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final SessionOwnerService owners;

    public SmyyQuestionWorkflowService(JdbcTemplate jdbc, ObjectMapper mapper, SessionOwnerService owners) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.owners = owners;
    }

    public record Scope(String agentId, String sessionId, String caseId, String questionId) {
    }

    public record Command(Action action, long expectedRevision, String idempotencyKey) {
    }

    public record Receipt(UUID eventId, State snapshot) {
    }

    private record Row(UUID id, String json) {
    }

    private record Saved(String action, long expectedRevision, String actorId, String json) {
    }

    @Transactional
    public State initialize(Scope scope, String actorId) {
        authorize(scope, actorId);
        State initial = SmyyQuestionPolicy.initial(scope.caseId(), scope.questionId());
        jdbc.update("""
                INSERT INTO smyy_question_workflow
                    (id, agent_id, session_id, case_id, question_id, snapshot_json)
                VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (agent_id, session_id, case_id, question_id) DO NOTHING
                """, UUID.randomUUID(), scope.agentId(), scope.sessionId(), scope.caseId(),
                scope.questionId(), encode(initial));
        return decode(row(scope, false).json(), State.class);
    }

    @Transactional(readOnly = true)
    public State snapshot(Scope scope, String actorId) {
        authorize(scope, actorId);
        // Snapshot and watermark are in one JSON value, not two independent queries.
        return decode(row(scope, false).json(), State.class);
    }

    @Transactional
    public Receipt command(Scope scope, String actorId, Command command) {
        authorize(scope, actorId);
        validate(command);
        Row row = row(scope, true);
        var saved = jdbc.query("""
                SELECT action, expected_revision, actor_id, result_json FROM smyy_question_command
                WHERE workflow_id = ? AND idempotency_key = ?
                """, (rs, n) -> new Saved(rs.getString(1), rs.getLong(2), rs.getString(3), rs.getString(4)),
                row.id(), command.idempotencyKey());
        if (!saved.isEmpty()) {
            Saved old = saved.getFirst();
            if (!old.action().equals(command.action().name())
                    || old.expectedRevision() != command.expectedRevision() || !old.actorId().equals(actorId)) {
                throw ApiException.conflict("Idempotency key already used for a different command");
            }
            return decode(old.json(), Receipt.class);
        }
        State next = SmyyQuestionPolicy.apply(decode(row.json(), State.class),
                command.action(), command.expectedRevision());
        Receipt result = new Receipt(UUID.randomUUID(), next);
        if (command.action() != Action.START_INITIAL) {
            jdbc.update("""
                    UPDATE smyy_question_command SET dispatch_status = 'CANCELLED'
                    WHERE workflow_id = ? AND dispatch_status = 'PENDING'
                    """, row.id());
        }
        jdbc.update("UPDATE smyy_question_workflow SET snapshot_json = ? WHERE id = ?", encode(next), row.id());
        jdbc.update("""
                INSERT INTO smyy_question_command
                    (event_id, workflow_id, idempotency_key, action, expected_revision,
                     event_sequence, actor_id, result_json, dispatch_status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, result.eventId(), row.id(), command.idempotencyKey(), command.action().name(),
                command.expectedRevision(), next.eventSequence(), actorId, encode(result),
                command.action() == Action.START_INITIAL ? "PENDING" : "NONE");
        return result;
    }

    private Row row(Scope scope, boolean lock) {
        var rows = jdbc.query("""
                SELECT id, snapshot_json FROM smyy_question_workflow
                WHERE agent_id = ? AND session_id = ? AND case_id = ? AND question_id = ?
                """ + (lock ? " FOR UPDATE" : ""),
                (rs, n) -> new Row(rs.getObject(1, UUID.class), rs.getString(2)),
                scope.agentId(), scope.sessionId(), scope.caseId(), scope.questionId());
        if (rows.isEmpty()) {
            throw ApiException.notFound("Question workflow not initialized");
        }
        return rows.getFirst();
    }

    private void authorize(Scope scope, String actorId) {
        if (scope == null || actorId == null || actorId.isBlank()) {
            throw ApiException.unauthorized("Authenticated session owner required");
        }
        bounded(scope.agentId(), 64);
        bounded(scope.sessionId(), 255);
        bounded(scope.caseId(), 255);
        bounded(scope.questionId(), 255);
        if (!owners.isOwner(scope.agentId(), scope.sessionId(), actorId)) {
            throw ApiException.notFound("Session not found");
        }
    }

    private static void bounded(String value, int max) {
        if (value == null || value.isBlank() || value.length() > max) {
            throw ApiException.badRequest("Invalid question identity or idempotency key");
        }
    }

    private static void validate(Command command) {
        if (command == null || command.action() == null || command.expectedRevision() < 1
                || command.expectedRevision() > 9007199254740991L) {
            throw ApiException.badRequest("Action and positive safe revision required");
        }
        bounded(command.idempotencyKey(), 128);
    }

    private String encode(Object value) {
        try {
            return mapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot encode question workflow", e);
        }
    }

    private <T> T decode(String json, Class<T> type) {
        try {
            return mapper.readValue(json, type);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Invalid stored question workflow", e);
        }
    }
}
