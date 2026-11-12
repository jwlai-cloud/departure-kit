# 0005. Read as the person by impersonation; writes as the app

Date: 2026-11-12
Status: Accepted. Changes ADR 0004 (which chose not to use impersonation). Follows shared ADR 0009.

## Context

ADR 0004 found that queued steps cannot call as a user, and the Teamwork Graph has no app access. It moved the map into the resolver and left request-started plans without the graph.

Shared ADR 0009 (hub PR #21) then proved on the dev site that a queued `api.asUser(accountId)` works when the manifest declares the scope as a map with `allowImpersonation: true`. The agent runtime's `ctx.asUser()` now uses it, with the person who started the run.

## Decision

- Mark only read scopes with `allowImpersonation: true`: `read:jira-work`, `read:jira-user`, `read:page:confluence`, `read:space:confluence` and the `read:graph:*` scopes. No write scope is marked.
- One function decides how a read runs as a person: `readerFor(accountId)` in `src/atlassian.js` (queued steps) and `ctx.asUser()` in agent tools, which the runtime builds the same way.
- A plan started by a JSM request is now mapped as the person who raised it, graph included. If Forge refuses (they never allowed the app, or impersonation is unavailable), it maps from search as the app and says so; the manager can map again with the graph.
- Agent write tools run as the app (`ctx.asApp()`) behind the approval gate. The run record and `ctx.approvedBy` say who approved. Manual buttons in the app still act as the signed-in manager.

## Alternatives considered

- **Keep ADR 0004 (resolver only).** Request-started plans would never include the graph, and the investigator agent could not read it.
- **Mark write scopes too.** The app could then act as anyone with access to it. Not needed: approval already records who decided.

## Consequences

- Major version: existing installs must upgrade and admins re-approve scopes.
- The Marketplace review impact of impersonation is unknown (shared ADR 0009).
- Still to check on the site: a real graph query from a queued step, as the requester.
