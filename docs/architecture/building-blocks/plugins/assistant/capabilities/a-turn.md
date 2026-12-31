# A turn: from question to answer

You press Enter, and some time later an answer is there. What happens in between? And if the connection breaks, you press Stop or Drey is closed, what is left?

One question with its answer is called a **turn**.

## The idea

You have `winter-mode.md` open and ask: "Which questions are still open?"

**The window says what is meant, the main process reads it.** The window sends your words and the names of the files that belong to them. The core opens these files itself and checks for each one whether this model may see it. Only text that is not in a file yet comes from the window: your unsaved changes and the passage you selected.

**Your question is written into the chat note first.** Only then is the model asked. If the computer loses power, the question is still in the note.

**The model answers, often in several rounds.** It asks for a tool, gets the result, asks for the next one. When it has nothing left to ask, its text is the answer.

**The answer is written, and then the turn counts.** Everything after that is bookkeeping. If the bookkeeping fails, you still have your answer, with a line beside it that says what went wrong.

**A turn that fails leaves no trace in the chat.** The question is taken out again and goes back into the input field. So the chat note holds only complete pairs, and the next question does not carry the remains of a failure along.

## Who takes part

```mermaid
flowchart TB
    subgraph CORE["Conversation core"]
        CT["ConversationTurns<br/>starts and stops"]
        AG["AttachmentGate<br/>checks the files"]
        CN["VaultChatNoteStore<br/>writes the chat"]
    end
    subgraph AS["Assistant"]
        RE["AssistantResponder<br/>unpacks the question"]
        CE["ChatEngine<br/>runs the turn"]
        BI["bindTurn<br/>may this chat go on?"]
        PR["buildNotePrompt<br/>puts the prompt together"]
    end
    CX["Plugin context<br/>asks the model, runs tools"]
    CT --> AG
    CT --> RE --> CE
    CE --> BI
    CE --> CN
    CE --> PR
    CE --> CX
```

*The core brings the question in and stores the chat. ChatEngine is the one place that knows the order of a turn.*

| Component | Decides | Does not decide |
|---|---|---|
| `ConversationTurns` | who answers, and that Stop reaches the right turn | what the answer needs |
| `AttachmentGate` | which attached files go along, and reads their text | which tools the model gets |
| `AssistantResponder` | whether the question is complete and comes from this desk | the order of the work |
| `ChatEngine` | the order, the tools of this turn, what the chat note says | how a model is reached |
| `bindTurn` | whether this chat may go on with this model | which folders are private |
| `buildNotePrompt` | what the prompt consists of ([The prompt](the-prompt.md)) | what is cut when it is too long |
| `VaultChatNoteStore` | how a turn stands in the chat note, and whether it can be taken out again | what is written |
| Plugin context (`buildLlmContext`) | which tools really run, and through which connection | what is asked |

## The flow

```mermaid
sequenceDiagram
    actor You
    participant CT as ConversationTurns
    participant CE as ChatEngine
    participant CN as VaultChatNoteStore
    participant CX as Plugin context
    participant M as Model
    You->>CT: Which questions are still open?
    CT->>CT: check and read the files
    CT->>CE: question with its files
    CE->>CE: may this chat go on?
    CE->>CN: write the question
    CE->>CE: choose tools, build the prompt
    CE->>CX: prompt and tools
    CX->>M: ask
    M-->>CX: search the notes for winter
    CX->>CX: check access, run the search
    CX->>M: here is what was found
    M-->>CX: answer, word by word
    CX-->>CE: answer and list of tool calls
    CE->>CN: write the answer
    CE-->>You: three questions are open
```

*The good case. You see each tool call and each word while they happen.*

**1. The core checks what goes along.** `AttachmentGate` opens each file, follows links to where the file really is, and asks whether this connection may read it. A refused file is left out, and the panel names it with the reason.

**2. `AssistantResponder` takes the question over.** It refuses a question from another device, because every turn of the Assistant reads and writes notes of your desk.

**3. `ChatEngine` lets one turn at a time into a chat.** A second one for the same chat waits. This can happen: you ask something in the panel while an answer in a comment of the same note is still being written. Turns in different chats do not wait for each other. A new chat is held from the moment its note exists, so an answer in a comment waits for the first answer, too.

**4. `bindTurn` asks whether this chat may go on.** A chat that has read something private is *bound*: only a connection you trust may see it, because the whole conversation is sent each time ([A conversation that has read Private](../../../../capabilities/private-folders.md#a-conversation-that-has-read-private)). Files of earlier turns are judged again (`judgeReplay`), as they are today. You may have moved one into a private folder since. If the answer is no, the turn ends here. Nothing is written, and the model is not called.

**5. The question is written into the chat note**, a new one if the chat begins with it. The note gets your words, the selected passage and the paths of the files, not their text. If the turn already carries something private, the note is marked right after that. `PrivateReads` writes this mark, also later in the turn, when a tool reads something private.

**6. `ChatEngine` chooses the tools and builds the prompt.** What the model is offered depends on the model, on Settings and on how you started the turn ([Tools](tools.md)). The prompt is built from exactly this choice. For Claude Code, which keeps the conversation itself, only the instructions and the new message are sent, if its session is still complete ([Providers](providers.md#claude-code)).

**7. The model is asked.** The plugin context runs the rounds. If the provider says that it does not accept tools, the Assistant asks a second time without them, with instructions that no longer mention any. It remembers this for the connection and model that refused last, until Drey is restarted.

**8. The engine reads the answer.** Usually it is just text. A model without tools may have returned the whole note in changed form. The window then turns it into a suggestion ([Providers](providers.md#how-a-model-without-tools-changes-a-note)). If the answer talks about your tasks, the matching ones are attached, so that you see them as a list you can tick.

**9. The answer is written**, with the tool calls and their results, the model, the time and the usage. From here on the turn stands.

**10. The rest follows.** What the turn was made of is recorded, and, if the model saw your note, its text, so that the next turn can say what you changed. What you typed while the answer was being written counts as your change too. A new chat gets a better title from a small extra call, while you are already reading.

### The profile of a turn

You can keep several **profiles** of the Assistant: a name, a model, an effort, instructions and rights. `ChatEngine.profileOf` names the one a turn runs with: what the window showed when you sent the message, else what the chat note keeps, else the default one. The note keeps the default one too, so that another profile you make the default later does not answer a chat it was not picked for. A comment, a review and an errand always take the default one. On a page outside Drey, `AwayProfiles` names the profiles and the one of the chat, and your pick goes along with the message.

Before the turn begins, `TurnProfiles` in the core puts this profile in force for everything the turn does. Whoever asks for the settings within the turn gets the model and the rights of the profile, whoever asks outside gets those of the default one. The model stays the same until the turn has ended. The rights are looked up again at every call: a right you take away stops the tools of a running answer that rest on it and no others, and one you give counts from the next message on.

A profile that was deleted, or whose model cannot be reached, answers nothing and says why. No other one steps in: another profile might be allowed more, and another model might be at another provider. A model you picked for a chat is kept with its provider and address for the same reason. A profile the settings file holds damaged gets the least rights, and stays in the file as it is until you change it.

### When something fails

```mermaid
sequenceDiagram
    participant CE as ChatEngine
    participant CN as VaultChatNoteStore
    participant CX as Plugin context
    participant P as Panel
    CE->>CN: write the question
    CE->>CX: prompt and tools
    CX-->>CE: failed, or stopped by you
    CE->>CN: take the question out again
    alt nobody changed the note meanwhile
        CN-->>CE: done
    else the note was changed
        CN-->>CE: left as it is
    end
    CE-->>P: the reason
    P->>P: words back into the input field
```

*A question is taken out only if the note still looks as the engine left it. A change you made by hand is never cut away.*

| What happens | What you see | What remains |
|---|---|---|
| The model cannot be reached, refuses, or returns nothing | The reason. Your words are back in the input field. | The chat as before |
| You press Stop | The same, without an error | What a tool has already done stays done |
| The model used tools but then said nothing | A fixed line that says so | The turn, with its tool calls. A file may have changed, so the trace must not vanish. |
| The answer reaches the output limit of the model, or fills its context window | The answer, and a line under it that says it was cut off, and by which of the two. Only Anthropic's interface and Claude Code report a full window | The turn, with a mark that it was cut |
| The answer is written, then the bookkeeping fails | The answer, and a line with the reason | The turn |
| Drey is closed or crashes in the middle | The question stands in the chat without an answer | It is left out of the next prompt as long as nothing follows it |
| Claude Code cannot continue its conversation, whatever the reason | Nothing. The Assistant asks once more and sends the whole chat. If that fails too, it is a failed turn. | The turn |

There is no time limit. A model on your own computer may need many minutes for a good answer, so only you decide when it is enough.

If the very first question of a chat fails or you stop it, the new chat note goes to the recycle bin again. It stays only if somebody else has written into it meanwhile. Then just the question is taken out.

## What is written where

| Where | What | Read by |
|---|---|---|
| Chat note in the vault | questions, answers, tool calls, the model's thinking, the mark that something private was read | you, the next turn |
| The same note, in its header | title, the provider and the model that answered last, and the session of Claude Code | the next turn |
| `assistant/turn-manifests/` in the user data folder (`TurnManifestStore`) | what the prompt was made of, which tools were offered and called, the usage | the answer's *Details*; the cost also goes to the monthly budget |
| `assistant/document-seen/` in the same folder (`DocumentSeenStore`) | your note as the model saw it | the next turn, to say what you changed |
| Memory (`ChatSessions`) | the messages as they were sent, for the last 24 chats | the next turn. An unchanged beginning lets the provider reuse its work, which is faster and cheaper. |

After a restart, everything in memory is gone, and the next turn is built from the chat note alone. [What survives what](../../../../capabilities/conversations.md#what-survives-what) shows this for all partners.

The two files under `assistant/` move with the chat when it is renamed or moved in Drey, and go when it is deleted (`ChatSideFiles`): each is named from the vault and the chat's own path, so nothing else is touched. After a chat was cut back, the kept note is not compared with, because the turn that saw it is gone.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Judge the chat before you write or send anything.** | A bound chat would go to a model that must not see it. | `chat-engine-binding.spec.ts`: no call, and the note is unchanged |
| **Judge the files of earlier turns again, for this turn's connection.** | A file that has become private since would be sent once more. | `chat-engine-binding.spec.ts`, also for links and for folders set to Deny |
| **If the access lists cannot be read, take every file as private.** A connection you do not trust gets none. No connection gets tools for notes, code or tasks. | An unreadable list would count as "everything is open". | `chat-engine-binding.spec.ts` for earlier files, `chat-engine-leak.spec.ts` for the open note and the tools |
| **Mark the chat as soon as something private is read, and let the text wait for the mark.** If the note cannot take it, the model does not get the text. | If the turn then fails or Drey crashes, the chat would be open although the text was already used. | `private-reads.spec.ts` |
| **A failed or stopped turn takes its question out again**, and only if nothing else was written. | The model would read half a turn as part of the conversation, or your edit would be lost. | `engine.spec.ts` and `chat-engine-after-write.spec.ts` for taking it out. The cut itself is in the core's chat note store. |
| **Once the answer is written, nothing may turn the turn into a failure.** Later steps go through `afterWrite`. | You would get your question back although the answer is in the note, and send it twice. | `chat-engine-after-write.spec.ts` |
| **One turn at a time in a chat.** | Two answers would be mixed, and the wrong question could be cut out. | `engine.spec.ts`; `chat-engine-turns.spec.ts` for a chat that is just being started |
| **A new chat is removed only if its note is still exactly what the store wrote.** | Somebody else's words in the note would be lost. | `chat-engine-turns.spec.ts` |
| **Every wait ends with Stop.** A call to the window goes through `WindowCalls`, which also ends it when the window starts anew. | The turn would hang, and every later question in this chat would wait behind it. | `window-calls.spec.ts`, `chat-engine-turns.spec.ts` for `propose_view`, `owner-questions.spec.ts` for a permission |

## Where a change goes

**Something new that goes along with a question** (say, the weather for the winter mode): the window part adds it in `askTurnParts`, `askOfTurn` reads it on the other side, and `buildAskUserMessage` puts it into the message. If it is the text of a file, let `AttachmentGate` read it instead.

**A new step after the answer:** add it to the list for `afterWrite`. Do not throw from anywhere behind the write.

**A new way to start a turn**, such as a button in the editor: build the same question as `createThreadAnswers` does for an answer in a comment, and send it through the same door. Then decide which tools it may use. That is the `action` in `ChatEngine`, which today is a question, a reply or a review.

## What is not good yet

- **A cut chat can remember the wrong message.** The messages in memory are found by their position. If you remove a turn by hand, the old text may be sent in the place of another until Drey is restarted.

## Architecture decisions

- [Chats as notes](../../../../../09_architecture_decisions/0048-chats-as-vault-notes.md)
- [One conversation core](../../../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)
- [No time limit](../../../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)
- [One place decides who may read](../../../../../09_architecture_decisions/0141-one-read-point.md)
