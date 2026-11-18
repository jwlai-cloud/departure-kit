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
