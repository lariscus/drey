# What the model remembers

In the morning you explained to the Assistant what winter mode is. In the afternoon you ask "and in spring?" in the same chat, and it understands you. But a model has no memory. So who remembers, how much, and what is forgotten?

## The idea

A model gets a text and writes the next words. Then it has forgotten everything. So Drey sends the whole conversation again with each question. **What Drey sends is the memory.**

This has three limits, and most of this page is about them:

**It gets longer.** A model can take in only a certain amount of text at once, its **context window**. When a conversation fills it, old results of tools give way first, and only then the oldest turns.

**It costs.** Many providers charge less for a beginning that they have seen before. So Drey tries to send the earlier part word for word as it was sent the last time.

**It is judged each time.** A folder may have been open in the morning and be closed in the afternoon. What an earlier message carried along, and what a tool read or changed for an answer, is checked again for the model that is asked now.

Some programs keep the conversation themselves, in a **session**. Then Drey sends only what is new. That is faster, but Drey does not see any more what the model still knows.

## Who takes part

```mermaid
flowchart LR
    N[("Chat note<br/>words and paths")] --> R["buildReplayMessages<br/>earlier turns"]
    S["ChatSessions<br/>messages as sent,<br/>in memory"] --> R
    F[("Attached files,<br/>as they are now")] --> R
    R --> A["assemble<br/>does it fit?"]
    I["Instructions and<br/>your message"] --> A
    A --> M(["Model"])
```

*The Assistant. The note is the truth, the memory only makes it cheaper.*

| Component | Decides | Does not decide |
|---|---|---|
| `buildReplayMessages` | in which form an earlier turn is sent again | how many of them |
| `ChatSessions` | which messages it still has word for word, and whether a session may go on | what is in the note |
| `judgeReplay` | which files of earlier turns this model may still see | |
| `assemble` | what is shortened and left out if it is too long | what a part says |
| `shortResults` | what stands in place of an old result of a tool | when that is needed |
| `HarnessSessionStore` | which session of an agent program belongs to a chat with Pia | whether it still fits the chat |

## What is sent again

The Assistant sends the whole chat, but not everything in the form it once had:

| Of an earlier turn | What the model gets again |
|---|---|
| Your words | unchanged, with the time you sent them |
| The open note | one line that names it |
| An attached file | its text, or its name if it is long and the model reads files itself. The text is that of then, as long as Drey still has the message in memory, and after that the file as it is now, or a remark that it is gone |
| A picture | its path |
| The answer | unchanged, from the note. If it was a change to a note, a line that says so, with the whole new text only if no tool was used |
| The result of a tool | unchanged, until the window fills up ([below](#when-it-gets-too-long)). Where the window is not known, the first 2,000 characters and a remark that the tool can be called again. If it holds the text or the name of a file that is closed to this model now, or the text of one that is gone, only a line that says so. Of the web tabs you have open yourself the note keeps no text. The text of any other web page is sent again, also when you blocked its site since |
| The thinking of the model | nothing |
| A question at the end that never got an answer | nothing. As soon as a later turn follows, it is part of the conversation again |

Messages in memory exist for the 24 chats used last, until Drey ends. After a restart everything comes from the note.

Pia gets the whole chat too. Cards and steps are not sent, nor what her tools answered. Your last message is among them even if it never got an answer, unless you send the same words again. Then it stands there once.

Blender keeps its thread in memory, with the tool calls, and shortens it in the same way as described next.

## When it gets too long

```mermaid
flowchart TD
    B["Window of the model<br/>minus room for the answer<br/>and the tools"] --> Q{"Known, and three<br/>quarters full?"}
    Q -->|yes| R["Shorten old results of tools,<br/>oldest first"] --> A{"Does it fit?"}
    Q -->|no| A
    A -->|yes| S["Send"]
    A -->|no| O{"Old turns left?"}
    O -->|yes| D["Leave out the oldest"] --> A
    O -->|no| L{"Parts that may<br/>be missing?"}
    L -->|yes| E["Leave out the least important"] --> A
    L -->|no| S2["Send it all the same"]
```

*Who the model is and what you just wrote are never left out.*

`assemble` does this for all partners. It keeps room for the answer and the descriptions of the tools, at most half of the window. A question and its answer go together. If the rest is still too long, it is sent all the same, and the provider may refuse it.

The size of the window comes from Settings. Without an entry, Drey assumes one for each kind of provider ([the numbers](../../building-blocks/plugins/assistant/capabilities/the-prompt.md#the-flow)). If the provider then refuses a request because it is too long, the assumption was wrong: Drey sends it once more with about half the chat, and counts on the smaller size for that model until it ends (`LearnedWindows`). The length is an estimate, pictures included, and it is measured once, before the model begins. The rounds of one answer are watched for themselves, with the same rule (`LoopRoom`).

**Old results of tools go first.** They are most of a long chat, and most of them can be had again. A note you asked about this morning is then only a line: `[Left out to save room: what vault_read {"path":"crane.md"} answered. Call it again if you need it.]` The words of both sides stay.

- It begins when three quarters of the room are full, and frees a quarter at a time. So the beginning of the conversation stays the same for many questions, and the provider can reuse its work. Each clearing costs one request without that.
- Only a tool that says of itself that it reads and does nothing else (`ToolSpec.again`) is replaced by such a line. Of any other the first 500 characters stay, and nothing tells the model to call it again: the call may have sent something. A web page counts among these, for fetching it leaves your computer again and may ask you again.
- Results up to 800 characters stay. Those of the last turn stay while the whole fits, those of the round that runs always. A skill or a guide the model read stays whole until the answer that follows it is done.
- A single result may take about a quarter of the window. One that does not fit even after the clearing is cut to what does, and the model is told. When too little of it would fit, the rounds end. And when the model asks again for something that was cleared, it needs more at once than fits: nothing more is cleared, and the window ends the rounds. Otherwise two notes would push each other out until the rounds are used up.
- What was cleared counts as not seen: a note is overwritten only after it was read again, and cleared pictures leave their places to others.
- It happens only where the window is known: from your entry in Settings, or for Anthropic's models.
- Where the thinking of the model goes back with its signature, nothing is shortened. The signature holds only while everything before it is unchanged, and the provider would refuse the request. Drey's own providers send no thinking back, Crew's engine does.

The chat note keeps every result. What a conversation read of others or of a *Private* folder stands in the note too, not in the text that is sent, so it holds although the text is gone.

**Drey does not summarise.** A turn that was left out is unknown to the model. A line stands at that place, with the name of the assistant: *Pia no longer reads what is above.* The note keeps everything. If something from the beginning matters, say it again or start a new chat with it.

## Programs that remember by themselves

```mermaid
sequenceDiagram
    participant E as ChatEngine
    participant N as Chat note
    participant C as Claude Code
    E->>N: is there a session?
    N-->>E: yes, from the last answer
    E->>C: continue it: instructions, new message
    alt it goes on
        C-->>E: answer, session
        E->>N: answer, session
    else it fails, not because of Stop
        E->>C: new session, with the whole chat
        C-->>E: answer, new session
    end
```

**Claude Code as a provider of the Assistant** keeps the conversation in a session. Its id is in the header of the chat note. Four things end it. Another provider answers in between, you cut the chat, a file that the session has seen is closed now, or Claude Code no longer knows the session. Then the whole chat is sent again. As long as the session goes on, a change you make by hand in an earlier turn does not reach the model.

**Agent programs that carry Pia** differ. OpenCode can continue a session. Drey Service keeps beside the chat which session it was and a fingerprint of everything it was given (`HarnessSessionStore`). If the chat was changed by hand, if an answer failed or if a message came from the phone, the fingerprint no longer fits, and a new session begins. The same happens when the session fills three quarters of the window (`HarnessWindow`). In the menu of the chat you can also start a fresh one. Claude Code, Kimi Code and Copilot begin a new session with each message and get the whole chat, as far as the window reaches.

## Your note between two questions

You ask, get an answer, change three sentences and ask again. The model can read the new note, but it would not notice the change. So Drey keeps the text the model saw last (`DocumentSeenStore`), compares, and adds which sections are different. It also says how many comments are waiting.

## What is built when, and thrown away when

| What | Built | Checked | Gone |
|---|---|---|---|
| Messages as sent (`ChatSessions`) | after each answer | each file in it again before each question. If one is closed now, the message is built anew without it | when Drey ends, or when 24 others were used since. A cut leaves them, and the next turn at that position replaces the old message |
| Text of the note (`DocumentSeenStore`) | after each turn | | replaced by the next turn |
| Session of Claude Code | with the first answer | the call itself shows whether it still exists | see above |
| Session of OpenCode for Pia | with an answer at the desk | the fingerprint at the next message | with the next change of the chat that it does not know |
| That a model takes no tools | when a provider refused them | | when Drey ends. Remembered only for the one that refused last |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Judge the files of earlier turns for this turn's model.** | A folder that you closed at noon would still go out in the afternoon. | `chat-engine-binding.spec.ts` |
| **Everything in memory can be built again from the note.** | A restart would change what the model knows. | `chat-engine-turns.spec.ts` and `engine.spec.ts` for the replay. For new state: *nothing* |
| **Shorten old results before you leave out words, and only in what is sent.** | The chat would forget what you said to keep a page it can read again. | `context-assembler-results.spec.ts`, `loop-room-clearing.spec.ts`, `chat-engine-old-results.spec.ts` |
| **Never tell the model to repeat a call that does something.** | It would send or change it twice. | `short-results.spec.ts`; `tool-files.spec.ts` names every tool that may be repeated |
| **What the model no longer has, the tools must not take as given.** | It would overwrite a note it cannot see. | `direct-write.spec.ts`, `plugin-context.spec.ts` |
| **Leave out whole turns, oldest first, about a quarter of the room at a time.** | Half a turn is refused by some providers and misleads the others. In steps the beginning stays the same for the next turns, and the cache holds. | `context-assembler.spec.ts`, `context-assembler-steps.spec.ts` |
| **A session goes on only if it has seen nothing that is closed now.** | It cannot forget. | `chat-engine-binding.spec.ts` |
| **Never cut your last message.** | An answer to half a question is worse than none. | `context-assembler.spec.ts` |

## Where a change goes

**Another form for earlier turns:** `chat-replay.ts` in the Assistant.

**Summaries instead of leaving out:** in front of `assemble`, as a layer of its own. It would have to be written into the chat, or each restart makes a different one.

## What is not good yet

- **You do not see that something was left out.** The usage details say it, but nobody looks there without a reason.
- **After a turn is removed by hand, an old message can be sent in the place of another** until Drey is restarted. The messages in memory are found by their position.

## Architecture decisions

- [One conversation core](../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)
- [Chats as notes](../../../09_architecture_decisions/0048-chats-as-vault-notes.md)
