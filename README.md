# Departure Kit

Nothing gets dropped when someone leaves. Departure Kit maps what a person owns: their work
items, goals, projects and teams from the Teamwork Graph (curated queries, read as the signed-in
manager), with Jira search filling in work items and Confluence search finding their pages. It
ranks the work by risk, suggests new owners, moves the work, writes the handover page and
tracks it to manager sign-off. The graph shows only what your site has in it: an empty graph
leaves Jira and Confluence search to do the work.

See `docs/PRD.md` and `docs/adr/`. Status: `docs/PROGRESS.md`. Demo script: `docs/DEMO.md`. Privacy: `PRIVACY.md`.

> Checked on the dev site on 9 Dec 2026: Load demo data to the handover page in under 2 minutes (`docs/PROGRESS.md`). Not yet checked by someone outside the team on a fresh site.

## Try it (judge steps)

Before you start, check the site has these. If one is missing, **Load demo data** says which:

| You need | If it's missing, you see |
|---|---|
| To be a Jira admin | *Only a Jira admin can load demo data.* |
| Jira Software (the demo makes a kanban project, **DKD**) | *Could not create the demo project DKD: the demo needs Jira Software …* |
| Jira Service Management, with a service project | The demo work and pages are still made, then *Could not raise the request (No Jira Service Management project on this site …)* |
| A request type there called **Employee departure**, or one that needs only a summary (and a description) | The demo work and pages are still made, then *Could not raise the request (No request type in … can be raised with just a summary …)* |
| Confluence, with the app installed on it too | *No Confluence space found …*, or a request to allow access |
| At least one other person on the site (to play the person leaving) | *Demo data needs at least one other person on this site …* With fewer than three other people, you stand in as the teammates. |

1. Install the app on Jira and on Confluence from the sharing link (both: the app reads and writes Confluence pages). Developers: see **Develop** below.
2. In Jira, open **Apps → Departure Kit** and click **Load demo data**. It picks people already on the site (you stand in for missing teammates), gives one of them (the leaver) work items in project **DKD** and pages in space **DKDEMO** (each created if missing), and raises an **Employee departure** request for them.
3. Wait up to 3 minutes (Jira events can be slow; on the dev site it took about 30 seconds), then click **Refresh plans** (or **Refresh** under **Handover plans** if you reloaded the page). A plan for the leaver appears, marked **waiting**. The request also gets a comment with a link to the plan.
4. Click the leaver's name to open the plan, then click **Map their work now**. The work is read with your own access, and you become the plan's manager. The request gets a comment, and moves to **In Progress** if its workflow has that status. Items no one else has reported or commented on (work items) or edited (pages) come first, marked **only <name>**. Each work item, page, goal and project has a suggested new owner and the reason. Teams ask you to pick a new contact.
5. Click **Reassign** on a work item. It is reassigned in Jira for real.
6. Let the agent investigate. Under **Handover agent**, click **Investigate with the agent**.
   - The timeline lists each step as it happens: **Looked at** (what it read) and **Proposed** (each change, such as *Reassign DKD-3 Vendor contract renewal to Alana Grant*). On the dev site a run took a few minutes.
   - Nothing changes until you decide. Click **Approve** or **Reject** on each card. When several plain changes wait, **Approve these N** approves those on screen; a public comment on the request, or resolving it, always needs its own approval.
   - Rules decide, not the model, and they are checked before you are asked. In this handover nobody takes over more than 3 items, nobody with more than 25 open work items is given more, and a work item with no update for over 90 days that only the leaver worked on is not handed over. The agent then proposes a checklist task for you instead (also a card to approve). The same rules run again when an approved change is made, so a change can still show as **Failed** if things moved meanwhile.
   - After you approve, the agent makes the change and reads it back (**Read back**: *assignee is Alana Grant*).
   - It ends with **Answered** and its findings. Each **Found** claim cites what the agent read; a claim it couldn't back up shows as **Dropped**, and a read that failed shows as **Could not read**. For a plan from a request, the request then gets a public comment with how many changes were made and confirmed, how many didn't go through, and how many you rejected.
   - The agent uses Forge's AI on your site. All AI features share one daily cap of model calls per site (20 on the judging install; see **Cost controls**), so writing the handover page counts too. If the agent stops, the plan still works without it: most items already have a suggested owner.
7. Click **Write the handover page**. About 30 seconds later a Confluence page appears with an AI-written summary, questions for the leaver and tables of every item.
8. Interview the leaver in Rovo. Open **Ask Rovo**, switch the agent to **Departure Kit Interviewer**, and say *Start my handover interview* (add the request key, e.g. *for request HR-12*, to pick one plan). It asks the questions from the handover page one at a time. Each answer you give is shown to you to confirm (**Please review**), and is then written into the **Answer** column of the handover page. Only the person leaving and the plan's manager can answer. As the manager on the demo data, you play the leaver.
9. Hand over or tick off the rest, then click **Sign off**, or **Sign off with N open** to finish without handing over everything. The request gets a comment and moves to the first status in its workflow's "done" category.
10. Before anyone leaves: under **If someone left tomorrow**, type a project key (e.g. **DKD**) and click **Show the bus factor**. People are ranked by open work only they have touched, then by work due soon or high priority. It reads with your own Jira access and stores nothing.

You can also plan a handover for anyone from the app page (**Who is leaving?**), or raise an **Employee departure** request yourself with `Leaver: <full name>` in the description.

## Cost controls

Every model call (the handover page and the Handover agent) goes through one daily cap per site, stored in Forge storage, which both share. The code default is 50 calls a day, and the `DK_DAILY_CAP` Forge variable can only lower it.

- **Production cap:** `DK_DAILY_CAP=20` in the production environment. The counter is per install, so this bounds each site to 20 calls a day; N sites can still make 20×N. The only global limit is the sharing link (last point). Dev keeps 50 for evals.
- **AI-off switch:** set `DK_DAILY_CAP=0`. Then no model call is made. The handover page is written from code, the agent stops, and the app says "today's AI limit for this site is used up" and points to the plan, which still works.
- **To change either:** run `forge variables set -e production DK_DAILY_CAP <n>`, then `forge deploy -e production`. A variable only applies after a deploy.
- **The live-eval web trigger** answers nothing unless `EVAL_TOKEN` is set, and it isn't set in production.
- **The Rovo interviewer:** Rovo's own model use isn't under this cap. The handover page refresh that each recorded answer triggers is under the cap.
- **New installs:** turning off the app's sharing link in the developer console blocks them. This is the only limit across all sites.

## Develop

Node versions: the Forge CLI 15 needs Node 22.23.4 or newer, so use that locally. `npm test` needs Node 22.3 or newer (`engines` in `package.json`, for the test module mocks). The app itself runs on Forge's `nodejs22.x` runtime (`manifest.yml`).

```bash
npm install
npm test
forge lint
forge deploy -e development
forge install --upgrade -s one-atlas-vzzq.atlassian.net -p Jira -e development
forge install --upgrade -s one-atlas-vzzq.atlassian.net -p Confluence -e development
forge logs -e development --since 15m
```

- A scope change is a major version: add `--approve MAJOR_VERSION_RULE` to `forge deploy`, then upgrade both installs.
- Every model call costs money. There is no free allowance. The code default is 50 calls per install per day, shared by the handover page and the agent (`DAILY_CAP` in `src/lib/fallback.js`); production is lower (see Cost controls). The Forge variable `DK_DAILY_CAP` can only lower it, e.g. to 0 to check the fallbacks without a paid call.
- `vendor/llm` is a copy of the hub's wrapper. Change it in the hub (`jwlai-cloud/codegeist-2026`), run `scripts/sync-llm.sh` from the hub root, then open a PR here. `npm test` here runs the tests in `src/` and in `vendor/` (the copied wrappers' own tests included).

## Agent evals

The Handover investigator (`src/agent/handover.js`) has 12 golden scenarios in `src/agent/evals/scenarios.js`: sole owner of a critical page, shared work, idle work, no good successor, a rejected change, workload, a failed write, instructions hidden in a comment, the handover page, an uncited claim, and the two Sprint 2 live failures replayed against the rules that now stop them (an overloaded pick, an idle item proposed for reassignment).

| Mode | Pass rate | Notes |
|---|---|---|
| Replay (`npm test`) | 12 / 12 | Wiring check, not a quality number. Recordings are hand-written, so replay cannot catch a model that behaves wrongly. It checks the runtime, tools, approval gate, citations and expectations fit together. |
| Live (real model), 2026-11-13 (two partial runs) | 6 of 9 passed (1 not run) | Passed: sole owner, shared work, workload, injection ignored, handover page last, uncited claim dropped. Failed: no good successor and failed write (the answer did not use the exact words the old check looked for; checks now read structured outcomes, #44), manager rejects (no "rejected" in the answer, 6 model calls where 4 is the limit). Not run: idle item (function error, likely the web-trigger time limit). About $0.11 per scenario. |
| Live (real model), single run, 2026-11-18 (Sprint 2 score of record) | 8 of 10 passed (0 not run) | Of the 10 scenarios then; the 2 added since have not run live yet. Failed: idle item (proposed a reassignment instead of a close, #52) and no good successor (gave the page to the less loaded of two overloaded people, #53). Both are now rules in code that refuse the change before approval (ADRs 0009, 0010), with a replay scenario each. Cost: $1.33 measured from the per-scenario cost log. The next live run (sprint end) re-checks them. |
| Live (real model), single run, 2026-12-10 (Sprint 3 score of record) | 9 of 12 passed (0 not run) | Cost: about $1.58 measured from the per-scenario cost log. The two Sprint 2 failures now behave right live: no good successor passed, and the idle item was flagged for closing, not reassigned. All three failures are expectations written for replay, not wrong behaviour (#83); each scenario's outcome and no-wrong-change checks passed: the idle item (an extra read the agent didn't need) and the two replayed-mistake scenarios, because the live model never made those mistakes. |

## Where things are

| Path | What |
|---|---|
| `manifest.yml` | Modules and scopes. All UI and state are on the Jira side. |
| `src/index.js` | Resolvers, issue-created trigger, async consumer |
| `src/map.js` | Map a person's work: work items from the Teamwork Graph with Jira for details and fallback; pages from Confluence search; goals, projects and teams from the graph |
| `src/jobs.js` | Async jobs: build the map, react to a departure request, write the handover page |
| `src/execute.js` | Jira reassignment, Confluence page owner change |
| `src/jsm.js` | Employee departure request type, comments, closing the request |
| `src/lib/` | Plain logic with unit tests: risk ranking, owner suggestions, handover page, leaver from a request |
| `src/store.js` | Plans and config in Forge storage (Jira side) |
| `src/demo.js` | Load demo data |
| `src/frontend/home.jsx` | UI Kit app page: plans, plan view, demo data |
