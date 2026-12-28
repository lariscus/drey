# 0214. Pia speaks by herself only of what a plugin lists as waiting or broken, in the plugin's sentence and without a model

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-28 |
| **Decided by** | Owner: Pia speaks without being asked when something waits for him or is broken, and otherwise not. That the plugin hands over its whole list, and that no model runs, was worked out on that |
| **Supersedes** | none. Settles what [ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md) decided and left to be built |
| **Superseded by** | none |

## Context

A plugin can do work that takes minutes or days, and then needs the owner: a plan waits for his yes, or something stopped. Until now Pia knows it only when he asks. He should read it where he talks to her, in the chat of the thing if there is one.

A message nobody asked for is delicate. It can come while he writes or she answers, it can come in dozens, and a model that writes it can begin something, say something wrong, or see what it may not.

## Decision drivers

**Must**

- She speaks only of what waits for him, is broken or is the answer he asked for, and each once.
- Such a message starts nothing, offers no acceptance and searches nothing.
- What is *Private* reaches only a model that may have it ([ADR-0141](0141-one-read-point.md)).

**Weighed**, most important first

- What she says is true.
- Nothing is lost while Drey is closed.
- It costs nothing he did not ask for.
- Little for a plugin to build.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Single events**, put into words by a model | B | **Single events** with a sentence of the plugin | C | **The whole list** of what waits, with a sentence for each |
|---|:-:|---|:-:|---|:-:|---|
| It is true | 2 | A model may add to it | 4 | True when it was sent, maybe not when it is read | **★ 5** | Read again right before it is written |
| Nothing is lost | 2 | An event while Drey is closed or she answers is gone, or Drey keeps a queue | 2 | The same | **★ 5** | What still waits is still on the list |
| Costs nothing | 1 | A call of a model each time | **★ 5** | None | **★ 5** | None |
| Little to build | 4 | One call | **★ 5** | One call | 4 | One function, and a word that it changed |
| **Total** | 9 | | 16 | | **★ 19** | |

**Ruled out:** a notice of the operating system as well. The plugin has its own, and two for one thing are one too many.

## Decision

Option C.

1. **The plugin answers one question**: `AbilityThings.news` (SDK 1.275), all that waits now or is broken. Each entry names the thing, `waits` or `broken`, the occasion and the sentence. Drey asks at the start and when the plugin says that something changed. An empty list says that nothing waits. *I do not know yet* is another answer, and nothing follows from it.
   **A third word, `done`, is for the answer he asked for** (SDK 1.277): he has somebody look into something, and hears by himself what came of it. The call that ordered it names the thing (`AbilityAnswer.reports`), and only of such a thing `done` is said. So a plugin cannot report all that it finishes.
2. **An occasion is said once** for as long as it is on the list, over a restart too. If it was off the list and comes back, it is said again. The same holds if it still waits and he takes it out of the chat with a question above it.
3. **No model runs.** The plugin's sentence goes into the chat as it is. It is no Markdown: a link or a picture in it shows as the characters it is written with, and a character nobody sees is written out. So nothing can be started, offered or searched, and there is nothing to ask again.
4. **An answer he asked for goes into the chat he asked in**, and so does what stands in its way: it is broken, or waits for him. Drey keeps which chat that was; the plugin does not learn it, for the name of a chat can be private. All else, and what belongs to a chat that is gone, **goes into the newest chat of the thing**, else into the newest general chat of the day, else into a new one. What comes within two seconds is one message for each chat, a row and a sentence for each entry. The row shows the thing as it is now and leads there.
5. **It waits while he writes there or she answers.** He counts as writing until ten seconds after his last key: a draft he left for days must not silence her. While he writes in a chat that has no note yet, she waits in every chat, because nobody knows yet which one it becomes. Drey then reads the list again, so what is settled by now is not said.
6. **The sentence is judged like the answer of a tool.** Something private marks the chat. The reader is the model that answers the chat it goes to, not the one of the default profile. Where that one may not have it, the chat says only that something waits, is broken or is there, and a model never gets the id.
7. **The chat note says that nobody asked** (`news` in the comment of the turn). A question before it stays open, and an answer before it stays the last one. A model hears that the app spoke and of which thing. The id is quoted, and what others wrote is fenced like the answer of a tool, never her own words.
8. **What he has not seen lights the panel's icon** while it is closed, and counts as open in the list of chats. It is kept over a restart. No chat is opened for it, with one exception: he sits before the empty chat of the day and has written nothing.
9. **With language models or the Assistant off, nothing is asked and nothing is written.** What still waits then is said once they are on again.

A chat whose thing cannot be found says so in the line under the thread and goes on without it. That holds when the thing is gone, when its plugin is off and when it cannot be read, because Drey cannot tell these apart.

## Consequences

- He finds in the chat what waits, and can go on talking about it there.
- A plugin that lists what does not need him makes Pia talkative. Drey believes it, as it believes the rest ([ADR-0044](0044-runtime-plugin-system.md)).
- If Drey ends between the chat and the note that something was said, he reads it twice. Losing it would be worse.
- She cannot sum up or advise by herself. For that he asks her.
- A plugin that is switched on for the first time says at once all that waits, in one message for each chat.
- While the panel is open on another chat, only the list of chats shows that something new came.
- A plugin that keeps chats of its own must not say the same there, or he reads it twice.
