# 0010. Idle work items are closed by rule, not by prompt wording

Date: 2026-11-18
Status: Accepted (#52)

## Context

In the Sprint 2 live eval (scenario 2), DKD-6 had no update since March and nobody but the leaver had worked on it. The prompt said such an item "may be closed instead of handed over". The model reassigned it anyway.

## Decision

- A Jira work item is idle when it has no update for more than 90 days and nobody but the leaver worked on it (`src/agent/idle.js`).
- `get_work_item` says `idle` for an item of the plan.
- `reassign_work_item` reads the item's last update as the app at write time and refuses an idle item. An unknown date, or a contributor list the map couldn't complete, doesn't block. Unlike the workload rule (ADR 0009, fails closed), handing over an old item by mistake is the safe side: it keeps an owner on it. The skipped check is logged.
- `propose_checklist_task` with `close: true` leaves the item to the manager as a close task. The prompt says to record `close_candidate`.

## Consequences

- Pages are not covered. An old runbook can still matter, so idle pages stay the agent's call and the manager's.
- An old item that someone else worked on is still handed over.
- As with ADR 0009, the runtime has no check before approval, so a manager can approve a reassignment that the rule then refuses.
