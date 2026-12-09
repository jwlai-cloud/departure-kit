# Departure Kit PRD

Nothing gets dropped when someone leaves.

- **Category:** Apps for Business Teams
- **Bonus:** Best Teamwork Graph integration
- **Status:** Draft, 2026-11-11

## Pitch

When someone leaves, goes on parental leave or changes team, their work does not leave with a list. Departure Kit uses the Teamwork Graph to find everything they own, including the things only they know, then runs the handover to done: new owners assigned, gaps captured, manager signs off.

## Problem

Offboarding checklists cover laptops and access. They miss the work: goals with no owner, Jira issues assigned to someone gone, Confluence pages nobody can update, approvals stuck, customer threads with no one watching. Managers find out weeks later when something breaks.

Rovo Chat can answer "what does Alice own?". It cannot move the work, chase the gaps or prove the handover finished. That is the product.

## Users

- **Primary: people manager** of someone leaving. Owns the handover.
- **Secondary: People/HR partner.** Starts the process and needs proof it finished.
- **Also: the leaver.** Answers a short interview about what only they know.

## Goals

- From one trigger, produce a complete handover plan in under a minute.
- Execute reassignments from the plan, not just list them.
- Surface "only-you" knowledge: items where the leaver is the only contributor.
- Track the handover to manager sign-off.
- Give managers a **bus-factor view before anyone leaves**, so the app has value every week, not just on exit day.

## Non-goals

- Account deprovisioning, payroll, laptops. HR systems do that.
- Performance or skills assessment.

## Core flow

1. **Trigger:** HR raises an "Employee departure" request in JSM, or a manager clicks "Plan handover" on a person.
2. **Map:** the app queries the Teamwork Graph for the person's open work items, owned goals and projects, pages they created or own, team memberships and pending approvals.
3. **Rank:** each item gets a risk level. Highest: items with no other contributor, goals due this quarter, open customer-facing work.
4. **Suggest owners:** for each item, propose a new owner from teammates who already touch related work (graph neighbours).
5. **Execute:** manager accepts or edits suggestions, then one click reassigns Jira issues and changes page owners. Things we cannot change by API become checklist tasks.
6. **Interview:** the Departure Kit agent asks the leaver about each "only-you" item and writes answers to a Confluence handover page.
7. **Sign-off:** manager signs off when every item has an owner or a written decision. HR sees the status on the JSM request.

## Scope

**Must**
- Graph map of a person's work (Teamwork Graph read)
- Risk ranking and owner suggestions
- Execute Jira reassignment; Confluence page owner change only if the spike confirms the API (ADR 0002); checklist tasks for the rest
- Handover page in Confluence
- JSM request trigger and status
- Load demo data (seeded people, work and pages)

**Should** (scope review, 9 Dec 2026, #20: both kept)
- Departure Kit Rovo agent for the leaver interview. Built (#9), checked end to end in Rovo chat on the dev site: an answer was written to the HR-103 handover page. It is demo beat 5 (2:50), after the core moment. If Rovo is unavailable on the day, the page still has its questions but the Answer column stays empty, so beat 5 breaks. Fallback: show the page with an answer recorded beforehand.
- Bus-factor view per team ("if this person left tomorrow"). Built (#10), read-only, and the closing demo beat (4:10). If it fails, it doesn't affect the core flow.

**Cut** (scope review, 9 Dec 2026, #20)
- Goal owner change: there is no goal owner API reachable from Forge (ADR 0002). Goals stay checklist tasks.
- Marketplace listing: the Marketplace bonus is Decision Drift Guard's. Departure Kit ships by sharing link.

The core demo moment is unchanged: a departure request → a ranked map → one real reassignment → the handover page (beats 2–4). Both Should items come after it in the script.

## Demo (under 5 minutes)

1. **0:00** Story from our business owner: a real handover that went wrong (anonymised).
2. **0:40** HR raises a departure request for "Sam".
3. **1:10** Map appears: 23 items, 4 marked "only Sam".
4. **2:00** Manager accepts owner suggestions; Jira issues and pages move live.
5. **2:50** Sam answers the agent's interview; handover page fills in.
6. **3:40** Manager signs off; JSM request closes with the handover page linked.
7. **4:10** Bus-factor view for the team. Close.

## Success criteria (for judging)

- On a fresh site with demo data, a judge marks a person as leaving and gets the plan in under a minute.
- At least one reassignment executes for real on the judge's site.
- Every item in the plan links to the real Jira, Confluence or goal object.

## Risks and kill criteria

- **Biggest risk:** Rovo Chat already answers "what does X own?", so a judge sees a list and thinks "Rovo does that". Mitigation: the demo spends most of its time on execution and sign-off, not the list.
- Teamwork Graph read API is Preview and some objects are early access. Curated queries return 25 items per page. **Kill criterion:** if by 18 Nov we cannot read a person's work items and pages through the graph on the dev site, fall back to Jira and Confluence REST for those and keep the graph for goals, teams and neighbours.
- Goal owner change: settled, not possible from Forge (ADR 0002). Goals are checklist tasks.

## Open questions

- Settled: `ownerId` on Confluence `PUT /pages/{id}` changes the owner (ADR 0002, checked on the dev site).
- Does the dev site's seeded demo data have enough people and links, or do we seed our own?
- Settled: the map uses curated graph queries only (ADR 0007).
