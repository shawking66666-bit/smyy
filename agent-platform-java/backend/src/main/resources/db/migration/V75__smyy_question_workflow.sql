-- Phase 1a: opt-in authority and transactional intent, no dispatch worker enabled.
CREATE TABLE smyy_question_workflow (
 id UUID PRIMARY KEY,
 agent_id VARCHAR(64) NOT NULL,
 session_id VARCHAR(255) NOT NULL,
 case_id VARCHAR(255) NOT NULL,
 question_id VARCHAR(255) NOT NULL,
 snapshot_json TEXT NOT NULL,
 UNIQUE (agent_id, session_id, case_id, question_id)
);
CREATE TABLE smyy_question_command (
 event_id UUID PRIMARY KEY,
 workflow_id UUID NOT NULL REFERENCES smyy_question_workflow(id),
 idempotency_key VARCHAR(128) NOT NULL,
 action VARCHAR(32) NOT NULL,
 expected_revision BIGINT NOT NULL CHECK (expected_revision >= 1),
 event_sequence BIGINT NOT NULL CHECK (event_sequence >= 1),
 actor_id VARCHAR(64) NOT NULL,
 result_json TEXT NOT NULL,
 dispatch_status VARCHAR(16) NOT NULL CHECK (dispatch_status IN ('NONE', 'PENDING', 'CANCELLED')),
 occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE (workflow_id, idempotency_key),
 UNIQUE (workflow_id, event_sequence)
);
CREATE INDEX smyy_question_dispatch_pending ON smyy_question_command(dispatch_status)
 WHERE dispatch_status = 'PENDING';
