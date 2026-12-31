# UI: conversations

Read [`ui.md`](ui.md) first.

- **One transcript** for every conversation (`api.ui.createTranscript`, `look: 'chat'`; `target-view.ts` only maps messages to entries). A new surface gets no message DOM or CSS of its own.
- **Width:** column and composer share `--chat-column-max`, centred on the same edges.
- **Hover only:** a message's copy button, usage and clock line rest invisible and unclickable, fading in on hover and keyboard focus; nothing else changes under the pointer. No time column.
- **A turn's work is one line before its answer** (*Thought for 9s · 4 steps*); open, rows per step with time at the right. While running that line is the only working indicator. Steps are named in words, never raw tool names.
- **Step lines wrap**, never ellipsis or overflow; a fold's head stays one line. A waiting run's line names the gate's reason (`chat.run.wait.*`), never "heavy seat".
- **Web addresses** in answers are links (only `http`/`https`, through `links.openExternal`); an address in code stays code; `_` italicises only outside words.
- **Questions:** one question card (`api.ui.createQuestionCard`), recommended answer first, nothing preselected, *Your own answer* always; one Send under the last card of an answer (Enter sends, Shift+Enter breaks). A question of a plugin's conversation may have its own *Send answer*; a permission keeps *Allow once / Always allow / Deny*.

- **A question to the owner that he may answer later**, Pia's in a chat too, is the card of `api.ui.createDecisionCard`: a page with what it is about, what happens without an answer and a reason for each option, checked by `askFaultsOf` before it is shown ([ADR-0148](../09_architecture_decisions/0148-a-question-that-waits-is-checked-by-code.md)). Here a pick and his words go together. Answers of which one has a `picture` stand side by side; a click on the picture shows it large and picks nothing.
- **A planned change of the architecture** is the report of `api.ui.createChangeReport`: findings at the entry they are about, what nobody checked says *Not checked*, an action that cannot be used stays greyed with its reason. Where the pages stand beside it, one page is `api.ui.createChangedPage`.

Specs: `shared/transcript-css.spec.ts`, `src/app/transcript/transcript.spec.ts`, `plugins/assistant/renderer/*.spec.ts`.
