# 0001. Map a person's work with Teamwork Graph persisted Cypher queries

Date: 2026-11-11
Status: Superseded by ADR 0007 (curated queries only). The app never sent Cypher.

## Context

Departure Kit's map needs everything a person owns, across products, in one pass. Teamwork Graph has the exact relationships ([relationship types](https://developer.atlassian.com/platform/teamwork-graph/api-reference/relationship-types/overview)):

- Atlassian user assigned Jira work item
- Atlassian user owns / created Confluence page
- Atlassian user owns / created Atlassian goal
- Atlassian user owns / contributes to Atlassian project
- Atlassian user is in Atlassian team
- also owns spaces, repositories, Focus focus areas; created pull requests

Raw `cypherQuery` is closed to new apps. Apps use curated queries (25 items per page) or persisted Cypher queries registered at build or install time. The read API is Preview, some object pages say early access, and failures can return HTTP 200 with an empty list.

## Decision

- Register persisted Cypher queries for: person → owned and assigned objects; object → other contributors (for "only you" detection and owner suggestions); person → teams → teammates.
- Call them with `api.asUser().requestTeamworkGraph(...)`, so results respect the manager's permissions.
- Treat an empty result as "unknown" until a Jira or Confluence REST check confirms it is really empty.

## Alternatives considered

- **Curated queries.** Simpler, but 25 per page and no way to ask "who else touched this?" in one call.
- **Jira and Confluence REST only.** Works, but misses goals, projects and teams, and loses the Teamwork Graph bonus.

## Consequences

- Kill criterion (PRD): if by 18 Nov persisted queries do not return a person's work items and pages on the dev site, fall back to REST for those two and keep the graph for goals, projects, teams and neighbours.
- Need `read:graph:jira` and `read:graph:confluence` scopes, plus whatever goals and teams need.
