# 0008. The departure request's status follows the plan

Date: 2026-11-18
Status: Accepted (#7)

## Context

- HR raises an "Employee departure" request and should see progress on the portal without opening Jira.
- On the dev site, the JSM customer transitions (`/rest/servicedeskapi/request/{key}/transition`) for HR-104 were empty. The agent-side Jira transitions were not: "Start" (to In Progress), then "Resolve" (to Done).
- The first queue push from the trigger failed with "400 Bad Request" on HR-105, so that request got no plan. The hub's agent runtime hit the same Forge error (hub commit 59898bb).

## Decision

| Plan event | Request |
|---|---|
| Request raised | Waiting plan and a public comment with the plan link (unchanged) |
| Someone claims and maps the plan | Public comment with the item count, then moved to In Progress |
| Manager signs off | Public comment, then moved to Done |

- Transitions use the Jira API (`/rest/api/3/issue/{key}/transitions`) as the app, matched on the target status.
  - Start: status category "in progress", named In Progress. On the dev site, "SME Support Required" is also in that category and comes first, so the category alone is not enough.
  - Resolve: status category "done".
  - If none matches, the request stays where it is. The app adds no statuses.
- The "planning has started" comment is sent once, tracked by a flag on the plan, not by who claimed it. Nothing moves after sign-off.
- One plan per request: the request job claims `request:<key>` (FAIL_IF_EXISTS), so a retried push that had landed makes no second plan.
- A later map retries the In Progress move if it failed, without a second comment.
- Queue pushes retry after 2, 5 and 15 s from the trigger, and after 0.5 and 1.5 s from resolvers, which have 25 s in all (`src/lib/retry.js`).
- Public comments never name people (security review of PR #34).

## Consequences

- The status follows the request type's workflow. A workflow without an "in progress" or "done" step gets comments only.
- The trigger can still drop a request if all four pushes fail. The failure is logged. No sweep re-pushes it.
