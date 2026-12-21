# Departure Kit demo video script

Codegeist 2026, Apps for Business Teams, with the Best Teamwork Graph integration bonus. This is a solo, individual entry.

**Target runtime: 4:25.** Judges stop at 5:00. The voice-over is 450 words, which comes to 3:00 read at 150 words a minute. The rest is held frames, clicks and the sped-up agent run.

Every shot below was checked against the app on the dev site on 10 Dec 2026 (main `20c3f7a`). Recording is now on the production install (2.1.0, the same code plus docs); its start screen, Load demo data and bus factor were checked on 21 Dec. Labels are quoted exactly as the app shows them. Each beat lists the data it needs. Gaps (things that aren't true or not shown yet) are listed at the end and must be fixed or cut before recording.

## Before recording

- [ ] **Install:** record on the **production** install on one-atlas-vzzq (installed 15 Dec, Jira and Confluence; app page `/jira/apps/cf87a398-c329-421b-8ae5-a4fee2935aa7/daf89fc0-0a4d-4cc8-aee6-f21d9785a288`). No **Dev** badge in the sidebar.
- [ ] **AI limit:** production is at `DK_DAILY_CAP=50` for recording and judging (set 21 Dec, production 2.1.0). One agent run is about 10 calls, and the handover page is 1.
- [ ] **Graph data:** a goal and a team for the leaver (Ada Isadora) exist on the site, so the Sources line shows graph hits. *(Gap: still empty on 15 Dec: 0 goals, 0 teams.)*
- [ ] **Reset the DKD project:** the demo items keep their assignee and due date, and **Load demo data** skips items that already exist. Your account can't delete DKD items (the app created the project), so reset by editing: assign DKD-1 to DKD-7 to Ada, and set the due dates to today plus 9, 20, 40, 14, 3, none and 60 days. Move any duplicate to **Done**. Done on 21 Dec: DKD-8 (a duplicate TLS item) is Done.
- [ ] **Fresh demo data:** click **Load demo data** once, off camera, and wait for the plan to show **waiting**. Don't map it before recording: **Map their work now** is beat 4. On 21 Dec this gave HR-111, waiting.
- [ ] **A refusal to show:** the refusal that shows most reliably is the per-owner cap (no one takes more than 3 items): a live run on dev proposed 5 items for one person, and the cap refused the extra ones. The overload refusal needs a teammate with more than 25 open work items, which the demo data doesn't create. Record whichever **Refused** row appears and use the matching beat 6 line.
- [ ] **Page owner rights:** on 15 Dec the manager had edit rights on every DKDEMO page (Confluence `update` permission), so **Change owner** should now work there. Not tried. If it still fails, keep the beat 5 line that says so.
- [ ] **Second sign-in for Ada (optional):** beat 7 is recorded with the manager answering for Ada, which the interview allows. To show Ada answering herself, sign in as the demo leaver in a second browser profile.
- [ ] **Avoid the ACME item:** the demo data has *Customer escalation: invoices sent twice to ACME*. Keep it off screen, or blur it.
- [ ] **Rovo:** open **Ask Rovo**, click the agent name (**Rovo ⌄**), and type *Departure* in **Switch to another agent**. Wait a moment for the list to filter. On dev (15 Dec), **Departure Kit Interviewer** showed **twice**, once for each install (Jira and Confluence); production is installed the same way, so expect two again (not checked). Forge storage is per install and the plans live in the Jira install, so probably only one entry sees them (not checked). Off camera, ask *What questions are open on my handover?*: use the entry that lists the plan, and note its icon for the takes.
- [ ] **Third-party names in the map:** Ada's map (seen on dev; the pages are still there on 21 Dec, so production shows them too) also lists the site's sample Confluence pages, whose titles name other companies' products (for example *How to set up Zoom*, *Gmail not working?*, *Setup Microsoft 365 email to Outlook*, *Cisco AnyConnect VPN Troubleshooting*). Devpost rules forbid third-party trademarks in the video, so keep those rows off screen: crop, blur or scroll past them. Alternatively, a site admin moves or archives those sample pages before recording.
- [ ] **Screen:** browser at 1440×900, zoom 110%, notifications off, bookmarks bar hidden. No other company's names or logos on screen. No music, or only music you own.

## Shot list

| # | Time | On screen | Voice-over |
|---|---|---|---|
| 1 | 0:00–0:10 | Title card: **Departure Kit**, *Nothing gets dropped when someone leaves.* Cut to the DKD board, then zoom on the TLS item (**DKD-1** after a reset; *Renew the payment provider TLS certificate before it expires*), due in 9 days, assignee Ada Isadora. | "This is Departure Kit. Ada leaves on Friday. In nine days the payment provider's TLS certificate expires, and nobody else knows that renewal is hers." |
| 2 | 0:10–0:30 | The app page, **Apps → Departure Kit**. Slow pan over the intro text and **Handover plans**. | "When someone leaves a team, their work doesn't leave with a list. Managers rebuild it from memory, and the work only one person knew about is what gets dropped. Departure Kit is for that manager, and for the HR team that raised the request." |
| 3 | 0:30–0:50 | Jira Service Management request **Departure: Ada Isadora** (HR-1xx), then its public comment from Departure Kit with the plan link. *Cut the wait: the plan takes about 30 seconds.* | "It starts where HR already works. An Employee departure request in Jira Service Management triggers the app. It creates a waiting plan and posts the link on the request, naming no one in public." |
| 4 | 0:50–1:25 | Open the plan (click **Ada Isadora** in **Handover plans**), click **Map their work now**. The ranked table appears: **high** and **only Ada** on top, **Why** and **New owner** columns. **Hold 3 s on the Sources line** at the bottom: *Sources: goals: Teamwork Graph (n) · jira: Teamwork Graph (n found), details from Jira · pages: Confluence search · teams: Teamwork Graph (n teams, n teammates)* | "I map her work with my own access. Departure Kit asks the Teamwork Graph for her work items, goals, projects and teams, and fills any gaps from Jira and Confluence search. Everything only Ada has touched comes first, with the reason, and a suggested owner who already works on related items. The sources line shows exactly where each part came from." |
| 5 | 1:25–1:45 | Click **Reassign** on a work item. The row turns **done**: *Assigned to Alana Grant*. Quick cut to the Jira issue, showing the new assignee. | "One click reassigns it in Jira for real, and the app reads the assignee back before it calls it done. It never does more than I could do myself: a page I can't edit stays as it is, and becomes a task." |
| 6 | 1:45–2:50 | Under **Handover agent**, click **Investigate with the agent**. *Speed up 4× while the timeline fills with **Looked at** rows.* At normal speed: **Proposed** cards such as *Reassign DKD-3 Vendor contract renewal: data warehouse to Alana Grant*, with the exact change below. **Hold 4 s on the differentiator frame:** a **Refused** row (most likely **Refused reassign_work_item** from the 3-item cap; the overload rule if a teammate is over 25), with its *refused before approval: …* reason, next to a proposed change waiting for **Approve**. Click **Approve these N**. **Read back:** *assignee is Alana Grant*. End on **Answered** with **Found** claims and their citations. The request also gets a public comment with how many changes were made and confirmed. | "For the judgement calls there's an AI agent, built on Forge's own model. It investigates, decides what's at risk and proposes owners. But rules decide, not the model. Here it tried to give one person more than three items, and the rule refused it before I was even asked. Nobody already overloaded gets more, and work idle for months goes back to me to close, not to a new owner. Nothing changes until I approve. Then each change is made, read back, and every finding cites what the agent actually read." |
| 7 | 2:50–3:25 | Click **Write the handover page** and open the Confluence page: summary, the **Only Ada has worked on these** table with **Question for Ada**, and the page restricted to the manager, Ada and the app. Cut to **Ask Rovo → Departure Kit Interviewer**: *Start my handover interview* (recorded as the manager, answering for Ada). Answer one question and confirm it when Rovo asks. Back on the page, the **Answer** column is filled. | "The handover page writes itself, visible only to me, Ada and the app. The open questions are answered in Rovo chat, by Ada or by me for her, one at a time. Each answer is confirmed before it's saved, and lands right on the page." |
| 8 | 3:25–3:45 | Back on the plan, click **Sign off** (it reads **Sign off with N open** while items are still open). Cut to the request: the agent's comment with how many changes were made, the sign-off comment with how many items were still open and the handover page link, and the request status **Done**. | "When I sign off, HR sees it on the request: what the agent changed, what was still open, the handover page, and the request closes. HR never needs to open Jira." |
| 9 | 3:45–4:00 | **If someone left tomorrow**: type **DKD**, click **Show the bus factor**. People ranked, with **only them** lozenges. | "And before anyone leaves, the same rules show who your team can't afford to lose, and which of their work nobody else has touched." |
| 10 | 4:00–4:20 | Diagram or plain slide, all on screen: **Forge:** `jira:globalPage`, `trigger` (`avi:jira:created:issue`), `consumer` (queue), `llm` (Forge LLM), `rovo:agent` + `action`, `scheduledTrigger`. **Teamwork Graph:** curated queries `atlassianUserAssignedJiraWorkItems`, `atlassianUserGoalsAndProjects`, `atlassianUserInTeams`, `atlassianTeamMembers`. *Runs on Atlassian. No external egress.* | "It's all Forge: a Jira global page, an issue trigger, a queue consumer for the agent, Forge's hosted model, and a Rovo agent with two actions. The map comes from the Teamwork Graph's curated queries, read as the signed-in manager, so it respects what you're allowed to see." |
| 11 | 4:20–4:25 | End card: **Departure Kit**, *Nothing gets dropped when someone leaves.*, the repo link. | "Departure Kit. Nothing gets dropped." |

## The differentiator frame (beat 6)

Hold the agent timeline where a **Refused** row (the rules refusing a change before any approval is shown) sits next to an approved change and its **Read back**. This one frame shows execute, rules and approval together.

**Backup, if no Refused row appears on the day:** use beat 5's page instead. Click **Change owner** on a demo page the manager can't edit; the row shows *Failed: You can't edit this page, so the app won't change its owner for you.* Then cut the refusal sentence from the beat 6 voice-over.

## Read-aloud check

| Beat | Words | Read at 150 wpm | Beat length |
|---|---|---|---|
| 1 | 25 | 10 s | 10 s (tight: trim "In nine days" if it runs over) |
| 2 | 44 | 18 s | 20 s |
| 3 | 34 | 14 s | 20 s |
| 4 | 61 | 24 s | 35 s |
| 5 | 42 | 17 s | 20 s |
| 6 | 91 | 36 s | 65 s |
| 7 | 45 | 18 s | 35 s |
| 8 | 31 | 12 s | 20 s |
| 9 | 24 | 10 s | 15 s |
| 10 | 48 | 19 s | 20 s |
| 11 | 5 | 2 s | 5 s |
| **Total** | **450** | **3:00** | **4:25** |

Counted with a script over the voice-over column (words divided by 2.5 a second).

## Gaps (fix or cut before recording)

1. **Blocker: the Teamwork Graph shows nothing yet.** On dev (15 Dec; the graph is per site, so production reads the same), the graph returns no goals or teams for Ada, and since 18 Nov no assigned work items either. Beat 4's held Sources frame and beat 10's bonus claim need a goal and a team for Ada, added on the site by a person. Until then the line reads *Sources: goals: Teamwork Graph (0) · jira: Jira search (the graph returned none) · pages: Confluence search · teams: Teamwork Graph (0 teams, 0 teammates)* (seen on dev, HR-110, 15 Dec). Don't record beats 4 and 10 until it shows graph hits.
2. **"Map again with the Teamwork Graph"** shows only for plans that were mapped without the graph. **Map their work now** maps as the signed-in manager and reads the graph (seen on dev, HR-108: *goals: Teamwork Graph (0)*), so the script uses that path, and the "Map again" button isn't needed.
3. **Sharing link** (J1) needs the user, for judges. The production install on one-atlas-vzzq is done (15 Dec), so there is no **Dev** badge to crop.
4. **Beat 6 needs a live, paid agent run** on recording day (about $0.15). Which **Refused** row appears (3-item cap or overload) depends on the run; match the voice-over to it, or use the backup frame.
5. **Beat 7's restriction** is checked on dev for new pages (HR-105). A page written before 9 Dec stays as it was.
6. **Numbers on screen** (item counts, request key, workloads) change with each demo load. Read them off the screen on the day; the script doesn't assume them.
7. **Page owner changes** failed on dev because the manager couldn't edit the demo pages. Beat 5 says so instead of showing a page move.
8. **Beat 7 as Ada** needs a second sign-in; the script records the manager answering for her.
9. **If Rovo isn't available on the day:** the app has no other answer form. Cut the Rovo half of beat 7 (about 15 s): show the handover page with its **Question for Ada** column, and say "Ada answers each question in Rovo chat, and it lands on this page." That is true (checked on dev on 18 Nov, HR-103), but not shown. Don't type answers into the page by hand on camera, because that bypasses the app.
