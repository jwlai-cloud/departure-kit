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

- Transitions use the Jira API (`/rest/api/3/issue/{key}/transitions`) as the app. The app picks the first transition whose target status or name matches. If none matches, the request stays where it is. The app adds no statuses.
- A later map retries the In Progress move if it failed, without a second comment.
- Every queue push retries after 1, 3 and 8 s (`src/lib/retry.js`).
- Public comments never name people (security review of PR #34).

## Consequences

- The status follows the request type's workflow. A workflow without an "in progress" or "done" step gets comments only.
- The trigger can still drop a request if all four pushes fail. The failure is logged. No sweep re-pushes it.
