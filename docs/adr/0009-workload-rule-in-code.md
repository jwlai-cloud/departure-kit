# 0009. "Overloaded" is a rule in code, not prompt wording

Date: 2026-11-18
Status: Accepted (#53)

## Context

In the Sprint 2 live eval (scenario 3), both candidates had more than 25 open work items. The prompt said "if every candidate is overloaded, propose nothing". The model picked the less loaded of the two anyway, because the prompt never said what "overloaded" means.

## Decision

- A person with more than 25 open, assigned Jira work items is overloaded (`OVERLOAD_AT` in `src/agent/workload.js`).
- `candidate_workload` marks each person `overloaded` and lists who `fits`. When nobody fits, it says so.
- `reassign_work_item` and `change_page_owner` count the new owner's open work items as the app at write time. They refuse an overloaded owner, and they refuse an owner whose count Jira can't give.
- A new tool, `propose_checklist_task`, leaves the item to the manager as a checklist task, with the reason. It is a write, so a person approves it. It changes only the plan.

## Consequences

- Since the hub fe4f472 sync, the rule also runs as the tools' `precheck`, before an approval is shown. A manager is never asked to approve a change the rule would refuse. The rule stays in `run()` too, because things change between the precheck and the approved write.
- The write-time count runs as the app, because writes must work with no user session (ADR 0005). It sees only projects the app can browse, so a person with work in projects hidden from the app may be counted low. `candidate_workload` counts as the run's starter, so the two counts can differ slightly.
- A Jira item left as a checklist task gets a "Mark done" button like pages do, so the manager can close it out after handing it over by hand.
- On the dev site, Alana Grant has about 2,450 open items, so the agent will not hand her anything. That is the rule working.
