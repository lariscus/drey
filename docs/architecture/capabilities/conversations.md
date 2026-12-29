# Conversations with models

You type a sentence into the panel on the right, press Enter, and somebody answers. Sometimes it is Pia, the assistant that knows your notes, sometimes an agent in the middle of its work, sometimes a plugin that works in another program. Why does all this look the same, and where is it different?

Say you work on Nutty Maps, the map for squirrels. With `Winter mode.md` open you ask Pia: "Which questions are still open here?" and then why ticket 2 is not running. On the ticket itself you tell the agent that is building it to use a darker grey. Two conversations, one input field.

- **The core owns the conversation, a plugin only answers.** The input field, the list of chats, the drafts, the queue, the check of attached files and Stop exist once. Whoever answers does not have to build them again, and you do not have to learn them again.
- **A chat is a file.** You can read it, search it, edit it, put it under git and take it along to another program. There is no database of chats.
- **A model forgets everything after each answer.** Drey sends the conversation again with every question. What it sends is therefore the memory of the model, and it has limits.
- **Only you end an answer.** There is no time limit, because a model on your own computer may need many minutes for a good answer.

```mermaid
flowchart LR
    Y["You type"] --> P["Conversation panel<br/>chats, drafts, queue"]
    P --> G["The core checks<br/>which files may go along"]
    G --> A["Pia,<br/>the Assistant"]
    G --> B["Blender"]
    P --> W["Agent of a<br/>running ticket"]
    A --> N[("Note in<br/>your vault")]
    B --> M[("Memory<br/>only")]
    W --> R[("Record<br/>of the run")]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class Y you
```

*What is left of the partners is common to all. What is right of them is where they differ most.*

One question with its answer is called a **turn**. Whoever answers it is a **partner** on these pages. In the code, a partner is either a **responder**, whose answer is made in the main process, or a **conversation target** (`ConversationTarget`), the older way, whose part in the window receives the message.

## Whom you talk to

| | Pia, the Assistant | Agent of a ticket | Blender |
|---|---|---|---|
| What it is for | your notes and your project: search, explain, change, review, propose tickets | the work it is doing now | the scene in the 3D program |
| Where the answer is made | Drey's main process | the run of the agent | Drey's main process |
| Stored as | a note for each chat | the record of the run | not stored |
| What it remembers | the whole chat, as far as it fits | the session of the run | the present thread, as far as it fits |
| **Stop** in the panel | yes, also from the phone | no, the run has buttons of its own | no. *New thread* ends the running answer |
| From the phone or Mission Control, Crew's page for the browser | yes | through Crew's own views | no |

**Target:** every partner is a responder. **Today:** only the Assistant is one. Blender is a conversation target. Other plugins can bring partners of their own.

## The parts

| Part | The question | Page |
|---|---|---|
| **Sending** | What happens between Enter and the first word of the answer? What does Stop do, and what if you type on? | [From Enter to the answer](conversations/from-enter-to-the-answer.md) |
| **Storing** | Where does a chat lie, who writes it, and what may you do with the file? | [Where a chat is stored](conversations/where-a-chat-is-stored.md) |
| **Remembering** | What does the model get of the earlier conversation, and what happens when it gets too long? | [What the model remembers](conversations/what-the-model-remembers.md) |
| **Drafts** | You have typed something and not sent it. Where is it? | [Drafts](conversations/drafts.md) |

What a partner does with a question is told on its own pages: [the Assistant](../building-blocks/plugins/assistant/capabilities/a-turn.md), [Blender](../building-blocks/plugins/blender-bridge/capabilities/conversation.md). An agent at work is told by Crew.

## Which model answers

The Assistant uses the one connection from Settings (provider, address and key) for all its chats. The model menu in the input area changes the same setting, so picking a model in one chat changes it for every chat. A chat note says which model answered last, but it does not hold on to it.

An agent keeps what its run was started with.

If you change the connection while the Assistant is preparing an answer, the turn ends with an error. What goes along was judged for the old connection, and Drey does not send it to another.

Not every connection can do everything. One without tools gets instructions that name none, and Blender does not start at all with it. A model that sees no pictures gets none, and the chat says which were left out; Drey finds that out by [four digits](pictures-and-pdf.md#a-model-looks-at-a-picture). [Providers](../building-blocks/plugins/assistant/capabilities/providers.md) has the details.

## A ticket's chat

The chat of a ticket shows its runs: what the agent says and does, what it asks, and which permissions it wants. As long as a run is live, what you type goes to the agent. If no run is live, **Talk** reopens the newest one, if its agent program can do that.

## The phone

The phone and Mission Control show the same chats with Pia. Drey Service passes on what you write, and Drey answers, so Drey must be open on your computer. Otherwise the page says so. A message from there looks up no notes and no code, but it can read the memory and what the plugins offer for such a page. You see the running turn on both devices and can stop it on both.

## What lies where

| What | Where | Whose |
|---|---|---|
| Chats with Pia | in the active vault, in the chats folder by year and month | yours, plain notes |
| What a turn of the Assistant was made of, and your note as the model last saw it | `assistant/` in the user data folder | Drey's, not synced |
| Drafts | the storage of the window | Drey's |
| Messages as they were sent, for the last 24 chats of the Assistant | memory | Drey's |
| The thread with Blender | memory | Drey's |

## What survives what

On Windows and Linux, closing the main window ends Drey. Drey Service can go on.

| | Drey ends or crashes | Drey Service starts anew |
|---|---|---|
| Chats with Pia | kept | kept |
| A running answer of Pia | lost. Your question stays in the note without an answer | not affected |
| The thread with Blender | lost | not affected |
| Drafts | kept, with [some exceptions](conversations/drafts.md#what-is-not-kept) | kept |
| A message in the queue, files attached to a message not sent yet | lost | not affected |

Drey does not wait for running answers when it ends. A model that runs as a program of its own is ended with Drey.

## What you can rely on

- **A file that is closed to a model does not ride along.** The core checks each attachment, and names what it left out.
- **No word you typed disappears without a trace while Drey runs.** If a message is not taken, it is back in the input field or in the draft of its chat.
- **A message never lands in another chat** than the one you wrote it in, even if you have moved on.

What you cannot rely on:

- **Stop does not undo.** What a tool has changed stays changed, and with the Assistant the chat then no longer shows the turn in which it happened.
- **A long chat is not remembered in full.** The oldest turns are left out, and only the usage details below an answer tell you so.
- **A chat note has no File history.** Drey keeps no versions of it.

## Private folders

A folder that you marked **Private** may be read only by a connection you trust with it. A conversation that has read something from there is **bound** to such connections, because all of it is sent again with each question. It gets no title from a model, and its draft is not written to disk. [Private content in a conversation](private-folders/private-in-a-conversation.md) tells how this works.

## Where to find it

- [Conversation core](../building-blocks/conversation-core/README.md): the building block that owns all this
- [Model connection](../building-blocks/model-connection/README.md): how a model is reached and how it calls tools
- [Comments](comments.md): how the Assistant answers in a note instead of in the panel
- The format: [chat notes](../../../specs/frontmatter-schema.md)

Decisions: [one conversation core](../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md), [chats as notes](../../09_architecture_decisions/0048-chats-as-vault-notes.md), [Pia lives in Drey](../../09_architecture_decisions/0118-pia-lives-in-drey-a-thin-companion-core.md), [no time limit](../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md), [providers behind one interface](../../09_architecture_decisions/0047-llm-provider-abstraction.md).
