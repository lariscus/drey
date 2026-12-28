# 0211. A plugin brings models for Pia, and Drey lends their program its tools for one answer

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-28 |
| **Decided by** | Owner: Pia can run on the programs he is signed in to, and Crew only starts them. How the program reaches the tools was worked out on that, after a trial with Claude Code |
| **Supersedes** | none. Adds a kind of model to [ADR-0047](0047-llm-provider-abstraction.md), and a second place where the calls of [ADR-0071](0071-unified-vault-toolset-and-agent-loop.md) run |
| **Superseded by** | none |

## Context

Pia answers with the model of one connection in Settings. The models the owner pays for by subscription are reached only through a program such as Claude Code, which he has signed in. Drey can start that program, but only without tools: it runs a tool loop of its own, asks the model many times for one answer and wants to call the tools itself. Crew knows how to start such programs, with their accounts and quotas, and Pia is to be Drey's.

A trial showed that Claude Code works with Drey's tools and Drey's prompt. It also showed a fault: a call that waits for the owner's click was given up by the program after 60 seconds. The question stayed on the screen, and a click after that deleted the note while the model had already said that it could not.

## Decision drivers

**Must**

- One toolset, one prompt, one place that asks the owner.
- What is *Private* reaches such a model only after the owner's yes for it, judged for each request.
- A click acts only while somebody waits for it.

**Weighed**, most important first

- Drey learns nothing of accounts and quotas, and the plugin does not handle notes.
- Any program that runs its own tool loop fits, not only one.
- Little for a plugin to build.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **The plugin answers as Pia:** it takes the message, builds the prompt and calls the tools through the SDK | B | **Drey's general MCP server:** the program connects as any other program | C | **A tool server for one answer:** the plugin starts the program, Drey gives prompt and tools |
|---|:-:|---|:-:|---|:-:|---|
| Accounts and notes stay apart | 1 | The plugin holds the whole chat | 3 | The program is a stranger to the chat | **★ 5** | The plugin passes one request on |
| Any program fits | 3 | Each plugin builds its own chat | **★ 5** | MCP | **★ 5** | MCP |
| Little to build | 1 | A second Pia | **★ 4** | Start it, read its stream | **★ 4** | The same |
| **Total** | 5 | | 12 | | **★ 14** | |

**Ruled out:** B for another reason than its total: that server does not know which chat, which model and which turn calls. It could not apply *Private*, Undo, the cards or Stop to the call, and it is off unless the owner opens it for others. A session kept by the program, because Drey can take nothing back from it when a folder is closed later.

## Decision

Option C.

1. **A plugin registers models** with `ctx.models` (SDK 1.273): a name, an account line, what each can do, whether its use leaves the computer, and why one cannot be used now. The owner picks one in the composer. The connection of Settings stays as it is beneath, and comes back when he picks another model.
2. **Drey keeps the loop's rules, and the program runs the loop.** For one answer Drey hands over the prompt with the whole conversation. The plugin starts the program and hands back a stream: text, thoughts, replies, usage, the end, or the refusal of the account.
3. **The tools come over a server for this answer alone**: loopback, a random port, a key that is never used again, gone with the answer. A call runs through the same function as in Drey's own loop, one after the other, within the same round budget.
4. **A call waits for his click as long as it takes.** Its answer is a stream that is open at once and says every 20 seconds that the call runs. The plugin also gives the program the limit that Drey names, because a program can have one that no sign of life lifts.
5. **When nobody waits any more, the question goes.** That is so when the program closes the connection of the call or cancels it, when he presses Stop, and when the plugin or Drey ends. A call that was still waiting behind another never starts. One that he had agreed to and that runs already is waited for, and the chat keeps what came of it.
6. **Such a model is judged as a hosted provider is**, whatever it says of itself: *May read private folders* is a switch for each source, off at first and separate from the provider's. Drey asks before the start and before each result that goes out; a change of the switch or of the model ends the answer.
7. **What a model lacks is said and not worked around.** The menu names it with the plugin's reason. A model that is not there is an error and never replaced by another.

## Consequences

- Pia has all her tools on a program the owner pays for by subscription, with the same questions, Undo and cards.
- The whole conversation goes out with each question. The provider's cache makes up for most of it only where the program uses it.
- The program adds a few lines of its own to the prompt, which Drey cannot remove.
- Drey cannot see what the program sends to its model. That it brings no tools and no text of its own is the plugin's duty.
- Drey counts the rounds by the calls that come in: a call after an answered one is a new round, until the plugin says that a reply begins and so that the calls before were one. A plugin that never says it uses a round for each.
- Old tool results are not shortened during an answer; the program does that in its own way, or its window is full.
- A plugin that forgets the time limit still works with a program that listens to signs of life. With another one its calls end early, and the model says that it got no answer.
