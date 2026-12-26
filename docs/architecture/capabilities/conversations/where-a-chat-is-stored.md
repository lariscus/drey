# Where a chat is stored

Last week the Assistant explained to you why ten centimetres of snow are the limit. Where is that now? Can you find it, correct it, delete it, or read it in another program?

## The idea

A chat with the Assistant is a note. It lies in your vault, for example as `chats/2027/03/2027-03-02-how-much-snow.md`. The search finds it, git keeps it, and you can change a wrong word in it. No export is needed, because there is nothing to export from.

This has a consequence that you should know. **The note is the conversation.** What you change in it, the model reads as if it had been said that way. If you cut out a bad answer, the model does not know it any more.

And it brings a difficulty. A chat note has several writers: the Assistant adds turns, a small model call writes a title, you correct a line in its tab, and a sync client brings it from your laptop. So one class, `VaultChatNoteStore`, writes all chat notes. It lets one change after another into each note, and it never writes over a text that it has not read.

Pia's chats are files too, but in the tickets vault, because they belong to the board and not to your notes. Drey Service writes them, so the phone can go on where the desk stopped.

## Who takes part

```mermaid
flowchart TB
    CE["ChatEngine<br/>Assistant"] -->|"question, answer"| ST["VaultChatNoteStore<br/>one change at a time"]
    TI["ConversationTitleService<br/>a name for the chat"] --> ST
    CC["ConversationChats<br/>list, open, cut"] --> ST
    ST -->|"read, change, write<br/>if unchanged"| V["VaultManager"]
    V --> N[("Chat note")]
    YE["You, in the tab<br/>of the note"] --> N
    N -->|"written: read again"| P["BaseModelConversation<br/>the chat on screen"]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class YE you
```

| Component | Decides | Does not decide |
|---|---|---|
| `VaultChatNoteStore` | whether a file is a chat note, where a new one lies, in which order changes go in | what is said |
| `serializeTurn`, `parseChatNote` | how a turn stands in the note, and how it is read again | |
| `ConversationTitleService` | the name after the first exchange | a name that you gave |
| `ConversationChats` | what the window may ask for: the list, one chat, a cut | |
| `BaseModelConversation` | what is on screen, and when it is read again | what is in the note |

## The chat note

- **The place** is the chats folder of the active vault, by year and month. An answer that is still being written when you open another project is stored in the project it began in. The workspace names this folder. Without a name it is `chats`. The name belongs to the workspace and not to this computer, so your laptop looks in the same place. If you change it, existing chats stay where they are and no longer appear in the list.
- **The header** says `kind: chat`, the title, the provider and model that answered last, and the note the chat is about. If a private folder was read, it says `readPrivate: true`, and this never goes away again.
- **Each turn** is a heading with its text: `## User`, or the name of who answered, `## Assistant` or with Crew `## Pia`. One chat may hold both, and older chats do. Another name is read only where the line below the heading repeats it (`turnHeading`), so a heading inside an answer stays text. Attachments are links. On a concept note your question also keeps what earlier work had taught, in the wording the model got (`lessonsToRecord`). It is written again only when it changed. Tool calls with their results and the thinking of the model are in blocks of code, so that any Markdown program shows them.
- **What is not in it:** the text of the attached files and of your note. The chat has only their paths.

A line that `parseChatNote` does not understand is skipped. A file in the chats folder without `kind: chat` is a note of yours. It does not appear in the list, and nothing is ever written into it.

### The life of a chat note

```mermaid
sequenceDiagram
    actor Y as You
    participant E as ChatEngine
    participant S as VaultChatNoteStore
    participant N as Chat note
    participant T as ConversationTitleService
    Y->>E: how much snow is too much?
    E->>S: create, then append the question
    S->>N: new file, named after your first words
    Note over E: the model answers
    E->>S: append the answer
    S->>N: read, add, write if unchanged
    E->>T: first exchange is there
    T->>S: title, only if it is still your first words
    S->>N: title in the header
```

**1. It begins with your first question.** The file name is the date and your first words. If the answer fails or you stop it, the new note goes to the recycle bin again, but only if nobody else has written into it.

**2. Each change is read, made and written in one go.** If somebody has written in between, the store reads again and repeats the change on the new text. After a few rounds it gives up with an error. It never writes over something it has not read.

**3. The title** comes from a small extra call to the active model, while you are already reading. If you have named the chat yourself meanwhile, your name stays. A chat that has read something private keeps your first words, because titles stand in lists that other models may see. Chats with Pia get their title in the same way, also those begun on the phone: their first turn runs in Drey like any other.

**4. *Replay from here* and *Retry* cut the note** at this turn. The store compares first whether the note from there on is still what you see on screen. If not, it cuts nothing and shows you the present state. The session of Claude Code is forgotten with the cut, because it still contains what you removed.

**5. If you have the note open in a tab**, the turns appear there as well, and what you type is [joined](../saving/conflicts.md#chat-notes-and-drafts-joined-without-a-question) with them. A chat note has no versions in the File history. It would get two with each turn.

**The list of chats** is not an index. When it is needed, Drey reads all chat notes of the folder. A file that cannot be read is missing in the list, and the log says so.

### What is kept beside it

Two things about a chat are not for your vault. They lie in `assistant/` in the user data folder, on this computer only.

| What | For what | How long, and what if it is gone |
|---|---|---|
| `TurnManifestStore`: what each turn was made of, which parts were left out, what it used | the details behind the usage line | the newest 500 turns of a chat. Without it, old turns show no details |
| `DocumentSeenStore`: your note as the model saw it last | the next question can say what you have changed since | one text for each chat, replaced after each turn. Without it, the next question simply does not say it |

Both go with the chat when you delete it, or the folder it lies in, in Drey, or when the watcher or git reports the deletion. They move along when you rename or move the chat in Drey, alone or with its folder (`ChatSideFiles`). A rename by another program reaches Drey as a deletion at most, so they do not follow it.

## Pia's chats

They are in `tickets/_meta/chat/<partner>/<topic>/`. A topic is a ticket or `general`. Each workspace counts its tickets from T-0001, so the folder of a ticket can have the mark of its ticket store behind the number, as in `T-0001-3fa9c1d2`. Where the data lives tells when it has one. You go on with a chat about a ticket only in the workspace of that ticket (`chatRefusal`). Each line is an event: your message, her answer, a step, a card and what became of it. `ChatService` in Drey Service is the only writer. If the tickets vault is under git, each write is a commit. Her thinking and the details of a turn stay out of it. The format is described with Crew.

## Blender

There is one thread (`PiaThread`), and it is in memory. It ends with Drey or with *New thread*. Only what each model call was made of and what it used is kept, without the texts, in `blender-bridge/` in the user data folder. **Target:** it is saved as a chat note. **Today:** it is not.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Only `VaultChatNoteStore` writes a chat note**, and only one that says `kind: chat` and lies in the chats folder. | A turn would land in a note of yours. | `vault-chat-note-store.spec.ts` |
| **One change after the other, each on the text as it is now.** | A late title would erase an answer. | `vault-chat-note-store.spec.ts`, `chat-note-store-guarded.spec.ts` |
| **A name you gave is never replaced.** | It is yours. | `title-service.spec.ts` |
| **Cut only what is on screen.** | You would remove a turn that came from your laptop a moment ago and that you have never seen. | `vault-chat-note-store-restart.spec.ts` |
| **Only the plugin of the default partner gets the store.** | Every chat note belongs to this partner. | `plugin-chat-notes.spec.ts` |
| **What the reader does not know is skipped, not refused.** | One line changed by hand would make the chat unreadable. | `chat-note.spec.ts` |

## Where a change goes

**Another thing in a turn:** `ChatNoteTurn`, `serializeTurn` and `parseChatNote` together, and the format specification. Older notes without it must still be readable.

**Something that others may not see:** not into the note. Put it beside `TurnManifestStore`.

**Another partner with chats of its own:** a store for others is planned in the decision below, but no plugin can register one today. The core has only this one.

## Architecture decisions

- [Chats as notes](../../../09_architecture_decisions/0048-chats-as-vault-notes.md)
- [Lessons for the architect and the reviewers](../../../09_architecture_decisions/0166-the-architect-gets-lessons-through-one-named-block.md)
- [One conversation core](../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)
- [One chat per person and topic](../../../09_architecture_decisions/0111-one-chat-per-person-and-topic.md)
