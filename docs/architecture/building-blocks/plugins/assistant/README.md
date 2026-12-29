# Assistant

The Assistant answers the turns of chats about the owner's notes and decides what each request to a model contains. It is a block of its own because this is one feature that can be switched off. The core runs a conversation and stores it, but has no answer of its own.

This page opens the block *Assistant* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

On screen the Assistant is called **Pia**, or by the name the owner gave her. The folder, the id and the stored keys say `assistant`. Her switch in *Settings > Pia* is the switch of this plugin, and it [holds at once](../../plugin-host/the-life-of-a-plugin.md#switched-off-and-on).

## Context and scope

### Responsibility

**It is responsible for**

- answering a turn as the **responder** (the part of a plugin that gets a question from the conversation core and returns an answer),
- the content and order of the prompt, and which tools go along with a turn,
- whether a conversation may go on with the chosen model connection,
- whether an answer contains a change to the note, and what the chat note records about a turn,
- answers to comments, reviews of concept notes, and its own additions to the chat panel.

**It is not responsible for**

- the chat panel, the input field, the chat list, Stop and the writing of chat notes: the [conversation core](../../conversation-core/README.md),
- reaching a model, cutting a prompt that is too long, and the loop that runs tool calls: the [model connection](../../model-connection/README.md),
- the tools that read and change notes, and whether a change is suggested or asked: the [vault toolset](../../vault-toolset/README.md),
- which folders a model may read: the [read point](../../read-point/README.md),
- storing, showing and accepting suggestions: [comments and suggested changes](../../../capabilities/comments.md),
- tickets and coding agents: Crew. The Assistant cannot create or start a ticket.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `AssistantResponder` | Conversation core | Answer a turn, and add the records of its turns to a chat that is read |
| Privacy answer for a chat (`chatPrivacy`) | Conversation core | Keep the draft of a chat that read Private content off the disk |
| Chat target, composer parts and card renderers | Chat panel | Chats of the Assistant, its `/` prompts, notes behind `@`, the **Web** button, cards |
| Comment reviser and review profiles | Comments of the core | Answer comments, review a concept note |
| Commands `assistant.newNoteChat` and `assistant.appendBuildLine` | Crew | Open a chat on a note, show a build in the open chat |
| Receivers `assistant.open-chat` and `assistant.chat` of notes about an element of a web page | [Browser](../browser/README.md) | A message in the open chat, or a new chat, with the owner's words, the picture and the description. The chat counts as one that read text from others. The first is offered only while a chat is open |
| Default prompts card | Owner | See and open the wording that can be replaced |

**Uses**

| Neighbour | What for |
|---|---|
| [Conversation core](../../conversation-core/README.md) | Turns, Stop, chat notes, titles of new chats |
| [Plugin host](../../plugin-host/README.md) | Model calls with tools, vault access, workspaces, registries |
| [Read point](../../read-point/README.md) | Verdict on each file that a turn carries or replays |
| [Tasks](../tasks/README.md) | The task list behind its task tool |
| `PiaMemory` of the core | What stands in [the memory](../../../capabilities/pias-memory.md), and keeping, replacing and forgetting a line |
| Crew | Pia's **layers** (parts of the instructions: who she is), building, and the sentence for a request about tickets (`editor.workAnswer`) |

A turn starts in one of three ways: a question or order in the chat panel, an answer in a comment thread, or a review of a concept note. All three go through the same `ChatEngine`. The **Build** button of a note does not start a turn: it hands the note to Crew and leaves one line in the open chat, or in a new one, without asking a model.

Without Crew the Assistant uses a short built-in identity. With Crew it puts Pia's layers at the front of its instructions. On a concept note it takes the role of an architect instead, and Pia's layers stay out, except in a review.

## Building block view

![The Assistant has AssistantState, the answers to comments and the panel additions in the window, and AssistantResponder, ChatEngine, bindTurn, buildNotePrompt, its own tools and TurnManifestStore in the main process](parts.svg)

*The window part says what is asked and draws what came back; the main process part runs the turn.*

### `AssistantState`: the chats in the window

`AssistantState` is one conversation of the Assistant as the panel shows it. The conversation itself, with its running turn and Stop, belongs to the core. The Assistant adds what its next message carries: the chips of attached notes, files and pictures (`MessageParts`). `createChatTarget` offers this conversation to the panel, with the chats of the open note, and decides which note a new chat is bound to. `askTurnParts` turns the question and its chips into the parts of a turn. A change to what goes along with a question from the panel starts there.

When an answer brings a whole rewritten note, `AskPreparer` compares it with the open one and puts the difference in as a suggestion.

### `createThreadAnswers` and `createReviewRunner`: comments and reviews

`createThreadAnswers` answers the comments that the owner sends from a thread. `createReviewRunner` runs the review passes that the owner picks on a concept note. Both work in the background, without moving the panel. Each review pass is a new chat, so it knows nothing of earlier talk, and signs its suggestions with the profile's name. A review that has to run differently belongs here.

### `registerComposerSeams` and its neighbours: additions to the panel

These are the parts that the Assistant docks onto the chat panel of the core:

- the **Web** button and the notes behind `@` (`registerComposerSeams`),
- the skills and prompt files in the `/` menu (`skillsSlashSource`),
- the line that names the chats of the open note (`doorStrip`),
- the cards under an answer (`assistantCardRenderers`).

The window also carries out two calls for the main process: `answerBuildCall` starts a build, `answerViewCall` checks a proposed view. A new card or menu entry belongs here.

### `AssistantResponder`: a turn arrives

It takes a turn from the core, turns it into one request (`askOfTurn`) and passes streamed text and tool steps back. It passes Stop to the running model call. A turn from a page that a plugin serves, on a phone for instance, comes from `AwayChats`, which holds the owner's chats for such pages. The engine then has none of Drey's own tools for notes and code, and sends nothing of what these read in earlier turns ([ADR-0215](../../../../09_architecture_decisions/0215-a-page-outside-drey-shows-the-same-chats-with-pia.md)).

### `ChatEngine`: the order of a turn

It owns the order of a turn: check the binding, write the question, choose the tools, build the prompt, call the model, write the answer, then the bookkeeping. It decides which tool groups go along and what a failed turn leaves behind. It lets one turn at a time into a chat. `ChatSessions` keeps the messages as they were sent for the last 24 chats in memory. ([A turn](capabilities/a-turn.md))

### `bindTurn` and its neighbours: private content in a chat

A chat that has read a Private folder is **bound**: only a connection that the owner trusts may continue it. Four parts keep this rule:

- `bindTurn` refuses a turn before anything is written or sent.
- `judgeReplay` judges the files of earlier turns again.
- `PrivateReads` records a private read when it happens.
- `confirmWords` asks the owner before Drey itself writes words of such a chat outside Private.

`ForeignReads` keeps, in the same way, what a chat has read of [text from others](../../../capabilities/text-from-others.md). Such a chat is not bound; its changes are asked.

`chatPrivacy` tells the core whether a chat is bound, so that its draft stays off the disk. A change to the rule of a bound chat belongs here.

### `buildNotePrompt`: the prompt

It puts the prompt together from three sources: `systemLayers` composes the instructions from the tools that really go along, `buildReplayMessages` turns the chat note back into messages, and `buildAskUserMessage` builds the owner's message. `AssistantPromptLayers` puts the owner's and the workspace's wording over three shipped texts. The core's `assemble` decides the order and what is cut. ([The prompt](capabilities/the-prompt.md))

### `createTemplateTools` and its neighbours: the Assistant's own tools

These are the tools that belong to the Assistant and not to the vault toolset: tasks (`runTasksListTool`), templates (`createTemplateTools`), the draft of a skill (`createSkillDraftTool`), a question card (`questionAskOf`), a proposed view (`ViewRelay`), building (`BuildRelay`) and the request about tickets (`crewRequestSpec`). Each decides its own input and answer, except the last: it answers with a sentence that Crew brings, and it is there only with Crew. Those that need the window wait for it through `WindowCalls`. A new ability to work with notes belongs in the vault toolset instead. ([Tools](capabilities/tools.md))

### `TurnManifestStore` and `DocumentSeenStore`: what a turn was made of

`TurnManifestStore` keeps, per turn, what the prompt was made of, the tools and the usage. `DocumentSeenStore` keeps the note as the model saw it, so that the next turn can say what changed. The cost of a hosted turn is reported to the monthly budget. Both records stay in Drey's user data folder, never in the vault.

### `skillsSlashSource` and `TurnSkills`: your skills and prompts

A **skill** is a text that says once how you want a kind of request answered. A **prompt** is a text that you send often. Both lie in the prompts folder, `templates/prompts` unless Settings or the workspace name another, of the workspace's main folder and of the notes folder. The core reads them (`SkillShelf`) and keeps the version of each that you put into use. The skills of a plugin folder you agreed to stand behind them, with the plugin's name. The Assistant asks for them through `ctx.skills` and never reads the files itself ([ADR-0181](../../../../09_architecture_decisions/0181-a-skill-in-use-is-a-copy-only-the-owners-press-makes.md)).

You type `/` at the start of the message box and choose *Reports*: the skill stands on the message as a chip (`SkillChips`), you write only what it is about, and its text goes along. Choose a prompt such as *Autotag*, and its text stands in the box for you to change. Nothing is sent by choosing.

`TurnSkills` also puts one line for each skill in use into the instructions, and the model reads the text of one that fits with `owner_skill_read`. `createSkillDraftTool` makes the draft of a new one ([Tools](capabilities/tools.md#skills)).

```mermaid
sequenceDiagram
    participant Y as You
    participant C as Message box
    participant P as skillsSlashSource
    participant S as SkillShelf (core)
    participant T as TurnSkills
    Y->>C: types /rep
    C->>P: menu for "rep"
    P->>S: list
    S-->>P: names, lines, texts
    P-->>C: the menu
    Y->>C: chooses, writes, sends
    C->>T: the message with the skill's place
    T->>S: the version in use
    S-->>T: its text, private or not, from whom
```

The menu belongs to the conversation core: it also lists the commands that the open chat offers, above the skills, and choosing a command runs it. A source that is slow is added when it answers, and one that fails lists nothing.

When Drey starts and the active vault has no prompts folder yet, the Assistant writes two prompts into it, *Structure note (lossless)* and *Autotag*, and remembers the vault. It does not write them again after you deleted them, and never over your folder. A vault that had a prompts folder of its own is not remembered: if that folder is gone at a later start, the two prompts are written.

The `/` menu inside a note is another one. It belongs to the editor and offers formatting and [templates](../templates/README.md).

## Runtime view

The order of a turn, the failure cases and the prompt are on the capability pages. Two scenarios cross the two processes.

### A model asks to build

```mermaid
sequenceDiagram
    participant M as Model
    participant CE as ChatEngine
    participant PA as answerBuildCall (window)
    participant CR as Crew
    M->>CE: tool call build
    CE->>CE: refuse if the chat is bound
    CE->>PA: note or order
    PA->>CR: hand over
    CR-->>PA: ticket, or why not
    PA-->>CE: outcome
    CE-->>M: result of the call
```

The engine runs in the main process, but only the window can hand a note to Crew. So the call waits for an answer from the window. The same holds for a proposed view. Three things end this wait: the answer, Stop, and a window that starts anew. A window that starts reports itself, and the engine then tells the model that the call got no answer ([A turn](capabilities/a-turn.md#rules-for-changes)).

### Answering comments

```mermaid
sequenceDiagram
    participant C as Comments (core)
    participant R as createThreadAnswers
    participant CE as ChatEngine
    C->>R: threads that wait for an answer
    R->>R: wait for the send before
    R->>CE: one turn in the note's newest chat, or a new one
    CE-->>R: answer, or a rewritten note
    R-->>C: text for the threads
```

The threads of one send are answered in one turn. It reaches this note only and gets no web tools ([Tools](capabilities/tools.md)); the same holds for a review pass. If the chat is bound and the words may not leave it, the thread gets no text and the answer stays in the chat. If the model is switched off, nothing is taken.

The Assistant and Pia in Crew look alike and are built differently ([Conversations](../../../capabilities/conversations.md)). The path from a request to a model, and why Claude Code gets no tools of Drey, is on [Providers](capabilities/providers.md).

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Conversations | Chat notes in the vault, written by the core | The conversations are gone |
| What each turn was made of, the newest 500 per chat | User data folder, `assistant/turn-manifests/` | The *Details* of older answers lose it |
| The note as the last turn saw it | User data folder, `assistant/document-seen/` | The next turn cannot say what the owner changed |
| Messages as sent, last 24 chats | Memory | Built again from the chat note |
| Which vaults got the two example prompts | Plugin settings | A vault without a prompts folder gets them again |

What each turn was made of and the note as the last turn saw it move with their chat when it is renamed or moved in Drey, and go when it is deleted (`ChatSideFiles`).

Besides chats and the changes of tools, the Assistant writes into the vault: two example prompts, once, if the vault has no prompts folder; the line of a build; copies of files attached from outside the vault; and snapshots of unsaved tabs under `.drafts/`.

### Rules

The rules of each flow are on its capability page. These hold for the whole plugin.

| Rule | Why | Held by |
|---|---|---|
| A chat can go on from its note alone; nothing outside the vault may be needed. | Clearing an expendable folder would lose a conversation ([INV-SYS-01](../../../README.md#inv-sys-01-notes-are-plain-files-everything-derived-is-rebuildable)). | `engine.spec.ts` continues a chat from the note, also after a restart |
| Judge every file through the read point before a model gets it; never read a file past the plugin context. | A private note would go to a model that the owner does not trust ([INV-SYS-05](../../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection)). | `chat-engine-leak.spec.ts` for the open note and quotes, `chat-engine-binding.spec.ts` for earlier files and links; *nothing* catches a new way past them |
| Pass every option of a model call on to the core. | A forgotten option disappears without an error. | `sdk-chat-options.spec.ts`; a new option without an entry does not compile there |

## Architecture decisions

**The chat note is the whole conversation.** A model remembers nothing between two questions, so each turn sends the conversation again from the note. A provider with sessions of its own, such as Claude Code, is the exception. Anything kept elsewhere is for speed or display and can be lost. The price is a long chat that is sent in full until the assembler drops old turns. ([ADR-0048](../../../../09_architecture_decisions/0048-chats-as-vault-notes.md))

**The instructions name only the tools that go along.** A model that is told about a tool it does not have promises what it cannot do. The price is that the tools are chosen before the prompt, and a server that refuses tools costs a second call. ([ADR-0071](../../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md))

**The binding is judged before anything is written.** A refused turn leaves no trace and no call. The price is that each responder has to build the binding itself ([chapter 11](../../../README.md#11-risks-and-technical-debt), row 3). ([ADR-0141](../../../../09_architecture_decisions/0141-one-read-point.md))

**Drey's bookkeeping stays out of the vault.** A vault may lie in Git or a synchronised folder, and a record of a turn must not travel with it. The price is that the records do not follow a chat note to another computer, or one that another program moves or renames.

**In a conversation a requested change is written at once.** What the model finds by itself, in a review or on its own, waits as a suggestion ([Tools](capabilities/tools.md#when-you-are-asked)). The price is that the model tells the two apart by your wording. ([ADR-0174](../../../../09_architecture_decisions/0174-a-requested-change-is-written-at-once.md)) `⚠ proposed`

## Risks and technical debt

- The reader is worked out twice: by the engine when the turn starts, and by the core when the call starts. If the owner changes the trust setting in between, the core does not notice that the prompt was made for the other case.
- Each responder protects Private folders itself ([chapter 11](../../../README.md#11-risks-and-technical-debt), row 3).
- `ChatEngine` (about 1,380 lines) and the main entry (about 510) are far over the limit of 300 lines per file.
- A fault of the flow is described on [A turn](capabilities/a-turn.md#what-is-not-good-yet). What the tests of the Claude Code route leave out is on [Providers](capabilities/providers.md#rules-for-changes).
