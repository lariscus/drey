# Drafts

You are in the middle of a sentence to the Assistant when you want to look something up in another chat. You come back, and the sentence is still there. You close Drey, and the next morning it is there again. When is it not?

## The idea

**Each chat has a draft of its own.** What you have typed stays with the chat you typed it in. That sounds obvious, but there is only one input field. So `DraftStore` keeps the texts, and the field shows the one that belongs to the chat on screen.

**A draft also lies on the disk, so that it survives a restart.** It lies in the storage of the window, not in your vault, because it is not said yet.

**Except when the chat has read something private.** You may quote from the answer while you type. Then private text would lie on the disk in a place where nobody expects it. So such a draft stays in memory. The window cannot know by itself what a chat has read. It asks, and writes nothing until it has an answer.

In saving, *draft* also means something else: an untitled tab that Drey has put into `.drafts/`. This page is about the input field only.

## Who takes part

```mermaid
flowchart LR
    C["Input field"] --> D["DraftStore<br/>one text per chat"]
    D --> K["DraftKeeper<br/>may it lie on disk?"]
    K -->|"has this chat read<br/>something private?"| P["TargetPrivacy<br/>asks the partner"]
    K -->|"only if not"| L[("Storage of<br/>the window")]
    W["DraftWatch<br/>turns, new chats"] --> D
```

| Component | Decides | Does not decide |
|---|---|---|
| `DraftStore` | which text belongs to which chat | whether it is written |
| `DraftKeeper` | whether a draft may lie on the disk | whether the chat is private |
| `DraftWatch` | when a turn begins and ends, and when a new chat gets its name | |
| `TargetPrivacy` | who is asked about a chat: the plugin that owns it | |

## The flow

```mermaid
sequenceDiagram
    participant C as Input field
    participant D as DraftStore
    participant K as DraftKeeper
    participant P as TargetPrivacy
    participant L as Storage
    C->>D: and what about spr
    D->>K: this draft has changed
    K->>P: has the chat read something private?
    alt no
        P-->>K: open
        K->>L: write
    else yes
        P-->>K: private
        K->>L: remove what lies there
    else nobody can say
        P-->>K: unknown
        K->>K: write nothing, leave what is there
    end
```

*The answer is remembered until something happens in the chat. Then it is asked again.*

**1. While a turn is running, nothing is written.** The turn may be reading something private at this moment. When it is over, `DraftKeeper` asks again.

**2. A new chat has no name yet.** Its draft is kept under the partner, what the chat is about, and a number. As it has not read anything, its draft is written at once. When the first answer gives it a name, the draft moves there.

**3. A new chat that you never sent** has no entry in any list. So its draft would be on the disk, and nobody would find it. The next new chat with the same partner on the same subject takes it over. If there are several, they come one below the other.

**4. When you send, the draft is gone.** If the message is not taken, the words come back, see [From Enter to the answer](from-enter-to-the-answer.md#you-type-on-or-press-stop).

**5. If a chat is deleted**, its draft from an earlier start goes too. What you have typed since this start stays in memory.

## What is not kept

A restart loses these:

| What | Why |
|---|---|
| The draft of a chat that has read something private | It should not lie on the disk |
| What you typed while an answer was running, if Drey ends during the answer | Nobody knows yet what the answer reads. An older text of this draft may still be there |
| New words in a chat for which its plugin gives no answer, for example because it is still starting | It could be private. What was on the disk stays there |
| The draft of a new chat after its first message failed, or was sent and led to no chat | Nobody can say what that turn has read |
| A draft of more than 20,000 characters | The storage of the window is small. The older text on the disk is removed, so that nothing outdated comes back |
| Attached files and queued messages | They were never part of the draft |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **No answer means: do not write.** | A private quotation on the disk cannot be taken back. | `draft-keeper.spec.ts` |
| **Never leave an older text on the disk when the newer one could not be written.** | You would get back a sentence that you had already thrown away. The exceptions are the times when Drey writes nothing on purpose. | `drafts.spec.ts` |
| **Each chat is an entry of its own.** | A draft that is too long would take all others with it. | `drafts.spec.ts` |
| **The owner of a chat says whether it is private.** A partner that does not register for this has no drafts on the disk. | The core does not know what a partner has read. | `target-privacy.spec.ts` |

## Where a change goes

**A partner whose drafts should survive a restart:** its plugin answers for its chats in the main process (`TargetPrivacy.register`, offered through the plugin interface).

**Attached files in the draft:** `ComposerSender` keeps them for each chat, in memory. If they are stored, their paths may tell something about a private folder. So they need the same question.

## Architecture decisions

- [One place decides who may read](../../../09_architecture_decisions/0141-one-read-point.md)
- [One conversation core](../../../09_architecture_decisions/0133-one-conversation-core-in-the-base.md)
