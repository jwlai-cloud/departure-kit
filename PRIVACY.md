# Departure Kit privacy policy

Departure Kit is a Forge app built by an individual developer for Atlassian Codegeist 2026. This page says what data it keeps, where, and for how long.

## Where data goes

- Data is stored in Forge hosted storage for your site's installation.
- The app declares no external egress. It sends nothing to servers outside Atlassian.
- Two features send data to Forge LLMs, Atlassian's hosted AI models:
  - **Writing the handover page:** the leaver's name, and each item's title, status, due date and risk reasons, with the suggested or chosen new owner's name.
  - **The Handover agent:** the Jira and Confluence text it reads (summaries, comments and page excerpts), and the names and account IDs of teammates and contributors it looks at.
- The Rovo interview runs in Rovo, Atlassian's own chat.

## What Departure Kit stores

Departure Kit stores personal data about Jira and Confluence users:

- Handover plans:
  - the leaver's account ID and display name
  - the manager's and the reporter's account IDs
  - each item's title, link, status and risk reasons
  - the suggested and chosen new owners (account IDs and names)
  - who handed over each item, and when
- The leaver's interview answers, with who gave each answer, whether the manager wrote it down, and when (up to 2,000 characters each).
- Agent runs:
  - the goal and the run's message history, including the Jira and Confluence text the agent read and its answers
  - each proposed change, and who approved or rejected it, when and why
  - the agent's decision on each item, with its reason, and a record of each change it made
- App settings: the demo space and demo leaver (if Load demo data was used), the request type used for departure requests, and the site URL.
- Short-lived locks and markers: one handover page write at a time, one plan per request, one report per agent run.

The handover page itself is a Confluence page in your site. The app restricts each new page so only the plan's manager, the leaver and the app can read it, if Confluence accepts the restriction. If it doesn't, the page stays open to the space and the app warns the manager.

## How long it keeps data

| Data | Kept |
|---|---|
| Handover plans, interview answers, agent run records, message histories, item decisions and change records | Until the app is uninstalled |
| Approval, rejection and cancel records | 30 days |
| Agent run trace events | 90 days |
| Handover page write lock | 15 minutes |
| One-plan-per-request and one-report-per-run markers | Until the app is uninstalled |

Forge logs can include account IDs, plan IDs and work item keys, but never interview answers. Atlassian sets how long Forge logs are kept.

After Departure Kit is uninstalled, Atlassian handles its Forge storage under the Forge data retention rules.

## Inbound data

The app reacts to new Jira issues (`avi:jira:created:issue`). It reads each new service request's summary, description and reporter to see whether it is a departure request, and keeps data only for departure requests. It takes no other inbound data. The live-eval web trigger answers only requests that carry the app's secret token, and it runs fixed test scenarios against no site data.
