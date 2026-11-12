# 0006. A Jira-side app gets the person's consent for Jira only; read other products as the app

Date: 2026-11-12
Status: Accepted. Found on the dev site.

## Context

All UI is a Jira global page (ADR 0004). Running the batch on `one-atlas-vzzq` on 2026-11-12:

- After the user clicked "Allow access" on the Jira page, `asUser()` calls to Jira and to the Teamwork Graph worked (the graph returned Ada's 7 work items at 11:52 and 11:55 UTC).
- `asUser()` calls to Confluence and to Jira Service Management still threw `NEEDS_AUTHENTICATION_ERR`, and the Jira page kept asking for "Allow access". The app has no Confluence or JSM screen where that consent could be asked.
- Missing scopes come back as `401 Unauthorized; scope does not match`, not as a consent prompt: Confluence CQL search needs `search:confluence`; creating a JSM request type needs the granular `read:requesttype:jira-service-management` and `write:requesttype:jira-service-management` (no classic scope exists for it).
- A request type created by the API has only a summary field; sending `description` fails with 400.
- After the next major version (new scopes), the graph answered "User is not permitted to query this organization" for the same person. Not solved yet.

## Decision

- **Confluence:** read as the person first. On the consent error, read as the app and keep only pages the manager may read (`POST /wiki/rest/api/content/{id}/permission/check`, new scope `read:confluence-content.permission`). The plan's sources line says which happened.
- **JSM demo request:** created as the app with `raiseOnBehalfOf` the admin who clicked Load demo data, in an HR desk if the site has one. Description is sent only if the request type has the field; the leaver is read from the summary.
- **People:** contributors whose name Jira cannot resolve (app accounts) and deactivated users are never suggested as owners.

## Consequences

- A plan may list page titles found by the app, but only those the manager can read.
- The graph access error after a scope change must be understood before judging: each new scope may cost the graph read until something is re-granted. Track in #1.
