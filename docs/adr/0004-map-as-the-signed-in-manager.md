# 0004. Map as the signed-in manager; the queue has no user

Date: 2026-11-12
Status: Accepted. Found on the dev site. Changes how ADR 0001 is called; ADR 0001's kill criterion was later closed by ADR 0007.

## Context

ADR 0001 said: call the Teamwork Graph with `api.asUser()`, so results respect the manager's permissions. The first build ran the map in the async queue with `api.asUser(accountId)`.

Checked on `one-atlas-vzzq.atlassian.net` on 2026-11-12:

- `requestTeamworkGraph` exists only on `asUser()` in `@forge/api` 8.5.0. There is no app-level graph read.
- In the queue consumer, `api.asUser(accountId)` fails on every call with `401 NO_IMPERSONATION_SCOPES_DEFINED`.
- `asUser()` calls throw `NEEDS_AUTHENTICATION_ERR` ("Authentication Required") until the person clicks Forge's "Allow access" prompt. The prompt shows only if the error reaches the UI. A `catch` that reports it as a failure hides the prompt.
- Persisted Cypher queries have no manifest module. They are registered through `POST /gateway/api/twg/cypher-queries`. Not tried yet.

## Decision

- **A plan started in the app is mapped inside the resolver**, as the signed-in manager (`api.asUser()`), where graph reads are allowed. It must finish within the 25 second resolver limit.
- **A plan started by the JSM trigger has no user.** It is mapped as the app from Jira and Confluence search only. The plan says so and offers "Map again with the Teamwork Graph", which runs as the manager and keeps any decisions already made.
- **The handover page is written by the app.** Its model call can take minutes and must run in the queue, which has no user.
- **Never swallow the consent error.** `rethrowAuth` is called in every `catch` on an `asUser()` path.
- We do not ask for impersonation scopes. They would let the app act as any user without them present, which is more than a handover needs and harder to justify in a Marketplace review.

## Alternatives considered

- **`allowImpersonation` on scopes.** Would let the queue read as a named user. Rejected for now: wider permission, an extra admin consent, and unknown support for graph scopes.
- **Map only in the queue as the app.** No graph at all, which loses goals, teams and the Teamwork Graph bonus.

## Consequences

- The request-to-plan path shows a REST-only plan first. The graph part arrives when the manager opens the plan and maps again. The demo should show the manager doing that.
- A person with a very large map could hit the 25 second limit. Then split the map into steps the UI calls one by one.
- The shared agent runtime runs steps in the queue. Its `ctx.asUser()` cannot work there without impersonation. Graph reads for the investigator agent must happen in a resolver step, or the runtime needs another answer. Raised with the runtime session.
- Still open for ADR 0001: whether curated graph queries return this site's data. Blocked on the "Allow access" click.
