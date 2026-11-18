# 0007. Curated Teamwork Graph queries only; pages from Confluence search

Date: 2026-11-18
Status: Accepted. Supersedes ADR 0001 (persisted Cypher). Closes the week-1 kill criterion (#1).

## Context

ADR 0001 planned persisted Cypher queries for a person's work and pages. Since then:

- ADR 0001 already noted raw `cypherQuery` is closed to new apps. A community report (Oct 2026, passed on by the coordinator, no link) says apps must now use curated queries.
- The app has never sent Cypher. It uses only curated fields: `atlassianUserAssignedJiraWorkItems`, `atlassianUserGoalsAndProjects`, `atlassianUserInTeams` and `atlassianTeamMembers`.
- There is no curated field for "pages a user owns or created".
- On `one-atlas-vzzq` (2026-11-12): `atlassianUserAssignedJiraWorkItems` returned Ada Isadora's 7 work items as the signed-in manager, and also from a queued agent step by impersonation (ADR 0005, run `2jy5vyc48hbic`). Every query needs an operation name shaped `company_operation`. Adding granular JSM scopes broke every graph call (ADR 0006).

## Decision

- Use curated queries only. No `cypherQuery`, no `customQuery`. A unit test runs a full map with a fake graph client and fails if any query sent is not one of the four curated templates, word for word.
- Work items: the curated query, then Jira for details; Jira search if the graph returns none or fails.
- Pages: Confluence search (CQL, creator or contributor). If the person hasn't allowed Confluence, read as the app and keep only pages the manager may read (ADR 0006).
- Goals, projects and teams: curated queries only. If they fail, the plan says so.
- The unused `confluencePageContributors` read is removed.

## Consequences

- The kill criterion is met for work items through the graph. Pages owned but never edited by the leaver are not found: CQL has no owner filter, and the graph has no curated field for them.
- If Atlassian adds a curated "pages a user owns" field, it slots into `GRAPH` in `src/map.js`.
