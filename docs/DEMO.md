# Departure Kit demo video script

Codegeist 2026, Apps for Business Teams, with the Best Teamwork Graph integration bonus. This is a solo, individual entry.

**Target runtime: 4:25.** Judges stop at 5:00. The voice-over is 436 words, which comes to 2:55 read at 150 words a minute. The rest is held frames, clicks and the sped-up agent run.

Every shot below matches the app on the dev site on 10 Dec 2026 (main `20c3f7a`). Labels are quoted exactly as the app shows them. Each beat lists the data it needs. Gaps (things that aren't true or not shown yet) are listed at the end and must be fixed or cut before recording.

## Before recording

- [ ] **Install:** record on the install judges will get (production, from the sharing link) once it exists, so the sidebar doesn't show the **Dev** badge. Until then, record on dev and crop the sidebar. *(Production deploy and the sharing link need the user: J1.)*
- [ ] **AI limit:** `DK_DAILY_CAP` is **not** set (`forge variables list`), so the agent and the handover page use the real model. Check fewer than 40 model calls have been used today: one agent run takes about 10.
- [ ] **Graph data:** a goal and a team for the leaver (Ada Isadora) exist on the site, so the Sources line shows graph hits. *(Gap: not seeded yet.)*
- [ ] **Fresh demo data:** click **Load demo data** once, off camera. Note the new request key (HR-1xx) and wait for its plan to show **waiting**.
- [ ] **A refusal to show:** the leaver's teammates have workloads where one candidate is over 25 open work items, so the rules have something to refuse. Check before recording with **If someone left tomorrow** on project **DKD**. If no one is over 25, use the backup frame in beat 6.
- [ ] **Rovo:** the **Departure Kit Interviewer** agent is listed under **Ask Rovo**.
- [ ] **Screen:** browser at 1440×900, zoom 110%, notifications off, bookmarks bar hidden. No other company's names or logos on screen. No music, or only music you own.

## Shot list

| # | Time | On screen | Voice-over |
|---|---|---|---|
| 1 | 0:00–0:10 | Title card: **Departure Kit**, *Nothing gets dropped when someone leaves.* Cut to the DKD board, then zoom on **DKD-8 Renew the payment provider TLS certificate before it expires**, due in 9 days, assignee Ada Isadora. | "This is Departure Kit. Ada leaves on Friday. In nine days the payment provider's TLS certificate expires, and nobody else knows that renewal is hers." |
| 2 | 0:10–0:30 | The app page, **Apps → Departure Kit**. Slow pan over the intro text and **Handover plans**. | "When someone leaves a team, their work doesn't leave with a list. Managers rebuild it from memory, and the work only one person knew about is what gets dropped. Departure Kit is for that manager, and for the HR team that raised the request." |
| 3 | 0:30–0:50 | Jira Service Management request **Departure: Ada Isadora** (HR-1xx), then its public comment from Departure Kit with the plan link. *Cut the wait: the plan takes about 30 seconds.* | "It starts where HR already works. An Employee departure request in Jira Service Management triggers the app. It creates a waiting plan and posts the link on the request, naming no one in public." |
| 4 | 0:50–1:25 | Open the plan (click **Ada Isadora** in **Handover plans**), click **Map their work now**. The ranked table appears: **high** and **only Ada** on top, **Why** and **New owner** columns. **Hold 3 s on the Sources line** at the bottom: *Sources: goals: Teamwork Graph (n) · jira: Teamwork Graph (n found) …* | "I map her work with my own access. Departure Kit reads the Teamwork Graph for her work items, goals, projects and teams, then fills in from Jira and Confluence. Everything only Ada has touched comes first, with the reason, and a suggested owner who already works on related items. The sources line shows exactly where each part came from." |
| 5 | 1:25–1:45 | Click **Reassign** on a work item. The row turns **done**: *Assigned to Alana Grant*. Quick cut to the Jira issue, showing the new assignee. | "One click reassigns it in Jira for real, and the app reads the assignee back before it calls it done. Pages move the same way, but only if I'm allowed to edit them." |
| 6 | 1:45–2:50 | Under **Handover agent**, click **Investigate with the agent**. *Speed up 4× while the timeline fills with **Looked at** rows.* At normal speed: **Proposed** cards such as *Reassign DKD-3 Vendor contract renewal: data warehouse to Alana Grant*, with the exact change below. **Hold 4 s on the differentiator frame:** a **Refused change_page_owner** row, *refused before approval: … has 27 open work items (more than 25 counts as overloaded) …*, next to a proposed change waiting for **Approve**. Click **Approve these N**. **Read back:** *assignee is Alana Grant*. End on **Answered** with **Found** claims and their citations. The request also gets a public comment with how many changes were made and confirmed. | "For the judgement calls there's an AI agent, built on Forge's own model. It investigates, decides what's at risk and proposes owners. But rules decide, not the model. Here it tried to hand a runbook to someone with twenty-seven open items, and the rule refused it before I was even asked. Nobody takes on more than three items, and work idle for months goes back to me to close, not to a new owner. Nothing changes until I approve. Then each change is made, read back, and every finding cites what the agent actually read." |
| 7 | 2:50–3:25 | Click **Write the handover page** and open the Confluence page: summary, the **Only Ada has worked on these** table with **Question for Ada**, and the page restricted to the manager, Ada and the app. Cut to **Ask Rovo → Departure Kit Interviewer**: *Start my handover interview*. Answer one question, **Please review**, **Confirm**. Back on the page, the **Answer** column is filled. | "The handover page writes itself, visible only to me, Ada and the app. Ada answers the open questions in Rovo chat, one at a time. Each answer is confirmed before it's saved, and lands right on the page." |
| 8 | 3:25–3:45 | Back on the plan, click **Sign off with N open**. Cut to the request: the agent's comment with how many changes were made, the sign-off comment with how many items were still open and the handover page link, and the request status **Done**. | "When I sign off, HR sees it on the request: what the agent changed, what was still open, the handover page, and the request closes. HR never needs to open Jira." |
| 9 | 3:45–4:00 | **If someone left tomorrow**: type **DKD**, click **Show the bus factor**. People ranked, with **only them** lozenges. | "And before anyone leaves, the same rules show who your team can't afford to lose, and which of their work nobody else has touched." |
| 10 | 4:00–4:20 | Diagram or plain slide, all on screen: **Forge:** `jira:globalPage`, `trigger` (`avi:jira:created:issue`), `consumer` (queue), `llm` (Forge LLM), `rovo:agent` + `action`, `scheduledTrigger`. **Teamwork Graph:** curated queries `atlassianUserAssignedJiraWorkItems`, `atlassianUserGoalsAndProjects`, `atlassianUserInTeams`, `atlassianTeamMembers`. *Runs on Atlassian. No external egress.* | "It's all Forge: a Jira global page, an issue trigger, a queue consumer for the agent, Forge's hosted model, and a Rovo agent with two actions. The map comes from the Teamwork Graph's curated queries, read as the signed-in manager, so it respects what you're allowed to see." |
| 11 | 4:20–4:25 | End card: **Departure Kit**, *Nothing gets dropped when someone leaves.*, the repo link. | "Departure Kit. Nothing gets dropped." |

## The differentiator frame (beat 6)

Hold the agent timeline where a **Refused change_page_owner** row (the rules refusing an overloaded owner, before any approval is shown) sits next to an approved change and its **Read back**. This one frame shows execute, rules and approval together.

**Backup, if no candidate is over 25 on the day:** in beat 5, click **Change owner** on a page you can't edit. The row shows *Failed: You can't edit this page, so the app won't change its owner for you.* Say: "And it never does more than I could do myself." Then keep the refusal line out of the beat 6 voice-over.

## Read-aloud check

| Beat | Words | Read at 150 wpm | Beat length |
|---|---|---|---|
| 1 | 25 | 10 s | 10 s (tight: trim "In nine days" if it runs over) |
| 2 | 44 | 18 s | 20 s |
| 3 | 34 | 14 s | 20 s |
| 4 | 59 | 24 s | 35 s |
| 5 | 33 | 13 s | 20 s |
| 6 | 95 | 38 s | 65 s |
| 7 | 38 | 15 s | 35 s |
| 8 | 31 | 12 s | 20 s |
| 9 | 24 | 10 s | 15 s |
| 10 | 48 | 19 s | 20 s |
| 11 | 5 | 2 s | 5 s |
| **Total** | **436** | **2:55** | **4:25** |

Counted with a script over the voice-over column (words divided by 2.5 a second).

## Gaps (fix or cut before recording)

1. **Teamwork Graph shows nothing yet.** On dev, the graph returns no goals or teams for Ada, and since 18 Nov no assigned work items either. Beat 4's Sources line and beat 10's bonus claim need a goal and a team for Ada, added on the site by a person. Until then, the Sources line reads *goals: Teamwork Graph (0) · jira: Jira search (the graph returned none)*. Don't record beat 4's voice-over line about graph results until it shows hits.
2. **"Map again with the Teamwork Graph"** shows only for plans that were mapped without the graph. **Map their work now** maps as the signed-in manager and reads the graph (seen on dev, HR-108: *goals: Teamwork Graph (0)*), so the script uses that path, and the "Map again" button isn't needed.
3. **Production install and sharing link** (J1) need the user. Until then, crop the **Dev** badge.
4. **Beat 6 needs a live, paid agent run** on recording day (about $0.15). The refusal only shows if a candidate is over 25 open work items; otherwise use the backup frame.
5. **Beat 7's restriction** is checked on dev for new pages (HR-105). A page written before 9 Dec stays as it was.
6. **Numbers on screen** (item counts, request key, workloads) change with each demo load. Read them off the screen on the day; the script doesn't assume them.
