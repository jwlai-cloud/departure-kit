# Departure Kit PRD

Nothing gets dropped when someone leaves.

- **Category:** Apps for Business Teams
- **Bonus:** Best Teamwork Graph integration
- **Status:** Built and checked on the dev site, 2026-12-10. Started 2026-11-11.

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
2. **Map:** the app queries the Teamwork Graph (curated queries) for the person's assigned work items, goals and projects, and teams with their members. Pages they created or edited come from Confluence search (no curated graph query covers pages, ADR 0007). Pending approvals are not mapped.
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

The shot-by-shot script, with timings, voice-over and what each beat needs, is `docs/DEMO.md` (4:25, leaver Ada Isadora from Load demo data). This outline is kept short so the two can't drift:

1. Cold open: Departure Kit, and the one item only the leaver knew about.
2. A departure request starts a plan; map it, ranked, with the sources shown.
3. One real reassignment, read back.
4. The agent investigates and proposes; rules refuse what they must; the manager approves.
5. Handover page, and the leaver's answers from Rovo.
6. Sign-off closes the request. Bus-factor view. Forge and Teamwork Graph call-out.

## Success criteria (for judging)

- On a fresh site with demo data, a judge gets from Load demo data to the plan in about a minute, and to the handover page in under 2 minutes (107 s measured on the dev site, 9 Dec 2026).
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
