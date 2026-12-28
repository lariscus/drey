# Conversation core

The conversation core owns every conversation between the owner and a model: how a message is typed, what may go with it, who answers it, how the answer is shown and where a chat note is stored. A plugin only answers. Without this block each plugin that answers would need its own input box, its own check on attached files, its own Stop and its own chat files, and each would do them differently.

This page opens the block *Conversation core* of [Drey](../../README.md#5-building-block-view).

## Context and scope

### Responsibility

A **turn** is one message of the owner and the answer to it. A **responder** is the part of a plugin that answers a turn; in the main process it implements `ResponderImpl`. A **conversation target** (`ConversationTarget`) is the older plugin interface for the same job: it runs in the window and receives the message itself.

**It is responsible for**

- the conversation panel: list of chats, transcript and composer (the input area);
- running a turn on the right responder, and stopping it;
- deciding in the main process which attached files, open note and selection may reach a responder;
- the chat-note format and the one store that reads and writes chat notes;
- the title of a chat after its first exchange;
- the shared parts that a responder builds its answer with: `assemble`, which puts the prompt together, and `ConversationTools`, the registry of tool groups.

**It is not responsible for**

- what goes to the model, which tools a turn gets and what is remembered: the responder decides, for example the [Assistant](../plugins/assistant/README.md);
- reaching a model and running its tool calls: the [model connection](../model-connection/README.md);
- the rules of who may read a folder: the [read point](../read-point/README.md) ([Private folders](../../capabilities/private-folders.md));
- writing files: the vault layer;
- Pia's chat files and agent runs: Crew.

The flow from Enter to the stored answer, drafts, restarts and the differences between chat partners are described in [Conversations](../../capabilities/conversations.md).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Responder registration (`registerResponder`) | Plugins, in the main process and in the window | Say who answers a turn, and under which name and model menu |
| Turn channels over the bridge (`ConversationIpc`) | The window | Start a turn, stop it, receive the streamed answer |
| `ChatNoteStore` | The Assistant's responder, `ConversationTitleService`, the window through `ConversationChats` | Create, read, extend and cut chat notes |
| Docking points of the composer | Plugins | Add chips, `/` entries, context, cards and strips; a strip can hear the answer on screen; one plugin can take over the microphone and dictate into the message field, and hold a conversation there: listen, send, hear whether the chat rests, works or waits |
| `createTranscript` | The core's panel, and plugins that show a run or an old chat | Draw a list of generic entries |
| `registerToolGroup` | Plugins; model calls and the MCP server take the groups | Offer a set of tools once |
| `assemble` | Responders, and Crew's engine for Pia | Build the messages of a request within a token budget |

**Uses**

| Neighbour | What for |
|---|---|
| Read point | Which attached files the connection of this turn may receive |
| Vault layer | Read attached files, read and write chat notes |
| Model connection | The one call that writes a title |
| Plugin host | Give each plugin its registration points and remove them with the plugin |
| Shell | The dock that holds the panel, and the editor's unsaved text and selection |

## Building block view

![The conversation core: five parts in the window above the types of a turn, and below them ConversationTurns, AttachmentGate, ConversationTitleService, ConversationTools, VaultChatNoteStore and assemble](parts.svg)

*The two upper rows run in the window, the types of a turn are shared by both processes, and the rows below them run in the main process (`assemble` is plain shared code).*

### `mountComposer`: the panel and its input

`activateConversationHost` registers the one conversation panel with the shell. It holds the chat list, the transcript of the chat on screen and the input area, the **composer**, which `mountComposer` builds. Two classes in it hold state. `ComposerSender` sends a message, and queues one that is sent while an answer is running. `DraftKeeper` keeps one draft per conversation, and keeps a draft off the disk when the chat has read a Private folder.

The panel talks to every chat partner as a conversation target; the Assistant registers such a target too and passes the whole turn on to its responder. A change to how the panel looks or behaves for all partners belongs here.

### `ModelConversations`: the open chats

`ModelConversations` creates one `BaseModelConversation` for each conversation over chat notes. This object holds what the chat needs on screen: `OpenNote` has the note and its stored turns, `TurnStream` the running answer, and `ChatMessages` turns both into messages for the panel. It also carries the buttons Retry and replay.

An open chat reads a note again when a turn was written into it or when it was cut elsewhere. The plugin of the default responder opens these conversations; today that is the Assistant.

### `ConversationTurnsService`: a turn leaves the window

`ConversationTurnsService` is the window's one way to start a turn. It decides where the turn runs: on a conversation target in the window, or on a responder in the main process. It takes the text of unsaved tabs from the editor itself, so a plugin cannot put its own text on an attachment. For a turn on a target it first asks the main process which attachments are admitted.

### `ComposerRegistryService` and its neighbours: the docking points

Plugins add to a conversation through small registries, one for each kind of thing:

| Registry | What a plugin adds |
|---|---|
| `ConversationContextService` | Context providers |
| `ComposerChipsService` | Chips above the input, sources for `@` |
| `ComposerRegistryService` | Sources for `/` |
| `CardRenderersService` | Renderers for cards in the transcript |
| `ConversationPartsService` | Strips above the input or in its tool row, parts of the input area, and the recognition a plugin dictates with |

A context provider delivers a block of reference text for a turn, such as the open note or the selection. Chips, sources and card renderers carry the plugin's name as a prefix, and a chip appears only in conversations its plugin owns. Only the conversation panel reads these registries, through calls that no plugin gets (`ConversationPanelApi`). A registration that a plugin should be able to make belongs here.

### `createTranscript`: messages on screen

`createTranscript` draws a list of generic entries: user message, answer, thinking, tool step, card, notice. It knows no chat note, ticket or persona, so the Assistant's chat, Pia's chat and a coding agent's run look alike. It keeps unchanged entries in place while an answer streams, and it follows new output only while the reader is at the bottom. It builds model text as nodes, not as HTML. A diagram in an answer is inserted as the drawing that the diagram library made from it, inside a frame of its own (`DiagramFrame`).

### `TurnRequest`, `TurnSink` and `TurnResult`: the types of a turn

Both processes agree on a set of shared types: `TurnRequest` is what is asked, `TurnSink` takes the pieces of the answer, `TurnResult` is what came out, and `ResponderImpl` is the half of a responder that runs in the main process. `responderOfTarget` makes an older conversation target look like a responder, so that the panel handles both alike.

Beside the types stands the rule for a turn from a phone or a browser, a **remote turn** (`scopedTurn`): such a turn loses everything read from the vault. It comes from a page that a plugin serves, through `ctx.chats` ([ADR-0215](../../../09_architecture_decisions/0215-a-page-outside-drey-shows-the-same-chats-with-pia.md)); `OwnerChatsDoor` passes it on to the plugin that holds the owner's chats, the Assistant. A result is data, never an exception, and names the chat it was written into. A new field of a turn starts here.

### `ConversationTurns`: turns in the main process

`ConversationTurns` keeps the responders that plugins registered and one abort signal per running turn. It refuses a turn from a plugin into another plugin's existing chat unless the responder names that plugin as a guest. It remembers a Stop that arrives before its turn starts. It does not queue turns of one chat; that is up to the responder.

`ConversationChats` stands beside it and serves the chats themselves to the window: the list, one note, and cutting a note for a restart. It also asks the responder of a chat for its annotations, but waits for them only for ten seconds.

### `AttachmentGate`: what may ride a turn

`AttachmentGate` decides which files, images, open note and selections of a turn may reach a responder. It judges a path where the file really lies, following links, and applies the list of secret files and the read point's rights for the connection of this turn. It reads the file itself and drops text the window sent, except the editor's text of an open tab. What it refuses is named with a reason, and the turn goes on without it.

### `ConversationTitleService`: the name of a chat

A responder hands `ConversationTitleService` the first exchange of a chat, and it asks the active model for a short title and writes it through the chat's store. It writes only while the title is still the first words of the question, so a title the owner set stays. A chat that read a Private folder gets no model-written title, because titles show up in lists. It books the cost of the call and never fails a turn.

### `ConversationTools`: tool groups

A plugin registers a named group of tools once in `ConversationTools`. A model call takes the groups it names, and a group marked for it also appears on the MCP server. A group that changes things is offered only when the call may write without asking. A plugin's own tool for one call does not need this registry.

### `VaultChatNoteStore`: chats as notes

`VaultChatNoteStore` owns the chat notes: Markdown files marked `kind: chat` in the chats folder of the active vault. A turn stays with the vault it began in (`TurnProject`), also when another project is opened while it runs. One instance queues all writes to a note, so a title and a new turn cannot overwrite each other. It refuses ids outside the chats folder and notes without the mark. It also records for good that a chat has read a Private folder. The format has pure functions of its own: `parseChatNote` reads a note, `serializeTurn` writes a turn.

`createChatNoteStore` builds the one store over the vault layer. `chatNotesFor` decides which plugin gets it: only that of the default responder.

### `assemble`: a prompt within a budget

`assemble` is one pure function: layers of text and a token budget in, messages and a record of what was dropped out. When the prompt is too large it drops the oldest turns first and then the layers that carry a drop rank. A caller that names the tools whose answers can be fetched again gets old results shortened before that (`shortResults`). It never drops who the model is or the owner's words. The responder decides the layers; a change to the drop order belongs here.

## Runtime view

### A message to the Assistant, across the processes

```mermaid
sequenceDiagram
    participant P as mountComposer
    participant A as Assistant (window)
    participant O as BaseModelConversation
    participant S as ConversationTurnsService
    participant T as ConversationTurns
    participant G as AttachmentGate
    participant R as Assistant (responder)
    participant C as VaultChatNoteStore
    P->>A: whole turn (words, chips, files)
    A->>O: ask
    O->>S: start turn
    S->>T: turn with editor text of open tabs
    T->>G: admit note, selection, files
    G-->>T: admitted, and refused with reasons
    T->>R: turn and abort signal
    R->>C: append the question
    R-->>P: answer pieces and tool steps
    R->>C: append the answer
    R-->>T: result with the chat id
    T-->>O: result and refused files
    O->>C: read the note again
```

The order matters for two reasons. `AttachmentGate` runs before the responder, so a responder never sees a file that was refused. The result then says whether the turn was written: with a chat id, the message counts as sent, even if a later step failed or Stop came late. Without a chat id the words go back into the input.

Streamed pieces go through `ConversationTurnsService` to the open chat, which the diagram shortens to one arrow. A responder that throws does not break the window: `ConversationTurns` turns it into an error result.

### A turn on a conversation target

```mermaid
sequenceDiagram
    participant P as mountComposer
    participant S as ConversationTurnsService
    participant G as AttachmentGate
    participant Tg as Conversation target (plugin, window)
    P->>S: turn
    S->>G: over the bridge: admit files and selections
    G-->>S: admitted, refused, read Private or not
    S->>Tg: words and admitted text only
    Tg-->>S: thread with the answer
    S-->>P: result
```

Pia and the Blender bridge are conversation targets today. Their turn runs in the window, so `ConversationTurns` does not take part and the rules of the main process are applied a second time: the guest check in `ConversationTurnsService`, the attachment check over the bridge. If the check fails, the turn says that the files were not checked. The target's own plugin tells the gate whether its connection may read Private folders; without that answer it may not.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Chat notes with turns, title and the Private mark | Chats folder of the vault | As long as the file; no local version to recover an overwritten one |
| Registered responders, tool groups and docking points | Memory of each process | Rebuilt when plugins start |
| Running turns and early Stops | Memory of the main process | Lost on quit; the Assistant's question stays in the note without an answer |
| Drafts | Window memory, and the window's local storage for chats that have read nothing Private | Some cases are memory only ([Drafts](../../capabilities/conversations/drafts.md#what-is-not-kept)) |
| Queued message and attached files in the composer | Window memory | Lost with the window |
| State of the open chats and the running answer | Window memory | Read again from the chat note |

The block stores no model settings and no access lists. It asks for them when a turn needs them.

### Rules

| Rule | Why | Held by |
|---|---|---|
| Only the main process marks a turn remote; a window's turn never is | A remote turn must not read the vault | [conversation-turns.spec.ts](../../../../electron/conversation/conversation-turns.spec.ts) |
| A responder gets only attachments the gate admitted, with text the main process read or the editor held | Closed and secret files must not ride a turn ([INV-SYS-05](../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection)) | [attachment-gate.spec.ts](../../../../electron/conversation/attachment-gate.spec.ts) |
| A plugin does not write into another plugin's existing chat unless the responder names it | A chat belongs to who answers it | [conversation-turns.spec.ts](../../../../electron/conversation/conversation-turns.spec.ts) |
| Only the default responder's plugin gets the chat-note store | Every chat note belongs to that responder | [plugin-chat-notes.spec.ts](../../../../electron/conversation/plugin-chat-notes.spec.ts) |
| The store writes only `kind: chat` notes inside the chats folder | An owner's note must never receive a turn | [vault-chat-note-store.spec.ts](../../../../shared/conversation/vault-store/vault-chat-note-store.spec.ts) |
| Writes to one chat note run one after another | A late title must not undo a turn | [vault-chat-note-store.spec.ts](../../../../shared/conversation/vault-store/vault-chat-note-store.spec.ts) |
| Only Stop ends a running turn early; no time limit | A local model can take many minutes | `no-time-limit.spec.ts`, `chat-no-time-limit.spec.ts` |
| Model text is built as nodes, not as HTML (a drawn diagram is the exception) | An answer can carry markup from a note or a web page | [transcript.spec.ts](../../../../src/app/transcript/transcript.spec.ts) |

## Architecture decisions

**The core owns the conversation and plugins answer.** Every conversation feature, such as Stop, titles or attachments, is built once. The cost is a wider SDK and, until all partners have a responder, a second path through the older conversation target ([ADR-0133](../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)).

**A turn runs where its responder lives.** A responder answers in the main process, next to files and models, and gets one abort signal. A conversation target answers in the window. The cost is that turn rules exist on both sides ([ADR-0133](../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)).

**The main process decides what rides a turn and reads the files itself.** The window only names files, so it cannot send the text of a closed file under an open name. The cost is one more check before every turn. The unsaved text of a tab is taken from the editor, and the main process cannot verify that it belongs to the path (the rule is [ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md)).

**Conversations over the core's store are Markdown notes.** The owner can read, search and keep them like any note, and other programs can open them. The cost is that the file may change under the store, which then retries a write a few times and fails rather than overwrite; no local versions are kept of chat notes ([ADR-0048](../../../09_architecture_decisions/0048-chats-as-vault-notes.md)).

**The transcript draws generic entries and nothing else.** A plugin turns its own data into entries, so one look and one code path serve all partners. The cost is that a new kind of block needs a new entry kind in the SDK or a block the plugin draws itself ([ADR-0110](../../../09_architecture_decisions/0110-the-chat-transcript-is-a-base-component.md)).

**One assembler, layers per responder.** The same layers and budget give the same prompt, and the unchanged beginning stays at the front, where providers can cache it. The cost is that the token count is an estimate and is taken once, before the tool loop adds its results; the loop watches those itself ([ADR-0133](../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)).

## Risks and technical debt

- Only the Assistant has a responder. Pia and Blender are conversation targets, so the panel and its turn handling still carry a large amount of code for targets (about a third of the panel's code is in files named after targets).
- [ADR-0133](../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md) lists a seam (a kind of thing a plugin can register) for stores. The SDK has no such registration: the core has one store, the chat notes, and Pia's chats are not behind it.
- The core does not guarantee one turn at a time per chat. The Assistant queues turns of one chat note in its own engine, and the composer holds back a second message. A new responder must queue for itself.
- The refusal that binds a conversation after it read a Private folder is in each responder, not in the core ([chapter 11](../../README.md#11-risks-and-technical-debt), row 3).
- The core books the cost of title calls only. Usage and cost of a turn are reported by the responder, so a new responder that forgets this is missing from the month budget.
- The cut is not clean at two places. `assemble` also serves Blender and Crew's engine outside this block, and the tool groups also serve plugin model calls and the MCP server.
- `AttachmentGate` is one large class with rules added case by case. It is well tested, but a change needs care.
