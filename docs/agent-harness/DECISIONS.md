# Stable Development Decisions

This file records durable decisions that affect how coding agents work on this
repository. For architecture decisions with trade-offs, create a separate ADR
under `adr/`.

## 2026-10-19: Introduce agent harness

**Decision:** Use `docs/agent-harness/` as the control plane for coding agents
working on this repository.

**Reason:** Coding agents need stable task classification, context selection,
gates, verification, and memory across sessions.

**Consequences:** Non-trivial development tasks should follow the task kinds and
gates documented here.
