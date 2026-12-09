# 0012. Where the handover page goes, and who can read it

Date: 2026-12-09
Status: Accepted (Fable review S1)

## Context

Before this change, Load demo data stored the demo space as the app's only space, so every handover page landed in DKDEMO, written by the app and readable by everyone who could see that space. A handover page lists one person's work, and with the Rovo interview (#9), their own notes.

## Decision

- **Space:**
  - The demo leaver's plan uses the demo space (`demoSpaceId` and `demoLeaverId`, set by Load demo data).
  - Any other plan uses the space holding most of the leaver's pages, among those where the plan's manager may edit the space home page. Up to 20 spaces are checked.
  - Confluence's permission check refuses the operation "create" (400 on the dev site), so edit rights on the home page stand in for "may create pages here".
  - With no such space, writing fails with a message that says what to do. It never falls back to some other team's space.
- **Restriction:** a new page is restricted at once.
  - Read: the manager, the leaver and the app (the app keeps the page up to date).
  - Edit: the manager and the app.
  - This uses a new scope, `write:content.restriction:confluence` (with `read:content-details:confluence`). It was a major version (8.0.0) on dev. After the upgrade, the Teamwork Graph calls still answered.
  - If Confluence refuses the restriction, the page stays, and the plan shows a warning telling the manager to restrict it by hand.

## Checked on the dev site

- HR-105 plan, demo leaver: the page was created in DKDEMO. Read was restricted to Ada Isadora, departure-kit and Junwei Lai; edit to departure-kit and Junwei Lai. After a reassignment, the app updated the restricted page (version 2), and the restriction held.
- The same plan before the demo config existed: the manager couldn't edit any of the leaver's spaces (ITS, ITO, MD), so writing stopped with the message. Each refusal is logged.

## After review (PR #73)

- A page is written only for a plan with a manager (a request plan must be mapped first). The restriction names the manager, and is not sent without the app's own account on it, so the app can't lock itself out.
- **Fail-open, on purpose:** if Confluence refuses the restriction, the page stays and the plan shows a warning; every later update of the page tries the restriction again. Deleting the page instead would need another scope (`delete:page:confluence`) and would lose the leaver's answers. The restriction worked on the dev site.
- Load demo data is admin-only (`requireAdmin`), so only an admin can make a person the demo leaver.
- Migration: existing installs keep the old global `spaceId`, which is now ignored. Until Load demo data runs again, the demo leaver's plan takes the normal path, and may stop with the "no space" message.

## Consequences

- A team whose manager can't edit any space where the leaver's pages live gets no handover page until someone grants edit rights. That is on purpose.
- Pages written before this change keep their old place and visibility.
