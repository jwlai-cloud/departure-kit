# 0003. Start handovers from a Forge issue-created trigger, not a Jira automation rule

Date: 2026-11-11
Status: Accepted

## Context

HR starts a handover by raising an "Employee departure" request in JSM. Two ways to react:

- Jira automation "Use Rovo agent" action on request created. Needs Standard or higher, and has a known bug where rules stick in "Waiting" (AUTO-2419). There is no Forge API to invoke a Rovo agent directly (ROVO-516).
- A Forge Jira issue-created event trigger in our own app.

## Decision

Use a Forge issue-created trigger filtered to our request type. It builds the map in an async event and posts the plan link on the request. The Departure Kit `rovo:agent` is used for the leaver interview in Rovo Chat, not for starting the flow. A `jiraServiceManagement:portalRequestDetail` panel shows handover status to HR on the portal.

## Alternatives considered

- **Automation rule with "Use Rovo agent".** Plan dependency, known stuck-rule bug, and judges would have to create the rule.

## Consequences

- Works on install with no rule to configure.
- The "Load demo data" action must create the JSM request type, or the setup steps must.
