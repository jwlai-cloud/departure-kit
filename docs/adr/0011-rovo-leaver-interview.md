# 0011. The leaver interview is a Rovo agent with two actions

Date: 2026-11-18
Status: Accepted (#9)

## Context

The handover page asks the person leaving one question per item only they know about. The answers have to come from that person, in a conversation, before they go. Rovo chat is where people already talk to agents in Jira and Confluence, and it is the Agents bonus prize.

## Decision

- A `rovo:agent` called **Departure Kit Interviewer**, with a short prompt (`src/prompts/interviewer.md`) and two actions:
  - `get_interview` (GET) lists the open interviews for the person in the chat: plans where they are the leaver or the manager, with the handover page's questions and any answers.
  - `record_answer` (CREATE) saves one answer. Because it is a CREATE action, Rovo shows the person what will be saved and waits for **Confirm**. That is the approval gate.
- Rules in code (`src/interview.js`), not in the prompt, decide who may answer: the leaver or the plan's manager, before sign-off, and only for an item that has a question. A Jira admin is not part of the handover, so an admin can't answer either.
- Each answer is its own KVS key (`answer:<plan>:<item>`), with who answered and when. `withMarks` attaches the answers to the plan as people see it.
- After an answer, a queued `handover-refresh` job re-renders the handover page from the stored summary and questions plus the answers. No model call.

## Consequences

- Rovo's own model runs the conversation, not Forge LLM, so the interview doesn't count against the app's daily cap.
- The Rovo agent appears once per installed product (Jira and Confluence).
- The answers are the person's words, escaped on the page. The prompt tells Rovo not to add facts.

## After review (PR #58)

- The caller comes only from Forge's `context.principal`. With no principal, nothing runs. Action inputs never name the caller.
- The leaver may answer only once a manager has claimed the plan. A request-started plan finds the leaver by a name in the request text, and the manager confirms that person by mapping the plan.
- Each answer stores the question it answered. If the page is written again with a new question for the item, the old answer is not shown under it. Answers the manager writes down are marked on the page.
- Control characters that Confluence rejects are stripped from answers.
- Page writes: the full rewrite re-reads answers just before it saves, and the refresh skips while a rewrite is running and retries once on a version conflict. An answer saved in the few seconds between the rewrite's re-read and its save shows on the page after the next answer or rewrite.
- Accepted:
  - The leaver sees the titles of the items they're asked about. These are their own items.
  - Anyone who can view the plan (the manager, Jira admins) sees the answers there. They are handover notes for the team.
  - Text in titles and answers reaches Rovo's model. Every write still needs the person's Confirm, and the rules check the plan and item.

## Why record_answer skips agent.start

The shared runtime says a write on a Rovo surface should start an agent run, so it goes through the approval gate (hub README). `record_answer` is a direct Rovo CREATE action instead. It saves the person's own answer, not an AI-proposed change. The gate is the person: Rovo shows the answer and waits for their Confirm. The rules in `src/interview.js` decide who may answer and for which item. Every saved answer logs one audit line (`interview_answer_saved` with `by`, `byManager`, `planId`, `itemId`, `at`; never the answer text), and the answer itself is stored with who and when. Rovo's confirm step for CREATE actions was seen on the dev site ("Please review", then Confirm) when this was built. Agreed with the coordinator on 2026-11-18.
