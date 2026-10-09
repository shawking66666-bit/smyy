package com.tipdm.agentplatform.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PendingFormInterruptStoreTest {

    private final PendingFormInterruptStore store = new PendingFormInterruptStore();

    @Test
    void retainsOriginalRunIdForResumeAfterRefresh() {
        store.put("agent", "user", "session", new PendingFormInterruptStore.PendingFormInterrupt(
                "reply:tool", "reply", "tool", "ui_form_advanced", "{}", "2026-10-08T00:00:00Z", "stage-run"));

        assertEquals("stage-run", store.list("agent", "user", "session").getFirst().runId());
        assertTrue(store.list("agent", "other-user", "session").isEmpty());
        assertTrue(store.list("other-agent", "user", "session").isEmpty());
        assertTrue(store.list("agent", "user", "other-session").isEmpty());
    }

    @Test
    void legacyRegistrarsDefaultToAgentRunId() {
        store.put("agent", "user", "session", new PendingFormInterruptStore.PendingFormInterrupt(
                "reply:tool", "reply", "tool", "ui_form_advanced", "{}", "2026-10-08T00:00:00Z"));

        assertEquals("agent", store.list("agent", "user", "session").getFirst().runId());
    }

    @Test
    void updatingOneFormPreservesSiblingAndItsRunIdentity() {
        store.put("agent", "user", "session", new PendingFormInterruptStore.PendingFormInterrupt(
                "reply:one", "reply", "one", "ui_form_advanced", "{}", "", "first-run"));
        store.put("agent", "user", "session", new PendingFormInterruptStore.PendingFormInterrupt(
                "reply:two", "reply", "two", "ui_form_advanced", "{}", "", "second-run"));
        store.put("agent", "user", "session", new PendingFormInterruptStore.PendingFormInterrupt(
                "new-reply:one", "new-reply", "one", "ui_form_advanced", "{}", "", "updated-run"));

        assertEquals(2, store.list("agent", "user", "session").size());
        assertEquals("updated-run", store.list("agent", "user", "session").stream()
                .filter(form -> form.toolCallId().equals("one")).findFirst().orElseThrow().runId());
        assertTrue(store.remove("agent", "user", "session", "one"));
        assertEquals("second-run", store.list("agent", "user", "session").getFirst().runId());
    }
}
