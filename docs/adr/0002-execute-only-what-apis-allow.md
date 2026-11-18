# 0002. Execute reassignments where an API exists; checklist the rest

Date: 2026-11-11
Status: Accepted. Updated 2026-11-12: Confluence owner change confirmed on the dev site.

## Context

Execution is what separates Departure Kit from asking Rovo Chat "what does Sam own?". Fact-check of write APIs:

- **Jira:** `PUT /rest/api/3/issue/{key}/assignee` works per issue. `POST /rest/api/3/bulk/issues/fields` edits up to 1,000 issues but needs the global Bulk change permission, and assignee as an editable field is unconfirmed.
- **Confluence page owner:** the v2 `PUT /pages/{id}` spec has no `ownerId`. Community threads say it works anyway. Unconfirmed.
- **Goals owner:** the Goals GraphQL API lists edits for name, description, due date and custom fields. No owner mutation found, and no Forge access found.

## Decision

| Object | Action |
|---|---|
| Jira work item | Reassign via per-issue assignee API, run in an async event with a progress bar |
| Confluence page | Change owner if the week-1 spike confirms `ownerId` on PUT; otherwise checklist task with a deep link |
| Goal, project, team, space | Checklist task with a deep link and the suggested owner |

The handover is done when every item is either executed or has a checked-off task.

## Alternatives considered

- **Bulk edit API for Jira.** Needs a global permission judges may not grant. Per-issue calls are fast enough for tens of issues.
- **List everything, execute nothing.** That is what Rovo Chat already does.

## Consequences

- The demo leads with Jira reassignment, which is certain to work.
- If Confluence owner change works, add it to the demo. If not, the video says "one click for Jira, guided for the rest".

## Update 2026-11-12: Confluence page owner change works

Checked on `one-atlas-vzzq.atlassian.net`: `PUT /wiki/api/v2/pages/{id}` with `ownerId` in the body changes the owner, even though the spec does not list the field. Load demo data created three pages as the app and set the leaver as owner; reading the pages back showed `ownerId` = the leaver on all three (version 2 each).

- Confluence pages move to the "one click" row: change owner by API, read back to confirm.
- The call writes a new page version. If Confluence ever ignores the field, the read-back catches it and the item falls back to a checklist task.
- Checked as the app only. As the manager (`asUser`) it waits on the consent click.

## Update 2026-11-18: page owner change runs as the app, for a manager who may edit the page (#6)

The Jira page can't give Confluence consent (ADR 0006), so "Change owner" as the manager would hang on a consent prompt that never works.

- "Change owner" now runs as the app, after `POST /wiki/rest/api/content/{id}/permission/check` confirms the signed-in manager may update the page. The agent's `change_page_owner` already worked this way.
- Jira reassignment stays as the manager: Jira consent is given on the plan page.
- Goals, projects and teams are checklist tasks. Each shows what to do by hand ("Change the goal owner in Goals, then mark done").
- The deep link per item is the item's title link. No owner-change link exists for goals or projects.
- Review of PR #47: Confluence's "Change owner" needs owner or space admin rights, and there is no API check for that. Running as the app, the change is limited to the handover case: the page is still owned by the leaver, the manager may edit it, and the new owner may read it. An editor who isn't the owner can therefore move a leaver's page. That is accepted: it is the job of the plan, and the manager is checked on the plan (manager only).
