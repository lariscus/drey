# 0223. A question of Pia's can be answered beside its chat, and an answer from a window is a turn of a window

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-30 |
| **Decided by** | Owner: a question of Pia's stands beside the other questions that wait for him, and his answer there reaches her chat as if he had pressed Send in it. How it gets there was worked out on that |
| **Supersedes** | none. Adds to [ADR-0215](0215-a-page-outside-drey-shows-the-same-chats-with-pia.md) and [ADR-0148](0148-a-question-that-waits-is-checked-by-code.md) |
| **Superseded by** | none |

## Context

Pia asks on a card under her answer. The owner sees it only while that chat is open. A plugin that lists what waits for him cannot show it, and it could not hand back an answer: [ADR-0215](0215-a-page-outside-drey-shows-the-same-chats-with-pia.md) knows only messages from a page outside Drey, and those run without Drey's tools for notes and code. An answer he gives in a window would then get a Pia who can do less than the one who asked.

## Decision drivers

**Must**

- An answer goes into the chat once, and never into a chat that went on without it.
- A turn of a page keeps its limits, whatever a plugin says.

**Weighed**, most important first

- One truth about which question waits.
- An answer given in a window can do what a message from there can.
- Little to build and to keep.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **The Assistant tells a plugin of each question**, and the plugin keeps it | B | **A plugin asks which questions wait**, and every answer is a turn of a page | C | **A plugin asks which questions wait**, and a window runs the answer given in one |
|---|:-:|---|:-:|---|:-:|---|
| One truth | 2 | Two lists; the plugin's is wrong after a crash or a deleted chat | **★ 5** | The chats | **★ 5** | The chats |
| Can do as much | 3 | Depends on the way back | 1 | No notes, no code | **★ 5** | A turn like any other of the window |
| Little to build | 2 | A store, and the end of each question | **★ 5** | Two methods | 4 | Two methods and a call to the window |
| **Total** | 7 | | 11 | | **★ 14** | |

## Decision

Option C.

1. **`ctx.chats.waiting()` (SDK 1.283) reads the questions from the chats** of the workspace in front. Nothing is kept beside them. A question is over exactly when its card in the chat is: he wrote in it, or the chat is gone.
2. **Only a question in the form of [ADR-0148](0148-a-question-that-waits-is-checked-by-code.md) is listed.** One of an older chat, with its answers alone, explains itself only inside the chat.
3. **`ctx.chats.answer()` looks at the chat again before it sends.** If the questions no longer wait there, or a message is on its way, it says `over` and nothing is sent. Its key works as that of a message from a page.
4. **What he answers of one answer of Pia's goes back together**, because his message closes the rest.
5. **With `desk` a window of Drey runs the turn.** The plugin's main part only asks for it. The window starts a turn of its own, so main judges its note and its attachments as those of any other. Without `desk` the turn is one of a page, with all limits of [ADR-0215](0215-a-page-outside-drey-shows-the-same-chats-with-pia.md).

## Consequences

- A plugin that says `desk` for an answer from a page gives Pia the tools of a window for one turn. Drey believes it, as it believes that the words are the owner's ([ADR-0044](0044-runtime-plugin-system.md)).
- An answer given in a window needs that window until Pia has answered. If it starts over meanwhile, the message stands in the chat, maybe without an answer.
- A question in a chat that read something *Private* is listed as well. A plugin may show it where it shows the chat itself, and nowhere else.
- A question that he never answers waits for as long as its chat is there.
