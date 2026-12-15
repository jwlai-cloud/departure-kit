# Submission: Devpost text, production build and judge setup

Deadline: 22 Dec 2026, 12:00 PT (23 Dec, 04:00 AWST). Category: **Apps for Business Teams**. Bonus: **Best Teamwork Graph integration**. Solo, individual entry.

The text between the lines below is for Devpost. Every number in it comes from `README.md`, `docs/DEMO.md` or `docs/PROGRESS.md`.

---

## Departure Kit

**When someone leaves, the work only they knew about is what gets dropped. Departure Kit finds it, moves it to new owners and tracks the handover to sign-off, inside Jira.**

### What it does

When a person leaves a team, their manager rebuilds the handover from memory. The work only that person touched is the work that gets missed, and nobody finds out until it breaks.

Departure Kit starts from an **Employee departure** request in Jira Service Management, or from the app page.

- **Map:** it reads the leaver's work items, goals, projects and teams from the Teamwork Graph, as the signed-in manager. Jira and Confluence search fill the gaps, including the pages they edited. The plan shows where each part came from.
- **Rank:** work that only the leaver has touched comes first, with the reason, and each item gets a suggested new owner who already works on related items.
- **Move:** one click reassigns a work item in Jira for real, and the app reads the assignee back before it calls it done.
- **Investigate:** a Handover agent looks deeper and proposes changes. Rules in code refuse bad ones before the manager is asked:
  - nobody takes over more than 3 items
  - nobody with more than 25 open work items gets more
  - work idle for over 90 days goes back to the manager to close, not to a new owner

  Nothing changes until the manager clicks **Approve**. Every finding cites what the agent read.
- **Hand over:** it writes a Confluence handover page, restricted to the manager, the leaver and the app (when Confluence accepts the restriction; the app warns if it doesn't). The leaver answers the open questions in Rovo chat, one at a time, and each answer lands on the page.
- **Sign off:** the request gets a comment with what moved and what's left, and closes. HR never needs to open Jira.
- **Before anyone leaves:** **If someone left tomorrow** ranks a project's people by the work only they have touched.

### How it uses Forge

- **Modules:**
  - a Jira global page (`jira:globalPage`)
  - an issue-created trigger (`avi:jira:created:issue`) that starts a plan from the departure request
  - queue consumers for the plan jobs and the agent's steps
  - a scheduled trigger that resumes stalled agent runs
  - a Rovo agent (`rovo:agent`) with two actions for the leaver interview
  - a web trigger for live evals, which is off in production
- **Forge LLM** (`llm`) writes the handover page summary and runs the Handover agent. No model is hosted outside Atlassian.
- **Forge storage** (KVS) holds plans, interview answers, agent runs and approvals.
- **No external egress.** The manifest declares none, and the app runs on Atlassian.
- **Reads as the user:** the map and the bus-factor view read with the manager's own access, so the app never shows them more than they could see.

### Teamwork Graph

The map is built on the Teamwork Graph's curated queries, read as the signed-in manager:

- `atlassianUserAssignedJiraWorkItems` (work items)
- `atlassianUserGoalsAndProjects` (goals and projects)
- `atlassianUserInTeams` (teams)
- `atlassianTeamMembers` (teammates, who become candidate owners)

The agent's `walk_person_graph` tool reads the same graph. The plan's **Sources** line shows what came from the graph and what came from Jira or Confluence search. The graph shows only what a site has in it: on a site with an empty graph, search does the work and the Sources line says so. Pages come from Confluence search, because no curated graph query covers them (ADR 0007).

### How I built it

I built it alone, as one of four Forge apps that share an agent runtime I wrote. In that runtime, the model only proposes, rules decide, and nothing changes until a person clicks Approve. The Handover agent has 13 tools; 6 of them change something, and those wait for approval. Every change to Jira or Confluence is read back before the app calls it done. Every claim in the agent's answer must cite something it read, or it is dropped.

I measured the agent against 12 scenarios with a real model. The last live run passed 9 of 12, for about $1.58. All three failures were scenario expectations written for replay, not wrong behaviour. Two mistakes from the run before (giving work to an overloaded person, and reassigning idle work) are now rules in code that refuse the change. Live, the no-good-successor scenario passed, and the agent flagged the idle item for closing instead of reassigning it, though that scenario still failed on a replay-only expectation.

### Challenges

- **The Teamwork Graph only knows what the site has told it.** On my test site it returned no goals or teams for the leaver, so the app fills gaps from search and says which source each part came from.
- **Models make plausible mistakes.** In an early live run the agent gave a page to the less loaded of two overloaded people. Prompts didn't fix it; rules in code did, checked before anyone is asked to approve.
- **Not doing more than the manager could.** The app reads and writes as the manager wherever it can. A page they can't edit stays as it is and becomes a checklist task.

### What's next

- Approvals and access the leaver holds, which no curated query covers yet.
- Reading pages from the Teamwork Graph once a curated query covers them.
- A handover template per team.

---

## Judge setup

Judges follow the README's **Try it (judge steps)**. In short:

1. Install the app on Jira and Confluence from the sharing link.
2. In Jira, open **Apps → Departure Kit**, click **Load demo data**, wait for the plan to show **waiting**, then open it and click **Map their work now**.
3. **Reassign** one item, then **Investigate with the agent**, approve its proposals, **Write the handover page**, answer in Rovo (**Departure Kit Interviewer**), and **Sign off**.

The site needs Jira Software, Jira Service Management with a service project, Confluence, and at least one other person. **Load demo data** says which is missing.

## Cost note

Every model call bills the app's Forge LLM use. Production has `DK_DAILY_CAP=20`: at most 20 model calls per site per day, shared by the handover page and the agent. One agent run is about 10 calls, and the handover page is 1. Past the cap, the plan still works without AI: items keep their suggested owners, and the handover page is written from code. `DK_DAILY_CAP=0` turns AI off. See the README's **Cost controls**.

## Production build

- `forge deploy -e production` on 15 Dec 2026, from `main` at `428c8f3`: **version 2.0.0**, eligible for Runs on Atlassian. Not installed on any site yet. Production has `DK_DAILY_CAP=20` and no `EVAL_TOKEN`.
- The user turns on sharing in the developer console (Distribution → Sharing, Jira and Confluence) and puts the link in Devpost and in the README's step 1. The link is not in this file.
