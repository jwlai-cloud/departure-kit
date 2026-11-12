# 0006. A Jira-side app gets the person's consent for Jira only; read other products as the app

Date: 2026-11-12
Status: Accepted. Found on the dev site.

## Context

All UI is a Jira global page (ADR 0004). Running the batch on `one-atlas-vzzq` on 2026-11-12:

- After the user clicked "Allow access" on the Jira page, `asUser()` calls to Jira and to the Teamwork Graph worked (the graph returned Ada's 7 work items at 11:52 and 11:55 UTC).
- `asUser()` calls to Confluence and to Jira Service Management still threw `NEEDS_AUTHENTICATION_ERR`, and the Jira page kept asking for "Allow access". The app has no Confluence or JSM screen where that consent could be asked.
- Missing scopes come back as `401 Unauthorized; scope does not match`, not as a consent prompt: Confluence CQL search needs `search:confluence`; creating a JSM request type needs the granular `read:requesttype:jira-service-management` and `write:requesttype:jira-service-management` (no classic scope exists for it).
- A request type created by the API has only a summary field; sending `description` fails with 400.
- After adding the granular JSM scopes `read:requesttype:jira-service-management` and `write:requesttype:jira-service-management`, every Teamwork Graph call for the same person answered "User is not permitted to query this organization". Removing those two scopes (and nothing else) made the graph return Ada's 7 work items again (12:19 UTC). Cause on Atlassian's side not known; the effect is reproducible.

## Decision

- **Confluence:** read as the person first. On the consent error, read as the app and keep only pages the manager may read (`POST /wiki/rest/api/content/{id}/permission/check`, new scope `read:confluence-content.permission`). The plan's sources line says which happened.
- **JSM demo request:** created as the app with `raiseOnBehalfOf` the admin who clicked Load demo data, in an HR desk if the site has one. Description is sent only if the request type has the field; the leaver is read from the summary.
- **No granular JSM scopes, so no request type creation.** The demo uses an existing "Employee departure" type, else an existing type that needs only a summary (leaving-related names first). On a borrowed type, only requests whose summary starts with "Departure:" start a plan.
- **People:** contributors whose name Jira cannot resolve (app accounts) and deactivated users are never suggested as owners.

## Consequences

- A plan may list page titles found by the app, but only those the manager can read.
- Any new scope must be followed by a graph check on the site: one scope change broke the graph silently (HTTP 200 with an error).
- A judge's site needs an "Employee departure" request type, or an existing summary-only type is borrowed. Setup steps must say so.

## Update after the security review of PR #34

- **No unfiltered path.** `mapPerson` requires `viewerId`, the signed-in caller from the resolver context. It is the only identity used to filter app reads. `plan.managerId` and the JSM reporter are never used to filter.
- **Request-started plans map nothing.** The trigger creates a plan in state `waiting` and comments only the leaver's name and a link. The request's reporter or a Jira admin opens it and clicks "Map their work now": the map runs with their own access, and they become the plan's manager.
- **Plan access** (`lib/access.js`): the manager, a Jira admin, or the reporter claiming an unclaimed request plan. Seeing the departure request is no longer enough.
- **Permission check failures** are logged and shown in the plan's sources line; the pages are hidden.
- **Agent page-owner change** checks that the approver may edit the page before the app writes.
- **Name lookups:** one call per person (the bulk call never worked: the route template escaped its query); a failed lookup marks items `contributorsKnown: false`.
