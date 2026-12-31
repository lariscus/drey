# 0226. Pia looks into earlier chats, and each one is judged by itself

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-31 |
| **Decided by** | Owner: Pia can look things up in earlier chats, and one that read something private stays closed to a model without the flag. How a chat is judged was worked out on that |
| **Supersedes** | none. It narrows two rules for a chat of the Assistant's: that she does not search the chats folder ([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)), and that every saved chat counts as *Private* while a folder is ([ADR-0141](0141-one-read-point.md)) |
| **Superseded by** | none |

## Context

The owner refers to things said in another chat, or in the beginning of a long one that no longer fits into the model's window. Pia cannot look there: search and list leave out the chats folder, so that old answers do not mix with his notes.

A saved chat quotes what a model read, and it does not lie in the private folder. So every chat is closed to a model without the flag as soon as one folder is *Private*. With one private diary, all chats about holidays are closed too.

Drey can judge a single chat already. A read of something private is recorded in the chat note, and the files its tools read are judged again by the lists of today, for the draft of a message and for each new turn.

## Decision drivers

**Must**

- Nothing of a private folder reaches a model without the flag, and what cannot be judged counts as private.
- Text from others stays text from others when it comes by way of an earlier chat.

**Weighed**, most important first

- She finds what was said, also while a folder is *Private*.
- Old answers do not mix with the notes in an ordinary search.
- Few words that go along with every message.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A tool of its own** for chats | B | **Search shows chats** among the notes | C | **An argument** of the search, each chat judged |
|---|:-:|---|:-:|---|:-:|---|
| She finds what was said | **★ 5** | With the same judgement | **★ 5** | With the same judgement | **★ 5** | The judgement is the same |
| Old answers do not mix | **★ 5** | Another tool | 1 | They stand beside the notes | **★ 5** | Only when she asks for them |
| Few words | 2 | A second search to describe | **★ 5** | None | 4 | One argument |
| **Total** | 12 | | 11 | | **★ 14** | |

Ruled out: a summary of each chat by a model. It costs money and loses what it leaves out.

## Decision

Option C.

1. **`vault_search` has `chats: true`** in an answer to the owner in a chat. It searches the chats of the open workspace and nothing else, the present one from its beginning included. A hit names the chat, its title, who said it and when. `vault_read` shows the passage by the same line numbers.
2. **Both show what was said**: his messages and the answers. What the tools read, what the model thought and the files that went along are not shown.
3. **Each chat is judged by itself** (`chatJudge`, by `chatPrivacy` of the Assistant). `open`: every model may read it, and it binds nobody. Anything else is closed to a model without the flag and binds a reader with it: a chat that read something private, one whose files lie in a private folder now, one that is gone or belongs to another workspace.
4. **A chat that looked into another is judged with it**, over as many chats as it takes.
5. **The answer says how many chats were not searched.** The number does not depend on the words, for otherwise it would tell them.
6. **A chat that read text from others brings that along**: from then on the present chat counts as one that did.
7. **The closed rule for all records stays** where no single judgement is possible or nobody needs it: programs on the MCP server, workers, an errand, an attached chat note, and the session files of Crew.

## Consequences

- The closed chats rest on the record. If something private once got into a chat without a trace, for example because he typed it in himself, the chat counts as open and Pia may read it with any model.
- An answer may repeat text of a folder that is set to *Deny* today. The tool's own text is left out, the words of the answer are not.
- If a chat is deleted or renamed after another one looked into it, that other one counts as private while a folder is *Private*: nobody can judge any more what was read.
- With a model without the flag every chat is read and judged for each search. That takes longer the more chats there are.
