# Departure Kit progress

## 2026-12-21 — recording moves to the production install

- The dev installs on one-atlas-vzzq were uninstalled (15 Dec). Production is installed on Jira and Confluence (major version 2). `DK_DAILY_CAP=50` for recording and judging, deployed as 2.1.0.
- DKD reset by editing (the account can't delete items in the app-created project): DKD-1 to DKD-7 are assigned to Ada with fresh due dates, and the duplicate DKD-8 is Done. Then **Load demo data**: HR-111, waiting. The bus factor on DKD shows Ada with 3 items only she has touched.
- Not done: archiving the 9 ITS sample pages with third-party names (no archive permission in ITS). Not walked: map, agent, handover page and sign-off on production, which would use up the starting state.

## 2026-12-15 — the Rovo interviewer is listed (correction)

- **Departure Kit Interviewer** is in the Rovo agent picker on dev, twice: once for the Jira install and once for the Confluence install. Search for *Departure* under **Switch to another agent**, and wait for the list to filter. The earlier "not found" note in this file was a check run before the filter applied. Nothing to fix in the manifest. Forge's manifest reference names `app.rovo` metadata as required (from 5 Jan 2027) for `rovo:skill` and `rovo:mcp`; it doesn't say so for `rovo:agent` (https://developer.atlassian.com/platform/forge/manifest-reference/#rovo).
- DEMO.md: how to pick the agent, a fallback if Rovo is unavailable, and a warning that Ada's map shows the site's sample pages with third-party product names (keep them off screen).

## 2026-12-15 — production deploy and submission text (#14)

- `forge deploy -e production`, from main `428c8f3`: version 2.0.0, eligible for Runs on Atlassian. Not installed anywhere. `DK_DAILY_CAP=20`, and there is no `EVAL_TOKEN`.
- `docs/SUBMISSION.md`: the Devpost text, judge setup, cost note and production build.
- Demo readiness on dev (15 Dec):
  - the Teamwork Graph still has 0 goals and 0 teams for Ada
  - the DKD items aren't assigned to Ada, and their due dates have passed (a reset is needed)
  - DKD has a duplicate TLS item (DKD-1 and DKD-8)
  - the manager has edit rights on the DKDEMO pages
  - the Rovo interviewer wasn't found in the Rovo agent picker (wrong: see the correction above)
- README step 6: the cap is 20 on the judging install, not 50.

## 2026-12-10 — cost controls for production

- The production environment now has `DK_DAILY_CAP=20`. It applies on the next production deploy. Dev is unchanged (50).
- The AI-off switch is `DK_DAILY_CAP=0`. It reuses the existing cap, and `src/lib/fallback.test.js` already checks that 0 means no model call and the no-AI path. No new variable was added.
- README: a new "Cost controls" section.

## 2026-12-10 — demo script, privacy page, doc drift

- `docs/DEMO.md`: the shot-by-shot script for the Codegeist video (4:25; 450 words of voice-over, 3:00 at 150 wpm). It has a held frame on a rule refusing a change, and one on the Sources line. Gaps are listed (graph data for Ada, production install, a paid agent run on the day).
- `PRIVACY.md`, in Tenure's shape: what is stored, where, and for how long.
- README: the tagline now says what the graph reads and what Jira and Confluence search fill in; the Node versions are explained; the `npm test` line is right.
- PRD: the status, the map step (pages come from Confluence search, not the graph), the success criterion (107 s measured, not "under a minute"), and the demo outline now points to `docs/DEMO.md` with Ada, not "Sam, 23 items".

## 2026-12-10 — Sprint 3 live eval (score of record)

- **9 of 12 passed, 0 not run.** One run of main 20c3f7a on dev, through the hub's `scripts/live-evals.sh`, no re-run, with a cost stop at $1.90.
- **Cost: about $1.58** for 12 scenarios ($0.10 to $0.21 each), summed from the shared handler's per-scenario cost lines.
- Both Sprint 2 failures are fixed live: no good successor (#53) passed, and the idle item (#52) was flagged for closing with no reassignment proposed.
- Failures. In all three the behaviour was right, and an expectation written for replay failed (#83). Each logged exactly one failure, so its outcome (`no_owner` / `close_candidate`), `notCalled` and cite checks passed live:
  - Scenario 2 (idle item): it expected a `recent_activity` read the agent didn't need, because `get_work_item` already said idle.
  - Scenario 10 (overloaded pick refused): the live model never tried the overloaded owner, so `attempted: change_page_owner` failed.
  - Scenario 11 (idle item proposed for reassignment): the live model never proposed it, so `attempted: reassign_work_item` failed.
- A new EVAL_TOKEN was set for this run. It is not in the repo or in messages.
- Correction: the 2026-12-09 hub sync entry said 310 tests; after the merge with S4 it is 315 (checked with `npm test` at main 20c3f7a).

## 2026-12-09 — shared runtime synced to hub 097b56e (hub #52)

- Every tool now has `describe(args, ctx)`: one readable line from the plan (`describeCall` in `src/agent/describe.js`). `agentView` uses `agent.view(runId, { api })`, which applies them as the viewer. The approval prompt shows that line and, below it, the exact arguments. Only read-back rows are still named by the app (`nameReadBacks`), because they aren't tool calls.
- Checked: 315 tests pass after the merge with S4 (every tool has `describe`; sample lines; read-back naming; the S4 lock). On the dev site, the HR-103 timeline renders through `agent.view` with names and titles ("Reassign DKD-3 Vendor contract renewal: data warehouse to Alana Grant", "assignee is Alana Grant").


## 2026-12-09 — one handover page write at a time (#80, Fable S4)

- Each handover page write is a paid model call. `writeHandover` takes a per-plan lock (`handoverlock:<plan>`, FAIL_IF_EXISTS) holding a token, with a 15-minute TTL as its only expiry. A second click while one runs is refused with "already being written". The job frees the lock only if it still holds its token. Sign-off adds no write while one runs; the running write re-reads the plan just before it saves. The agent's `write_handover_page` takes the same lock. "writing" is saved with its time, so a lost job never disables the button for more than 15 minutes.
- Checked: tests (a second click refused and nothing queued, the lock freed after the job, an old job not freeing a newer lock, sign-off, a stranger, the agent waiting) and mutations. On the dev site (AI limit 0) two writes in a row both ran.
## 2026-12-09 — demo data on a fresh, small site (#76, Fable J2)

- Load demo data needs only one other person now (the leaver). With fewer than three, the admin running it stands in as the teammates.
- Without Jira Software, creating the DKD kanban project gave Jira's raw 400. It now says what to add or do.
- README: a checklist of what a site needs, each with the message the app shows when it's missing.
- Checked: tests for 3+, 2, 1 and 0 other people, inactive and app accounts, and the Jira Software message. On the dev site (many people), Load demo data works as before.

## 2026-12-09 — handover page space and restriction (#72, Fable S1, ADR 0012)

- The demo space is used only for the demo leaver. Other plans write into a space of the leaver's pages where the manager may edit the home page, or stop with a clear message.
- New pages are restricted: read for the manager, the leaver and the app; edit for the manager and the app. New scope `write:content.restriction:confluence`, major version 8.0.0 on dev. The Teamwork Graph still answered after the upgrade.
- Checked on the dev site (AI limit 0, no paid call): the HR-105 page in DKDEMO, restricted as above, and updated by the app afterwards (version 2). Refusal path: the message and a logged reason when the manager can't edit any of the leaver's spaces.

## 2026-12-09 — graph nodes come with names (#74, Fable A2, J3 check)

- The map now asks each curated query for the fields its node type has, taken from the site's own schema (`/gateway/api/graphql/twg/schema`):
  - goals and projects (AtlassianGoal | AtlassianProject): name, key, url, due date
  - teams (AtlassianTeam): displayName, profileUrl
  - teammates (AtlassianUser): accountId, name
  Before, it asked only for `id`, so every goal, project and team was titled by its ID.
- Checked on the dev site: all four queries were accepted (HR-108 map: goals "Teamwork Graph (0)", teams "0 teams", no graph errors).
- J3: on the dev site the graph returns no goals, projects or teams for Ada, and since 18 Nov no assigned work items either (it returned 7 on 12 Nov). So the demo shows an empty graph part and Jira search fills the work items. Demo data can't add a goal or a team: there is no Goals write API from Forge, and Teams are created through an org-admin API key, not the app. Seeding one by hand on the site (a person) would make the graph visible in the demo.

## 2026-12-09 — the agent in the README judge steps (#70, Fable A1)

- New judge step 6: Investigate with the agent, approve or reject each change (or **Approve these N** for plain changes), see the read-back and the cited answer, and what the rules refuse. Later steps are renumbered (7–10). The labels were checked against `src/frontend/home.jsx` (after PR 69), `src/agent/describe.js`, `vendor/agent/timeline.jsx` and `timelineRows`, and the HR-103 run on the dev site.

## 2026-12-09 — bulk approval and readable approvals (#68, Fable S3)

- **Approve these N** approves only the call IDs on screen (`callIds`) that are still waiting and are plain writes (an allowlist), never "everything pending". A public comment or resolving the request is approved one by one. Calls skipped in bulk are reported back. `callId: 'all'`, a missing `callId` and a non-list `callIds` are refused.
- Approval cards show everything the agent will write: the handover page's summary and questions, a checklist task's full reason, and a public comment in full. When two people in the plan share a display name, the card adds the end of the account ID.
- Approval cards and the timeline show names and titles from the plan instead of raw JSON: "Reassign DKD-3 Vendor contract renewal to Alana Grant", "assignee is Alana Grant". This happens in DK's `agentView` (`src/agent/describe.js`), with no vendor change. The shared timeline still wraps the card text in quotes, because it renders `JSON.stringify(args)`. A hub option to render a summary string would remove those.
- Checked on the dev site: the HR-103 run's timeline reads in names and titles.
## 2026-12-09 — leaver from a request mention is checked (#66, Fable S2)

- `runRequest` checks a mention's account ID shape (it goes into JQL and CQL), then takes the leaver from Jira's user record: an active Atlassian account, named by its display name, never by the mention text. A bad mention means no leaver; only "Leaver: <name>" is searched by name.
- Tests through the resolver harness: an injected mention name, an injected ID (never reaches Jira or a plan), and unknown, inactive or app accounts. Mutation-checked.

## 2026-12-09 — eval pass rates in the README (#25)

- The README eval table now shows replay 12 / 12 and both live runs: 6 / 9 run (13 Nov) and 8 / 10 (18 Nov, Sprint 2 score of record, $1.33). The two Sprint 2 failures are now rules with their own replay scenarios.
## 2026-12-09 — the agent run reports on the departure request (#24)

- When a Handover agent run ends (done, stopped, failed or cancelled), the departure request gets one public comment with what the run did. It counts plan changes confirmed by read-back, changes that didn't go through (left for the manager by hand) and proposals the manager rejected. Calls the rules refused before approval, reads and irreversible actions aren't counted. A finished run that tried nothing posts nothing. It names no one. It is built by code from the run's audit trace and posted once per run (`runreport:<runId>`, FAIL_IF_EXISTS).
- Tests: the counts and text (`src/agent/report.test.js`), and through the resolver harness: a run that ends posts once, as the app, on the plan's request; a repeated step doesn't post twice; a plan with no request posts nothing.
- Not checked on the site: a full agent run with a deliberate failure needs paid model calls. It goes in the sprint-end live batch. Approve-all and read-back were already checked on the site (run 2jy5vyc48hbic, with 2 owner changes refused).

## 2026-12-09 — scope review (#20)

- Kept both Should items. They are built and checked, and each is its own demo beat after the core moment: the Rovo interview (#9) and the bus-factor view (#10).
- Cut both Could items: goal owner change (no API from Forge, ADR 0002) and the Marketplace listing (that bonus is DDG's). Neither had an issue, so nothing moves to the backlog.

## 2026-12-09 — judge path timed on the dev site (#11)

- From **Load demo data** to the handover page: 107 seconds on the dev site. The path was Load demo data → HR-107 raised → plan after about 30 s → Map their work now → Reassign (DKD item to Alana Grant) → Write the handover page. The handover page was written with the AI limit at 0 (the free fallback), so no paid call was made. No errors in the logs.
- Found: the README skipped the **Map their work now** step that a request-started plan needs. Fixed.
- Not checked: an empty site. That is the outsider install, #12 (needs-user).

## 2026-12-09 — bus-factor view (#10)

- **If someone left tomorrow** on the app page: pick a Jira project, and people are ranked by open work only they have touched, then by work at risk (due soon, high priority), then by open work. The top 3 items per person show with reasons. It uses the same risk rules as a handover plan (`src/lib/busfactor.js`), reads as the caller, and stores nothing.
- Checked on the dev site with DKD: Cassi Owens ranks first (2 only them, 5 at risk), then Alana Grant (1 only them).
- Closed #22 and #23 with evidence (tools on the runtime; the cited plan and timeline from run 2jy5vyc48hbic).

## 2026-11-18 — audit line per interview answer (#9 follow-up)

- Each saved interview answer logs one line: `interview_answer_saved`, who, whether the manager wrote it, plan, item, and when. The answer text is never logged. A refused answer logs nothing.
- ADR 0011 says why `record_answer` is a direct Rovo CREATE action and skips `agent.start`.

## 2026-11-18 — shared runtime synced to hub 9b0db81 (hub #45, #46, #48, #50)

- The owner rules (per-person cap, workload #53, idle #52) now run as the change tools' `precheck`, before any approval is shown, and still in `run()`. One function (`ownerRules` in `src/agent/tools.js`) serves both.
- Evals (synced to hub 9b0db81, hub #49 fixed): every scenario that can call a change tool gets a precheck fixture built on the same rules from its own fixture data (its candidate_workload counts, the idle rule for DKD-6). No scenario skips. The overloaded-pick and idle-item scenarios are refused before any approval.
- Only the rules' own refusals go back to the model from a precheck; storage or network errors are thrown, so the runtime logs them and refuses generically.
- The app's own cost-log wrapper is removed. The shared handler logs one cost line per scenario now, and a test checks there is exactly one.
- Failed reads give a citable `c<n>:failed` token. The app doesn't render answer claims itself; the shared `AgentTimeline` shows them as "Could not read".
- Checked: the tests (mutation: without the precheck fixtures, the "no approval asked" test fails), `forge lint`, a deploy to dev, and the page loads. No paid run.
## 2026-11-18 — Rovo leaver interview (#9, ADR 0011)

- Rovo agent **Departure Kit Interviewer**, with two actions:
  - `get_interview` (GET)
  - `record_answer` (CREATE: Rovo asks the person to confirm)
- Rules in `src/interview.js`: only the leaver or the manager, before sign-off, and only for items with a question. Answers are stored in their own keys. The handover page is re-rendered with the answers, with no model call.
- Checked on the dev site in Rovo chat: "Start my handover interview for request HR-103".
  - The agent asked the DKD-3 question from the handover page.
  - The answer showed in **Please review**. After **Confirm**, it appeared in the Answer column of "Handover: Ada Isadora (2026-11-12, HR-103)" (version 2).
  - Log: "refreshed with 1 answers".
- Tests: rule cases in `src/interview.test.js`, and the action handler through the resolver harness (the leaver records; an admin or a stranger can't, and nothing is saved or queued).
- Correction to the Sprint 2 note: HR-105 does have a plan now (status waiting). A later delivery of the trigger event made it.

## 2026-11-18 — idle items are closed by rule (#52, ADR 0010)

- Idle means no update for more than 90 days and nobody but the leaver worked on it. `get_work_item` flags it, `reassign_work_item` refuses it at write time (as the app), and `propose_checklist_task` with `close: true` leaves a close task for the manager.
- Replay: scenario 2 now ends in a close task. A new scenario replays the Sprint 2 live failure (the model reassigns DKD-6), and the rule refuses it.
- Mutation-checked: without the rule in the fixture, the scenario fails; without it in the tool, the tool test fails.
- No paid run.

## 2026-11-18 — resolver wiring tests (#38)

- `src/resolvers.test.js` runs the real resolver definitions with Forge mocked (`--experimental-test-module-mocks`): memory KVS, a fake Jira per caller, a recording queue.
- Covered:
  - every act resolver refuses an admin, the reporter of a claimed plan and a stranger, and writes and queues nothing
  - view resolvers
  - the reporter cannot sign off
  - the claim race and the claimer's retry
  - a stranger cannot claim
  - the getHome list filter
  - canApprove
- Mutation-checked: making signOff view-level, dropping the list filter, the claim check or the sign-off check in canApprove each fails the suite.

## 2026-11-18 — "overloaded" is a rule in code (#53, ADR 0009)

- More than 25 open work items means overloaded. `candidate_workload` marks it, and the change tools refuse an overloaded or uncountable new owner as the app at write time.
- New tool `propose_checklist_task` (needs approval, changes only the plan): when nobody fits, the item goes to the manager with the reason.
- Replay: scenario 3 now ends in a checklist task. A new scenario replays the Sprint 2 live failure (the model picks Tia, 27 items), and the rule refuses it. Checked by mutation: without the rule the scenario fails ("change_page_owner must not run").
- No paid run. The next sprint-end eval re-checks it live.

## 2026-11-18 — Sprint 2 live eval (score of record)

- **8 of 10 passed, 0 not run.** One run of main 60a9f97 (runtime d1afb41) plus the cost log in this PR, on dev, through the hub's `scripts/live-evals.sh`. No re-run.
- **Cost: $1.33** for 10 scenarios ($0.09 to $0.21 each), summed from the new per-scenario log line in `src/agent/evals/live.js`.
- Failures (both are the agent's judgement, not the code):
  - Scenario 2 (idle item): it proposed reassigning DKD-6 instead of flagging it for closing (#52).
  - Scenario 3 (no good successor): it gave the sole-owner page to the less loaded of two overloaded teammates, because "overloaded" has no limit in the prompt (#53).
- Before the run: deployed to dev, the page loaded, and the logs had no errors. A new EVAL_TOKEN was set for this run. It is not in the repo or in messages.

## 2026-11-18 — shared runtime synced to hub 74806f4 (hub #35, #36, #38)

- `agent-sweep` scheduled trigger (every 5 minutes) calls `agent.sweep()`: it re-pushes runs whose queue push failed or whose step job was lost.
- The agent card shows "Waiting for the queue" while a run is queued after every push failed.
- Live evals now queue and poll: the static web trigger has outputs queued, pending, pass, fail, notrun and end; a 300 s consumer runs the scenario; results are in KVS `evals:status:<n>`. This app's `extraFailures` checks still run on every live result (`src/agent/evals/live.js`); a test shows one failing a scenario the runtime alone would pass.
- Checked: deployed to development, the plan page loads, no app errors in the logs. No paid run; the sprint-end eval on 25 Nov exercises the live path.

## 2026-11-18 — fallback paths (#8)

- Daily cap and model timeout both end in the code-built result, and the page says why in plain words.
  - Handover page: "(written without AI: today's AI limit for this site is used up)" or "the model took too long".
  - Agent run: a note says the plan still works without it (rule-based owner suggestions, hand over from the table).
- `DK_DAILY_CAP` (Forge variable) lowers the shared cap of 50, e.g. to 0 to check fallbacks for free.
- Tests: `src/lib/fallback.test.js` runs the real wrapper with a fake chat: cap 0 makes no model call; a hung call times out; both give the code-built handover.
- Checked on the dev site with `DK_DAILY_CAP=0` (no model call, $0): HR-104 plan showed the agent note ("daily cap of 0 model calls reached") and the handover page marked "written without AI: today's AI limit for this site is used up". Variable removed after.
- Not checked on the site: a real model timeout (it needs a paid call).
## 2026-11-18 — JSM request trigger and status end to end (#7, ADR 0008)

Checked on the dev site with real requests. No model calls were made.

- HR-104: the trigger made a waiting plan and posted the public comment with the plan link. Mapping posted "Handover planning has started: 25 items". The status stayed To Do, because the customer transitions are empty. Fixed by switching to the agent-side Jira transitions.
- HR-105: the trigger's queue push failed with "400 Bad Request", so no plan was made. Fixed: queue pushes now retry after 2, 5 and 15 s.
- HR-106, after both fixes:
  - raised → plan link comment
  - claimed and mapped → comment, then In Progress
  - signed off with 25 open → comment, then Done
- Found: the portal form refuses the "Employee departure" type ("the customer doesn't have access to the request type"). The REST API accepts it. HR-104 to HR-106 were raised through the API as the signed-in user.
- Left on the site: HR-104 (To Do, mapped before the fix) and HR-105 (no plan).

## 2026-11-18 — finish execute (#6)

- "Change owner" on a page runs as the app, only if the manager may edit the page (ADR 0002 update). Before, it ran as the manager and hit the Confluence consent the Jira page can't give.
- Goals, projects and teams show a checklist task: what to do by hand, then "Mark done".
- A page whose owner change fails keeps a "Mark done" button, so it stays a checklist task.
- Removed the unused `executable()` and the `pageOwnerWorks` config write.
- Checked on the dev site (HR-103 plan): "Change owner" on an ITS page gave "You can't edit this page, so the app won't change its owner for you." with no consent prompt, and "Mark done" appeared.
- Tests: `src/execute.test.js` (permission check for the caller, no write when refused or the check fails, ignored `ownerId` falls back to the checklist).

## 2026-11-18 — curated graph queries only (#1, ADR 0007)

- Checked: the app sends no Cypher. Graph reads are 4 curated fields with `departurekit_*` operation names. A test now fails on anything else.
- Pages come from Confluence search, as before. Removed the unused `confluencePageContributors` read.
- ADR 0001 (persisted Cypher) is superseded by ADR 0007.

## 2026-11-12 — MVP build (session 1)

### Done (built, not checked on the site)
- App registered in Developer Space "Codegeist 2026", deployed to development, installed on Jira and Confluence at `one-atlas-vzzq.atlassian.net`.
- Deploys from the standalone repo with `vendor/llm` (checked 12 Nov).
- 15 unit tests pass: risk ranking, owner suggestions, leaver from a request, handover page.
- Map (`src/map.js`): Teamwork Graph curated queries for assigned work items (Jira search for details, and as fallback), goals and projects, teams and teammates. Pages come only from Confluence search (CQL: creator or contributor). The plan records which source answered each part.
- Risk ranking ("only <name>" first) and owner suggestions (people who worked on the item, then people on the leaver's other work, then teammates). Each pick costs a little score, so after about three picks a teammate can outrank someone with one overlap.
- Execute: Jira reassignment per item (read back to confirm). Confluence page owner change by `ownerId` on PUT, read back to confirm; if Confluence ignores it, the item becomes a checklist task. Goals, projects, teams: checklist ticks.
- Handover page: Opus 5 writes the summary and questions; code builds the tables. Fallback text when the model is down.
- JSM: "Employee departure" request type (created by Load demo data), issue-created trigger, public comment with the plan link, sign-off comment and request close.
- Load demo data: uses three people already on the site; work items and pages are created as the app, so the person loading the data is not a co-contributor.

### Checked on the site
- Nothing yet. The browser on this machine is not signed in to the dev site.

### Found
- `requestTeamworkGraph` exists only on `asUser()` in `@forge/api` 8.5.0, not on `asApp()`. The async consumer reads as `asUser(accountId)` of the person who started the plan (or who raised the request).
- Persisted Cypher queries have no manifest module; they are registered by REST (`POST /gateway/api/twg/cypher-queries`). `requestAtlassian` on `asUser()` reaches the gateway; not tried yet.
- Confluence search (CQL) cannot find pages by owner. Pages the leaver owns but did not write are missed today. They need a graph query (`atlassian_user_owns_confluence_page`), not built yet.
- Code review (PR #16) found that goals and projects are always marked "only <name>", because their contributors are never fetched. Fix tracked in its own issue.
- A temporary webtrigger to run the spike from the command line was refused by the session's permission check. Not worked around.

### Not done
- #1 Teamwork Graph spike (needs the site sign-in).
- #2 Confluence `ownerId` spike.
- #3 Load demo data on the site; #4 the core flow on the site.
- Demo pages will not show in the plan yet: they are created as the app and owned by the leaver, and CQL matches only creator or contributor. Needs the graph page query (#1) or a different demo approach.
- Leaver interview agent (`rovo:agent`), bus-factor view, JSM portal status panel.

## 2026-11-12 — security fix (#21)
- Removed the spike console and its `spikeGraph` / `spikeRest` resolvers. `spikeRest` used `assumeTrustedRoute`, so it could call any API path as the signed-in user.
- Dropped unused scopes: `manage:servicedesk-customer`, `read:confluence-user`, `read:graph:project:jira`, `read:graph:space:confluence`. Kept `read:graph:page:confluence` for the page query in #1.
- Deployed as major version 3.0.0, both installs upgraded. Not checked in the browser (no sign-in).
- The #1 spike now runs through the real "Plan handover" flow: the plan's Sources line shows what each graph read returned or the error.

## 2026-11-12 — Handover agent tools (#22, part 1)
- `src/agent/tools.js`: 11 tools in the shared contract shape (hub `packages/shared/agent/README.md`). Read: `walk_person_graph`, `get_work_item`, `get_page`, `who_touched`, `recent_activity`, `candidate_workload`. Write: `reassign_work_item`, `change_page_owner`, `comment_on_request`, `write_handover_page`. Irreversible: `resolve_request`.
- Every ID the model passes is checked against a strict pattern before it reaches JQL, CQL or a path.
- Reads and writes run as the person the run belongs to (`ctx.asUser()`); a run with no user fails rather than reading as the app.
- Every write is scoped to the run's plan (`ctx.input.planId`): target must be a plan item, no changes after sign-off, `resolve_request` only after sign-off and only for the plan's own request. Writes are retry-safe (result stored under `ctx.idempotencyKey`) and read the result back.
- `comment_on_request` is `irreversible` (it emails the requester).
- Open question for the runtime: which user `ctx.asUser()` binds in a write step after approval (starter or approver).
- `write_handover_page` takes only the summary and questions from the model; tables come from the plan, and questions about items not in the plan are dropped.
- 16 tool tests with a fake `ctx` and separate user/app fakes (32 in total). The page create/update moved to `execute.js`, shared by the job and the tool.
- Not wired yet: the shared runtime is not merged. #22 stays open until the tools run on it.
- Security fix from the PR #26 review: demo steps are Jira-admin only and take people and keys from the server; `startPlan` checks the leaver is a real user.

## 2026-11-12 — first checks on the dev site (#2 done; #1, #3, #4 part)

### Checked on the site
- The app page renders in Jira.
- Load demo data, steps 1 to 4: picked three people (leaver Ada Isadora), created project DKD, 7 work items, space DKDEMO and 3 pages.
- **#2: Confluence page owner change works.** `ownerId` on page PUT changed the owner of all three demo pages to the leaver (ADR 0002 updated).
- Forge's "Allow access" prompt now shows when an `asUser()` call needs consent (it was hidden by a `catch` before).

### Found and fixed
- `asUser(accountId)` in the queue fails with `NO_IMPERSONATION_SCOPES_DEFINED`. The map now runs in the resolver as the signed-in manager; trigger-started plans map from search as the app and offer "Map again with the Teamwork Graph" (ADR 0004).
- A failed map stayed "mapping" in the plan list. It now shows as an error.

### Blocked
- The user must click "Allow access" once on the Departure Kit page. Until then: the departure request step of Load demo data, the graph read (#1) and the full flow (#4) are not checked.

## 2026-11-12 — graph reader by impersonation (#31)
- Read scopes declared with `allowImpersonation` (ADR 0005, shared ADR 0009). Agent tools read as the run's starter through `ctx.asUser()` (one helper, `reader(ctx)`).
- Request-started plans still map as the app (the JSM reporter can be set by someone else, so the app never reads as them). Impersonation is only for agent runs a manager starts in the app.
- Agent write tools now run as the app behind approval (tests assert it).
- Graph queries carry an operation name (`departurekit_*`): the graph refused unnamed queries on the site (PR #30).
- Not checked on the site yet: waits for the user's "Allow access" and a JSM request.

## 2026-11-12 — Handover agent wired to Forge (#23, #24 part)
- `src/agent/index.js`: the investigator on the shared runtime (queue `dk-agent`, consumer `agent-step`, daily cap 50). The plan's manager or the run's starter may approve.
- Plan view: "Investigate with the agent", the shared run timeline, Approve / Reject per change and "Approve all" (batch).
- An approved reassignment or page owner change marks the plan item done, with who approved it.
- Not checked on the site: blocked by the "Allow access" prompt. Not built: reporting failures on the JSM request (rest of #24).

## 2026-11-12 — site batch (after "Allow access")

### Checked on the dev site
- **Teamwork Graph (#1):** as the signed-in manager, the curated query returns Ada's 7 work items. Kill criterion passed for work items. The granular JSM request-type scopes broke it ("User is not permitted to query this organization"); removed, and it works again (#36, ADR 0006).
- **Plan view:** ranks Ada's 7 items, 3 "only Ada", suggested owners from co-reporters (Alana Grant, Cassi Owens).
- **One real reassignment (#4):** DKD-1 reassigned to Alana Grant from the plan; Jira shows the new assignee.
- **Handover page (#4):** written by Opus 5 with a summary and a question per "only Ada" item; tables from the plan. Page "Handover: Ada Isadora (2026-11-12)" in DKDEMO.
- **Sign-off (#4):** recorded with 6 items open.
- **Load demo data (#3):** all five steps. Request HR-100 raised in the HR desk on the admin's behalf; the trigger mapped 32 items and commented the plan link on HR-100.
- **Map again:** re-maps as the manager, keeps decisions; real seeded pages show up (Confluence via search).

### Fixed on the way (ADR 0006)
- Confluence and JSM consent cannot be given from the Jira page: Confluence falls back to app reads filtered by the manager's read permission; the demo request is raised by the app on the admin's behalf.
- Missing scopes: `search:confluence`, `read:confluence-content.permission`, JSM request-type granular scopes.
- Agent card crashed the plan view: a resolver's `null` arrives as `{}`.
- "Unknown user" and "Former user" were suggested as owners: dropped.
- Plans stuck in "mapping" for 10 minutes are marked failed with the reason; the plan list is sorted by start time.
- Load demo data re-created a work item already handed over: dedupe by summary in the project.

### Found, not fixed
- The handover summary called DKD-1 "marked done": an item's Jira status and its handover status share one field. Issue to file.
- The agent has not been run on the site yet (one model run; waiting for a go-ahead on cost is not needed for product use, but it is the next step).

## 2026-11-12 — first real agent run on the site (#23, #24)

On HR-103's plan for Ada Isadora, as the manager:
- **Investigate:** the agent called walk_person_graph from a queued step (Teamwork Graph read as the manager by impersonation: no graph or auth warning in the logs), opened 7 work items and 2 pages, checked candidate workload and recent activity.
- **Propose:** 5 reassignments (DKD-2, 4, 5, 7, 8) to Cassi Owens. It left DKD-3 and DKD-6. One malformed proposal (no arguments) was refused by the runtime's schema check before it ran.
- **Batch approval:** "Approve all 5" by the manager.
- **Execute and read back:** all 5 reassigned as the app after the approver check; each read back; Jira confirms Cassi Owens on all 5; the plan shows 5 of 28 handed over, "Assigned by the agent to Cassi Owens".
- **Then failed:** the next model call was rejected: `messages.9.content.5.tool_use.input: Input should be a valid dictionary`. The runtime replays the malformed tool call with its raw `arguments`; it must replay `{}` (or the parsed object). Reported to the runtime session; no answer or handover page from the agent this run.
- Cost: 41,303 tokens, about $0.21 (Sonnet 5 estimate).
- Shared ADR 0009's open item (a real graph query from a queued step) is proven by this run.
- To improve: the agent gave all 5 items to one person despite checking workload; the prompt should cap items per person.

## 2026-11-12 — agent run to the final answer on the site (hub #28 closed on Forge)

Runtime re-synced to hub 34b59ff (tool-call arguments as a JSON string). Runs on HR-103 (Ada):
- `2jy5wai3nro2g`: multi-turn, survived refused calls (8-call limit); stopped at the 4,000-token per-call default. Fixed: 8,000 per call, shorter answer.
- `2jy5w5dk5immz`: final answer, grounded (4 kept, 4 dropped); the approved handover page hit a duplicate title. Fixed: title has the request key; workload and activity results register citations; walk results carry plan item IDs.
- `2jy5vyc48hbic`: **end to end.** Investigated graph, items and pages; proposed 3 changes to one person (within the cap of 3); "Approve all 3": DKD-3 and DKD-6 reassigned and read back (Jira confirms Alana Grant); the page-owner change was refused by the approver-permission rule (Confluence confirms the manager has no edit rights on that page); the agent tried another page, refused again; it then proposed the handover page, approved, written ("Handover: Ada Isadora (2026-11-12, HR-103)", 4.5k chars, questions keyed to plan items). Answered: 8 claims kept with citations, 2 dropped. 106,632 tokens, about $0.59.
- The page summary blamed the new owner for the missing edit rights: refusal messages now say it is the approving manager.

## 2026-11-13 — first live eval (#25)

- Static, token-gated web trigger `live-evals` (one fixed golden scenario per request; tools are fixtures, nothing on the site is touched). Token in the encrypted `EVAL_TOKEN` variable.
- Measured with the hub's `scripts/live-evals.sh`, once: **2 of 2 run passed, 8 not run**. Scenarios 0 and 1 passed against the real model (about $0.11 each). Scenarios 2 to 9 were not run: refused before any model call: "This tenant has reached its limit of 500000 tokens for model anthropic.claude-sonnet-5". That is Forge's per-minute token limit, shared by every app on the site. Not a behaviour result.
- Cost per scenario is about $0.11, roughly twice the runtime README's estimate: a full run is about $1.10.
- A web-trigger function cannot raise its timeout (Forge allows it only for consumers and scheduled triggers). A scenario that runs too long ends as a function error; it is counted as not run.
- Paced re-run of scenarios 2 to 9 (20 s apart, after DDG's eval), no rate limit this time: the limit is per minute, not daily.
- **Measured over the scenarios that ran: 6 of 9 passed.** Not run: scenario 2 (idle item), HTTP 424 from the web trigger, most likely its time limit. Failed: 3 (no good successor: answer lacks "no clear owner"), 4 (manager rejects: answer lacks "rejected", 6 model calls against a limit of 4), 6 (failed write: answer lacks "failed"). The three failures are about the answer's wording and the call budget; the behaviour checks in replay (approval records, arguments) are not part of the live check.
- Cost: about $0.96 for both runs.
- Decision (coordinator): no looser word checks. #44 adds DDG's pattern: a read-only `record_outcome` tool (per item: reassigned, owner_changed, no_owner, close_candidate, rejected, failed, left_with_manager), and the scenarios assert those values from the tool calls (`src/agent/evals/checks.js`, in replay and in the live trigger). Scenario 4's call limit is 5 (record_outcome adds one call); the live run's 6 calls were not inspected.
- Superseded: look at the three failed answers in KVS evals:last:<n>, then either tighten the prompt or loosen the word checks; re-run scenarios 2 to 9 with a pause between them (needs a go-ahead on cost).

### Next
1. #1 and #2 once the site sign-in is done.
2. #3, #4: fix what breaks.
3. ADR for the spike results (graph vs REST for work items and pages).

### Open questions
- Does `asUser(accountId)` work in the consumer for the trigger path, where the reporter may never have opened the app?
- Do curated graph queries return anything on the dev site's seeded data?
