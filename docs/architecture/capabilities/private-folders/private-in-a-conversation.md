# Private content in a conversation

A turn meets something private. What does Drey record, what is closed afterwards, and what is left behind on your computer?

## The idea

On Monday you ask the Assistant, on a trusted model, what `Investors/stores.md` says. It reads the note and answers. On Tuesday you open the same chat, switch to a hosted model and ask for a friendly mail to the players. The mail has nothing to do with the nut stores. But the model gets the whole conversation, and Monday's answer is in it.

So the question on Tuesday is not only "may this model read the folder". It is also "has this conversation read it". In the code the second one is called *bound*. A bound conversation has these limits:

| What | What happens |
|---|---|
| A turn on a connection that is not trusted | refused in one sentence, before a model is called |
| Web search, web pages, foreign tool servers | closed, on a trusted connection too: a search word can carry a text away |
| A plugin's tool that changes something without asking | closed |
| [Pia's memory](../pias-memory.md) | open: the line is kept apart, and only a trusted connection gets it |
| A ticket, a build | closed, because models that are not trusted read these later |
| The title of the chat | your first words. No model is asked for one |
| A change outside private folders, and every move | you are asked first, even if you switched the asking off |
| The draft of your next message | not written to disk |

**A conversation stays bound.** It does not matter that you take the mark off the folder later, or that you delete the turn that read it. The way out is a new conversation. Drey errs on the safe side here: a private file name in a search result binds too.

Three programs hold such conversations: the Assistant, Pia and the Blender panel. Each keeps the record itself. This page follows the Assistant. Crew's own document tells it for Pia, and for Blender it is in [Talking about a scene](../../building-blocks/plugins/blender-bridge/capabilities/conversation.md#private-folders).

## Who takes part

```mermaid
flowchart TB
    CE["ChatEngine<br/>runs a turn"] -->|"may it go on?"| BT["bindTurn<br/>judges files of<br/>earlier turns again"]
    BT --> JR["judgeRead<br/>in the core"]
    CT["callTools<br/>reports a private read"] --> CE
    CE -->|"write it down now"| PR["PrivateReads"]
    PR --> F[("Chat note<br/>readPrivate: true")]
    F -->|"read at the next turn"| CE
    CE -->|"answer of a model<br/>without tools"| CW["confirmWords<br/>asks you before<br/>it lands in a note"]
```

*The record goes in a circle: a read writes it into the chat note, and every later turn starts with it.*

| Component | Decides | Does not decide |
|---|---|---|
| `callTools` | that a plugin's tool which changes things without asking does not run in a bound chat. It also reports that a call let something private through | everything else that this means for the chat |
| `PrivateReads` | that the record is made at once, whether it stands in the file, and that it is held in memory if the file cannot be written | when a read is private |
| `TurnRead` | that the text of this turn goes on only when the record stands | when a read is private |
| `bindTurn` | whether the turn may run, after it judged the files of earlier turns again | whether a folder is private |
| `ChatEngine` | what is closed in a bound chat | whether the connection is trusted. It asks the rules |
| `confirmWords` | whether you are asked before the words of a model without tools become a suggestion or a reply | what the model writes |
| `TargetPrivacy` | whether the draft of a chat may be kept on disk. It asks the owner of the chat | whether the chat is bound |

## The flow

### A turn reads something private

```mermaid
sequenceDiagram
    participant CE as ChatEngine
    participant CT as callTools
    participant M as Trusted model
    participant PR as PrivateReads
    participant F as Chat note
    CE->>CE: earlier turns: bound? files still allowed?
    CE->>CT: start the request
    CT->>M: message and tools
    M->>CT: vault_read Investors/stores.md
    CT-->>CE: this was private
    CE->>PR: record it
    PR->>F: readPrivate: true
    F-->>CE: it is written
    CE-->>CT: the text may go on
    CT-->>M: the note
    M->>CT: web_search
    CT->>CE: may this call go out?
    CE-->>CT: no, the chat is bound
    CE->>F: the answer, marked as private
```

*The lock closes in the middle of the turn, not at its end, and it closes before the model has the text.*

1. **Before anything is sent**, `ChatEngine` looks whether the chat is bound, and `bindTurn` judges the files of earlier turns by the lists of today: those you attached or quoted, and those whose text or name stands in what a tool was given or gave back, those of a repository included (`toolSteps`). Each is judged in the vault the call worked in, which the chat note keeps with the call. A file that is closed now is left out, and the model is told so (`judgeReplay`). A program that keeps its own session, such as Claude Code, does not go on with that session then: the chat is sent again without the file. A file that lies in a private folder now binds the chat, even if it was open when the model got it. For a model that is not trusted, `judgeReplay` asks a second time as for a trusted one, because only that answer tells *private* from *closed*. A list of names is judged by the folders in it. The history of a repository does not say which files its lines speak of, so the chat note keeps their folders with the call. An entry without them is left out while any folder in the repository is closed. A tool Drey does not know, such as one of a server you connected, is left out if it names a file that lies in a closed folder; this alone does not bind the chat, because nobody can say that the tool read the file.
2. **The read is reported at once**, and `callTools` holds the text back until `PrivateReads` has written the record into the chat note. If Drey crashes after this moment, or the model fails, or you press Stop, the record is there.
3. **From the next call on** the web and the other ways out are closed.
4. **The answer is saved** with a mark of its own.

**If the record cannot be written, the model does not get the text.** The tool answers with an error that says so, and the next private read tries to write the record again. If the private text is a file that you attached, nothing of the message is sent. The chat still counts as bound until Drey quits, although no private text has left. Pia works in the same way, also for her journal and for code: Drey waits until Drey Service has written the line (`TurnPrivateRecord`), and without it the text stays in Drey. In the Blender panel, `ThreadBinding` keeps the record.

### The same chat on another connection

```mermaid
sequenceDiagram
    actor Y as You
    participant CE as ChatEngine
    participant F as Chat note
    participant M as Hosted model
    Y->>CE: write me a friendly mail
    CE->>F: has this chat read something private?
    F-->>CE: yes
    CE-->>Y: this chat goes on only with a trusted connection
    Note over M: is never called
```

*Nothing is sent, and nothing is written into the chat.*

A model that a plugin brings is a connection of its own here: each source has its own switch *May read private folders*, off at first, and gets nothing of the provider's trust ([Model connection](../../building-blocks/model-connection/README.md#pluginmodelclient-a-model-a-plugin-brings)).

If Drey cannot get the list of your workspaces at all, a chat that carried files is refused in the same way on a connection that is not trusted. A trusted one goes on, but without tools for notes, code and tasks. If only one workspace is closed because its file cannot be read, the chat goes on, and the files of this workspace are left out. If the [list of workspaces itself is damaged](marks-and-lists.md#the-list-of-workspaces-cannot-be-read), this holds for all files.

### A model that has no tools

Some models only answer with words, for example Claude Code as a provider. Drey then turns the words into a suggestion in the note, or into a reply in a thread. No tool call happens, so no tool can ask you. `confirmWords` does it instead: if the chat is bound and the note lies outside private folders, you see the change first. If you say no, the note stays as it is and the words stay in the chat.

### Pictures and diagrams

An answer may contain a diagram, written as text in the Mermaid language. Such a text can name a web address, and an address can carry what the model has read. So `DiagramFrame` draws it in a page of its own, whose rules allow no connection at all. What comes out is checked again before it is shown. If a diagram wants an address (`drawingLoads`), you see its source and the reason instead. It would be simpler to search the source for addresses, but there are more ways to write one than a list can hold.

An answer shows no images from the web. A note does, also one that a bound conversation has written. You are asked before such a note is written, but nothing points out the address in it.

## What is written where

| Where | What | Who reads it | How long |
|---|---|---|---|
| Chat note | `readPrivate: true` in the header, and a mark on the answer | every later turn | as long as the note |
| Memory of Drey | the record, if the note could not be written. The model did not get the text then | the next turns | until Drey quits |
| Pia's session file | a line, written when she reads something private | her later turns | as long as the file |
| The running Blender | that something private went in | every conversation in the panel | until this Blender ends |
| Memory of the window | the draft of a bound chat | the window | until Drey quits |

The chat note itself quotes what was read, and it does not lie in the private folder. That is why saved chats [count as private](judging-a-read.md#the-idea) too.

More copies stay on your computer, outside your notes: the request log in the settings holds the last 50 requests until Drey quits, and Drey Service keeps the thinking text of Pia's last answers. If a turn runs through an agent program, this program keeps its own record of the session. A text that Drey would not send any more is still in there.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **The record is written when the read happens, and the text waits for it.** | A turn can fail, be stopped or break off in a crash, and the text is in the conversation all the same. | `private-reads.spec.ts` |
| **A bound chat is refused before the provider is called.** | What has been sent does not come back. | `chat-engine-binding.spec.ts`, `chat-engine-leak.spec.ts` |
| **Files of earlier turns are judged by the lists of today.** | You may have marked the folder yesterday. | `chat-engine-binding.spec.ts` |
| **The web is closed from the next call on.** | The model has the text already, in the same turn. | `chat-engine-marks.spec.ts` |
| **A bound chat asks before it writes outside private folders.** | The text would lie open in a note that every model reads. | `write-asks.spec.ts` for tools, `chat-engine-words-only.spec.ts` for words |
| **A diagram of an answer can load nothing.** | Its address could carry the text away. | `transcript-diagram-remote.spec.ts` |
| **Claude Code as a provider starts without tools.** | It would read files that Drey never judged. | `claude-code-cli.spec.ts` |
| **Whoever answers in a conversation keeps the record.** The core does not do it. | A new partner that forgets it can send private text to any model. | nothing |

## Where a change goes

**Another way out of a conversation**, for example a tool that sends mail: refuse it while the chat is bound. In the Assistant this is decided in `ChatEngine`, with the sentences in `conversation-binding.ts`.

**A new partner that answers in conversations:** write down what `callTools` and `judgeRead` report, let `callTools` wait until this has succeeded and fail if it has not, and refuse a bound conversation for a connection that is not trusted. Register who can say whether a chat is bound, or its drafts are not saved.

**Something new that an answer can show:** make sure that it loads nothing, as `DiagramFrame` does.

## Architecture decisions

- [One read point](../../../09_architecture_decisions/0141-one-read-point.md)
- [Private belongs to the connection](../../../09_architecture_decisions/0138-private-is-a-connection-flag.md)
