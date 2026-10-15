package com.tipdm.agentplatform.service;

import com.tipdm.agentplatform.web.error.ApiException;

/** Queued work is not an executing agent. This foundation never declares completion or PASS. */
public final class SmyyQuestionPolicy {
    private SmyyQuestionPolicy() {
    }

    public enum Action { START_INITIAL, CANCEL, SKIP }

    public record State(String schemaVersion, String caseId, String questionId, long revision,
                        long eventSequence, String workflowStatus, String validity,
                        String verificationStatus, String dispatchStatus) {
    }

    public static State initial(String caseId, String questionId) {
        return new State("1.2", caseId, questionId, 1, 0,
                "PENDING_S1B", "CURRENT", "NOT_RUN", "NONE");
    }

    public static State apply(State current, Action action, long expectedRevision) {
        if (current.revision() != expectedRevision) {
            throw ApiException.conflict("Question revision changed; reload authoritative snapshot");
        }
        if (!"CURRENT".equals(current.validity()) || !"PENDING_S1B".equals(current.workflowStatus())) {
            throw ApiException.conflict("Question is not available for this command");
        }
        if (current.revision() >= 9007199254740991L) {
            throw ApiException.conflict("Question revision limit reached");
        }
        String workflow = current.workflowStatus();
        String dispatch = current.dispatchStatus();
        switch (action) {
            case START_INITIAL -> {
                if (!"NONE".equals(dispatch)) {
                    throw ApiException.conflict("Initial analysis already queued");
                }
                dispatch = "PENDING";
            }
            case CANCEL -> {
                workflow = "CANCELLED";
                dispatch = "CANCELLED";
            }
            case SKIP -> {
                workflow = "SKIPPED";
                dispatch = "CANCELLED";
            }
            default -> throw ApiException.badRequest("Unsupported question command");
        }
        return new State(current.schemaVersion(), current.caseId(), current.questionId(),
                current.revision() + 1, current.eventSequence() + 1, workflow,
                current.validity(), current.verificationStatus(), dispatch);
    }
}
