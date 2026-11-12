# 0005. Read as the person by impersonation; writes as the app

Date: 2026-11-12
Status: Accepted. Changes ADR 0004 (which chose not to use impersonation). Follows shared ADR 0009.

## Context

ADR 0004 found that queued steps cannot call as a user, and the Teamwork Graph has no app access. It moved the map into the resolver and left request-started plans without the graph.

Shared ADR 0009 (hub PR #21) then proved on the dev site that a queued `api.asUser(accountId)` works when the manifest declares the scope as a map with `allowImpersonation: true`. The agent runtime's `ctx.asUser()` now uses it, with the person who started the run.

## Decision

- Mark only read scopes with `allowImpersonation: true`: `read:jira-work`, `read:jira-user`, `read:page:confluence`, `read:space:confluence` and the `read:graph:*` scopes. No write scope is marked.
- Impersonation is used only for the person who started an agent run from the app (`ctx.asUser()`, `startedBy` = the signed-in manager's `context.accountId`). Agent tools read through `reader(ctx)`.
- A plan started by a JSM request is still mapped as the app from search only (as in ADR 0004). **Not as the reporter:** on a JSM request the reporter can be set by someone else (an agent raising it on someone's behalf), so reading as the reporter would let a requester borrow another person's visibility. The manager maps again with the graph, as themself. Found in the PR #32 review.
- Agent write tools run as the app (`ctx.asApp()`) behind the approval gate. The run record and `ctx.approvedBy` say who approved. Manual buttons in the app still act as the signed-in manager.

## Alternatives considered

- **Keep ADR 0004 (resolver only).** Request-started plans would never include the graph, and the investigator agent could not read it.
- **Mark write scopes too.** The app could then act as anyone with access to it. Not needed: approval already records who decided.

## Consequences

- Major version: existing installs must upgrade and admins re-approve scopes.
- The Marketplace review impact of impersonation is unknown (shared ADR 0009).
- Still to check on the site: a real graph query from a queued agent step, as the manager who started it.
- Agent runs must be started from the app by a person, never by the JSM trigger, or they have no one to read as.
