package com.tipdm.agentplatform.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tipdm.agentplatform.service.SmyyQuestionPolicy.Action;
import com.tipdm.agentplatform.service.SmyyQuestionPolicy.State;
import com.tipdm.agentplatform.service.SmyyQuestionWorkflowService.Command;
import com.tipdm.agentplatform.service.SmyyQuestionWorkflowService.Receipt;
import com.tipdm.agentplatform.service.SmyyQuestionWorkflowService.Scope;
import com.tipdm.agentplatform.web.error.ApiException;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import java.sql.ResultSet;
import java.util.List;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/** Mocked JDBC is not PostgreSQL concurrency or rollback evidence. */
class SmyyQuestionWorkflowServiceTest {
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final SessionOwnerService owners = mock(SessionOwnerService.class);
    private final ObjectMapper mapper = new ObjectMapper();
    private final Scope scope = new Scope("agent", "session", "case", "appendix-A");
    private final UUID workflowId = UUID.randomUUID();
    private SmyyQuestionWorkflowService service;
    private State current;
    private Command previous;
    private Receipt previousResult;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setup() {
        service = new SmyyQuestionWorkflowService(jdbc, mapper, owners);
        current = SmyyQuestionPolicy.initial("case", "appendix-A");
        when(owners.isOwner("agent", "session", "owner")).thenReturn(true);
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenAnswer(invocation -> {
            String sql = invocation.getArgument(0);
            RowMapper<?> rowMapper = invocation.getArgument(1);
            ResultSet rs = mock(ResultSet.class);
            if (sql.contains("SELECT id, snapshot_json")) {
                when(rs.getObject(1, UUID.class)).thenReturn(workflowId);
                when(rs.getString(2)).thenReturn(mapper.writeValueAsString(current));
            } else if (previous != null) {
                when(rs.getString(1)).thenReturn(previous.action().name());
                when(rs.getLong(2)).thenReturn(previous.expectedRevision());
                when(rs.getString(3)).thenReturn("owner");
                when(rs.getString(4)).thenReturn(mapper.writeValueAsString(previousResult));
            } else {
                return List.of();
            }
            return List.of(rowMapper.mapRow(rs, 0));
        });
    }

    @Test
    void serviceIsAbsentUnlessFeatureExplicitlyEnabled() {
        new ApplicationContextRunner().withUserConfiguration(SmyyQuestionWorkflowService.class)
                .run(context -> assertNull(context.getStartupFailure()));
        new ApplicationContextRunner().withUserConfiguration(SmyyQuestionWorkflowService.class)
                .run(context -> assertEquals(0, context.getBeansOfType(SmyyQuestionWorkflowService.class).size()));
        new ApplicationContextRunner().withUserConfiguration(SmyyQuestionWorkflowService.class)
                .withPropertyValues("smyy.upgrade.question-workflow-enabled=true")
                .withBean(JdbcTemplate.class, () -> jdbc)
                .withBean(ObjectMapper.class, () -> mapper)
                .withBean(SessionOwnerService.class, () -> owners)
                .run(context -> assertEquals(1, context.getBeansOfType(SmyyQuestionWorkflowService.class).size()));
    }

    @Test
    void initializeReturnsExistingSnapshotRatherThanResettingIt() {
        current = SmyyQuestionPolicy.apply(current, Action.SKIP, 1);
        assertEquals(current, service.initialize(scope, "owner"));
        verify(jdbc, times(1)).update(contains("ON CONFLICT"), any(Object[].class));
    }

    @Test
    void queueDoesNotClaimRunningOrNumericallyVerified() {
        State s = service.command(scope, "owner", new Command(Action.START_INITIAL, 1, "key")).snapshot();
        assertEquals(2, s.revision());
        assertEquals(1, s.eventSequence());
        assertEquals("PENDING", s.dispatchStatus());
        assertEquals("PENDING_S1B", s.workflowStatus());
        assertEquals("NOT_RUN", s.verificationStatus());
        verify(jdbc, times(2)).update(anyString(), any(Object[].class));
    }

    @Test
    void retryReturnsOriginalReceiptBeforeCheckingNewerRevision() {
        previous = new Command(Action.START_INITIAL, 1, "key");
        current = SmyyQuestionPolicy.apply(current, previous.action(), 1);
        previousResult = new Receipt(UUID.randomUUID(), current);
        assertEquals(previousResult, service.command(scope, "owner", previous));
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void changedPayloadCannotReuseKey() {
        previous = new Command(Action.START_INITIAL, 1, "key");
        previousResult = new Receipt(UUID.randomUUID(), current);
        assertThrows(ApiException.class, () -> service.command(scope, "owner", new Command(Action.SKIP, 1, "key")));
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void staleRevisionWritesNothing() {
        assertEquals("CONFLICT", assertThrows(ApiException.class,
                () -> service.command(scope, "owner", new Command(Action.START_INITIAL, 2, "key"))).getCode());
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void secondKeyCannotQueueSameWork() {
        current = SmyyQuestionPolicy.apply(current, Action.START_INITIAL, 1);
        assertThrows(ApiException.class, () -> service.command(scope, "owner", new Command(Action.START_INITIAL, 2, "other")));
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void unauthorizedReadWriteAndInitializeNeverTouchJdbc() {
        assertThrows(ApiException.class, () -> service.snapshot(scope, "stranger"));
        assertThrows(ApiException.class, () -> service.command(scope, "stranger", new Command(Action.SKIP, 1, "key")));
        assertThrows(ApiException.class, () -> service.initialize(scope, "stranger"));
        verifyNoInteractions(jdbc);
    }

    @Test
    void cancellationRevokesPendingWorkAndKeepsNotRun() {
        current = SmyyQuestionPolicy.apply(current, Action.START_INITIAL, 1);
        State result = service.command(scope, "owner", new Command(Action.CANCEL, 2, "cancel")).snapshot();
        assertEquals("CANCELLED", result.workflowStatus());
        assertEquals("CANCELLED", result.dispatchStatus());
        assertEquals("NOT_RUN", result.verificationStatus());
        verify(jdbc, times(3)).update(anyString(), any(Object[].class));
    }

    @Test
    void skipIsTerminalNotCompletion() {
        State s = SmyyQuestionPolicy.apply(current, Action.SKIP, 1);
        assertEquals("SKIPPED", s.workflowStatus());
        assertEquals("NOT_RUN", s.verificationStatus());
        assertThrows(ApiException.class, () -> SmyyQuestionPolicy.apply(s, Action.START_INITIAL, 2));
    }

    @Test
    void invalidInputFailsClosed() {
        assertThrows(ApiException.class, () -> service.command(scope, "owner", new Command(null, 1, "key")));
        assertThrows(ApiException.class, () -> service.command(scope, "owner", new Command(Action.SKIP, 0, "key")));
        assertThrows(ApiException.class, () -> service.command(scope, "owner", new Command(Action.SKIP, 1, " ")));
        assertThrows(ApiException.class, () -> service.snapshot(new Scope("agent", "session", " ", "q"), "owner"));
        verifyNoInteractions(jdbc);
    }

    @Test
    void staleStateCannotQueueWork() {
        State s = new State("1.2", "case", "q07", 1, 0, "PENDING_S1B", "STALE", "NOT_RUN", "NONE");
        assertThrows(ApiException.class, () -> SmyyQuestionPolicy.apply(s, Action.START_INITIAL, 1));
    }

    @Test
    @SuppressWarnings("unchecked")
    void snapshotAndWatermarkUseOneRowRead() {
        assertEquals(current, service.snapshot(scope, "owner"));
        verify(jdbc, times(1)).query(anyString(), any(RowMapper.class), any(Object[].class));
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }
}
