# From Enter to the answer

You press Enter. Before a model sees a single word, Drey has to know who answers, in which chat, and which files may go along. What happens, and what if you press Stop, type on or go to another chat meanwhile?

## The idea

You have `Winter mode.md` open, have marked a sentence and attached `Snow data.md`. You ask: "Do these two fit together?"

**The window names, the main process reads.** The window sends your words and the paths of the two files. It does not send what is in `Snow data.md`. The main process opens the file, looks where it really lies, and asks whether this model may read it. If the window sent the text, a mistake in a plugin would be enough to pass a closed file on under a harmless name. Only one thing can come from the window alone: text that is in no file yet, your unsaved edits. The core takes it from the editor itself, never from a plugin.

**A message belongs to the chat you wrote it in.** An answer can take minutes. You may open another chat meanwhile. So each message carries the chat it was sent in, and everything that follows from it, a queued message or words that come back, goes there and nowhere else.

**What you type while an answer is running waits.** It is not lost and does not interrupt. When the answer is there, it goes out by itself.

## Who takes part

```mermaid
flowchart TB
    subgraph W["Window"]
        CS["ComposerSender<br/>sends, queues, gives back"]
        TV["TurnVaultsService<br/>which vaults?"]
        TS["ConversationTurnsService<br/>where is it answered?"]
        TG["Conversation target<br/>Pia, Blender"]
        CS --> TV
        CS --> TS
        TS -->|"a target"| TG
    end
    subgraph M["Main process"]
        CT["ConversationTurns<br/>one Stop per turn"]
        AG["AttachmentGate<br/>what may go along?"]
        RE["Responder<br/>Assistant"]
        CT --> AG
        CT --> RE
    end
    TS -->|"a responder"| CT
    TS -.->|"check these files"| AG
```

*There are two ways, because there are two kinds of partner. Both pass the same check.*

| Component | Decides | Does not decide |
|---|---|---|
| `ComposerSender` | whether a message goes out now or waits, and where words go that were not taken | who answers |
| `ConversationTurnsService` | whether the turn runs in the window or in the main process. It takes the text of unsaved tabs from the editor | what may be sent |
| `TurnVaultsService` | the vaults of this turn: all of the workspace in front | what is open in them |
| `ConversationTurns` | that Stop reaches the right turn, and whether a plugin may write into this chat | the order of turns in a chat. That is up to the responder |
| `AttachmentGate` | for each file, whether it goes along, and with which text | what the partner makes of it |
| The partner | everything after that: instructions, tools, history, storage | |

## The flow

```mermaid
sequenceDiagram
    actor Y as You
    participant C as ComposerSender
    participant S as ConversationTurnsService
    participant T as ConversationTurns
    participant G as AttachmentGate
    participant R as Responder
    Y->>C: Do these two fit together?
    C->>S: words, note, selection, files
    S->>S: text of unsaved tabs from the editor
    S->>T: turn, with a number of its own
    T->>G: note, files, selection
    G->>G: follow links, ask the read point, read
    G-->>T: these go, those not, with the reason
    T->>R: the turn, and a signal for Stop
    R-->>Y: words and steps, as they come
    R-->>T: result, and the chat it was written to
    T-->>C: result, and what was left out
    C-->>Y: Snow data.md was left out: closed folder
```

**1. What goes along** is shown as **chips** above the input: the open note, the selection, attached files, the web. Plugins can add chips. A file that Drey shows only for reading, for example one from an agent's folder, is never sent by its tab.

**2. The vaults.** A turn may search all vaults of the workspace in front, and the notes folder beside it. It keeps these vaults to its end, also when another project is opened meanwhile. The tools for templates, and Blender's tools for notes, know the active vault only. If the list of vaults cannot be read, the turn opens none, or it ends with that reason.

**3. The check.** `AttachmentGate` follows each link to the real place of a file and judges it there. It leaves out what is gone (the open note goes along even then, with the text of its tab), what lies outside the vault or in a closed folder, files that hold a key or a password, and files that have a second name on the disk (a hard link), because then nobody can say where they lie. What was left out is named with its reason, and the turn goes on without it. A text that goes along in full is cut after 100,000 characters, and the model is told. The open note is not cut, because a change made from half a note would lose the other half. The Assistant takes 84 pictures at most, for a provider takes 100 in one request and its tools may add some.

**4. The partner answers.** Words, thinking and steps appear while they come. The end says in which chat the turn was written.

### On a conversation target

Pia and Blender receive the message in the window. `ConversationTurnsService` asks the main process for the same check and then hands over one text: your words, and the admitted files as a block. The name of the open document is checked too, and so are the names of the chats on it, because a name can already say something private. If the partner says that its model reads files itself (`readsFiles`), a long attached file is only named, with its size, and a short one goes along as text (`ridesAlong`). A file with unsaved changes always keeps its text, because the partner's tools may read the file on the disk. It knows no pictures, so an image is only a path. For Pia, this block may take about a quarter of her model's window. When it was cut, the block says so, names the line at which she can read on, and lists the files that did not go along at all (`boundedContext`).

If the check cannot be made at all, the message goes out without its files, and says so.

The Assistant is shown in the panel through a target as well. But this target takes the turn whole (`sendTurn`) and starts it on the responder.

### The model calls tools

The Assistant, Pia over a model connection and Blender share one loop, `runToolLoop`. (Claude Code runs its own loop, inside its own program.) It works like this: the model asks for a tool, Drey runs it, the result goes back, and the model goes on until it answers. Only tools that were offered for this turn run, one after the other. An error comes back to the model as text, so it can try something else. If a model has worked with tools and then says nothing, it is asked once for its answer. You can limit the rounds of the Assistant in Settings. After the last one it has to answer with what it has, and *Continue* under the answer goes on. Pia has no such limit. Drey only refuses a call that has already brought the same result twice.

## You type on, or press Stop

`ComposerSender` keeps one queue for the chat on screen. (While Pia answers in a chat, Drey Service refuses a second message there, with few exceptions. Because the queue waits, you normally do not notice.) Several messages in it become one, with an empty line between them (`QueuedMessage`).

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Running: Enter
    Running --> Waiting: Enter again
    Waiting --> Waiting: Enter again, added
    Waiting --> Running: answer is there, the queue goes out
    Waiting --> Running: Stop, the queue is back in the input
    Waiting --> Idle: failure, all words are back in the input
    Running --> Idle: answer, Stop or failure
```

*The first Stop only takes back what waits. The second one ends the answer. Escape in the input does the same as Stop.*

A Stop can arrive before its turn has started, because Drey is still checking files. `ConversationTurns` remembers it, and the turn ends before it begins. If the answer was already written when Stop arrived, it counts as sent.

Stop does not undo what a tool has done.

| How it ends | The Assistant | Pia |
|---|---|---|
| Answered | question and answer are in the note, the queue goes out | the same, in her file |
| Failed or stopped | the question is taken out of the note again and is back in the input. If somebody changed the note meanwhile, it stays there | your message stays in the file. The panel shows the reason. Sending the same words again answers the message that stands there |
| Drey ends | the question stays in the note. It is left out of the next prompt as long as nothing follows it | your message stays |
| The answer is written, a later step fails | the answer, and a line with the reason | the same |

## You go to another chat meanwhile

The Assistant stays on its chat while it answers. Opening another one or starting a new one does nothing until the turn is over.

Pia lets you go. Her answer lands in the chat where you asked and does not pull you back. If you typed on before you left, the queue does not go out in the new chat. It becomes the draft of the old one. If you come back while she is still answering, everything is as you left it.

A **new chat** has no name yet when you send its first message. So the panel gives each opening of a chat a number (`Opening`). When the first answer tells under which name the chat was stored, everything that waits moves there: queue, attachments, draft.

## Who may write into a chat

A plugin may start a turn in its own chats and may begin a new one with another partner. In an existing chat of another plugin it may write only if the partner names it as a guest. Otherwise any plugin could put words into your chat with the Assistant.

A turn from the phone is marked by the main process, never by a window. `scopedTurn` then removes everything that comes from the vault. Today no part of Drey sends such a turn through the core, because Pia's messages from the phone take the way through Drey Service, which has a check of its own.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **The main process reads the files. A text that a plugin sends along is dropped.** | A closed file would go out under another name. | `attachment-gate.spec.ts`, `conversation-turns.service.spec.ts` |
| **A path is judged where it really lies.** | A link in an open folder could lead into a closed one. | `attachment-gate-linked.spec.ts`, `attachment-gate-places.spec.ts` |
| **A name is checked like a text.** The open document reaches a partner in the window only after the check. | The title of a private note says something too. | `conversation-turns.service.spec.ts`, `conversation-admit.spec.ts` |
| **What is left out is named.** | You would think the model had read it. | `conversation-turns.spec.ts`; for the files that Pia gets `attached-files.spec.ts` |
| **Words that were not taken come back**, into the input or the draft of their chat. | They would be gone. | `composer-queue.spec.ts`, `queued-message.spec.ts` |
| **A message goes only into the chat it was written in.** | You would tell Pia what was meant for another ticket. | `composer-queue.spec.ts`, `target-send-chat.spec.ts` |
| **Only Stop ends a turn early.** | A good answer of a local model can take many minutes. | Stop: `conversation-turns.spec.ts`. That there is no time limit: *nothing* |
| **The partner lets only one turn at a time into a chat.** | Two answers would be mixed. | The core does not do it. For the Assistant: `chat-engine-turns.spec.ts` |

## Where a change goes

**Another thing that can go along:** a context provider in `ConversationContextService` with a chip in `ComposerChipsService`. If it is the text of a file, let it be an attachment, so that it passes the check.

**Another partner:** register a responder in the main process with `registerResponder`, and its name in the window. Do not build a conversation target any more. It has to do four things itself: one turn at a time in a chat, end when the signal says so, refuse a [bound chat](../private-folders/private-in-a-conversation.md#where-a-change-goes) on the wrong connection, and report its cost.

**Another reason to leave a file out:** in `AttachmentGate`, with a text for the reason.

## What is not good yet

- **Pia's block of files is cut without a word.** Neither she nor you can see it.
- **Two ways for one thing.** As long as Pia and Blender are conversation targets, every rule for a turn exists on both sides.

## Architecture decisions

- [One conversation core](../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)
- [One place decides who may read](../../../09_architecture_decisions/0141-one-read-point.md)
- [One loop for tools](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)
- [No time limit](../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)
