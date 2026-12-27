# Answers and reviews

You have written five comments into your plan. How do they reach the Assistant, where does it answer, and how can you have the whole note looked at by somebody with a different view?

## The idea

**A comment is a note to yourself until you send it.** You read through `Winter mode.md` and write what occurs to you: "too vague", "which depth?", "is this true for fir forests?" If the Assistant answered each of them at once, it would interrupt you, and it would not know the next one. So nothing is sent. When you are done, you press the send button in the bar of the note, and everything goes out together, as one question.

**The answer comes where the question is.** The Assistant writes into each thread and proposes changes at the passages. You do not have to search a long chat for the answer that belongs to a sentence.

**A review is the other direction.** You have no question, you want to know what you have overlooked. You choose one or more **review profiles**, each a description of a point of view, such as *Architect review*. Each one reads the note on its own, without knowing your chats, and leaves its findings as [suggested changes](suggested-changes.md) with a reason.

Writing and reading comments needs no model at all. Sending and reviewing need the Assistant plugin and a model that is switched on.

## Who takes part

```mermaid
flowchart TB
    Y["You: send"] --> CS["CommentsService<br/>collects what is unsent"]
    CS --> CR["CommentRevisers<br/>who answers?"]
    CR --> TA["createThreadAnswers<br/>one send at a time"]
    Z["You: Review"] --> RR["createReviewRunner<br/>one profile after another"]
    RG["ReviewRegistry<br/>profiles"] --> RR
    TA --> CE["ChatEngine<br/>an ordinary turn"]
    RR --> CE
    CE -->|"comment tools,<br/>vault_edit"| F[("Comment file")]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class Y,Z you
```

*Both ways end in an ordinary turn of the Assistant. The comments belong to the core, the answering to the plugin.*

| Component | Decides | Does not decide |
|---|---|---|
| `CommentsService` | which of your messages are unsent, and when they count as sent | who answers them |
| `CommentRevisers` | which plugin answers: the first that has registered | how |
| `createThreadAnswers` | in which chat the send runs, and that only one runs at a time | what is said |
| `createReviewRunner` | that the profiles run one after another, each in a chat of its own | what a profile looks for |
| `ReviewRegistry` | which profiles you can choose | |
| `ChatEngine` | which tools this turn has | |

## Sending comments

```mermaid
sequenceDiagram
    actor Y as You
    participant C as CommentsService
    participant T as createThreadAnswers
    participant M as Model
    participant F as Comment file
    Y->>C: send
    C->>C: unsent messages, rejected changes
    C->>T: these threads
    T->>M: note and threads, in the note's chat
    M->>F: reply in thread 1
    M->>F: propose a change
    M-->>T: done
    T-->>C: done
    C->>F: thread 1: sent
    C-->>Y: thread 2 got no answer
```

**1. What is unsent?** In each open thread, your messages at the end, after the last word of anybody else, unless they were sent before (`unsentIds`). Changes that you rejected since the last answer go along, so that the Assistant does not propose them again.

**2. The turn runs in the newest chat of this note**, or in a new one. The panel does not switch to it. There is no web access. The turn cannot open threads of its own, because it should answer yours.

**3. The model answers with its tools.** It replies in the threads, resolves what is done and proposes changes. A model without tools answers with words only. They go into the first of the threads that was sent. If it sends a rewritten note, the text becomes one suggested change.

**4. Only what got an answer counts as sent.** A thread without an answer says so, and its messages go along with the next send. The rejected changes count as told as soon as the model has answered at all.

While a send runs, the button is **Stop**. After Stop everything unanswered stays unsent, without a complaint. What the model has already written stays. If you send from a second note meanwhile, it waits for the first.

In an ordinary question about the note, the Assistant is told how many threads wait for it (`countThreadsAwaiting`), but not what they say. It can read them with its tools.

## Review

On a concept note you choose the profiles. `createReviewRunner` starts a new chat for each, so a reviewer does not know what you discussed or what the author wanted to hear. It gets the note, the profile and the rules for reviewers, and with Crew also what you wrote on your own page there about texts for you. Who Pia is and what she remembers stays out: the reviewer is somebody else. The findings are signed with the name of the profile. A comment is meant for what only you can decide, or where two reviewers disagree.

A review never writes directly, whatever the write rule says. It cannot answer in the threads of others or resolve them, and it cannot replace their proposals. If one profile fails, the following ones do not run, and the bar of the note says which one it was. **Stop** also ends the rest.

The Assistant brings profiles for the views of a concept. Crew adds more.

## The comment tools

| Tool | What it does | Limit |
|---|---|---|
| `vault_comments` | reads the threads of a note or of a [plugin's document](../comments.md#documents-that-are-no-notes); without a path it lists such documents | only if the model may read the note, or the folder the document belongs to |
| `vault_comment_add` | opens a thread at a quoted passage. A question can bring up to four wordings, each to be taken with one click | the quotation and the passage of each wording must occur exactly once |
| `vault_comment_reply` | replies in a thread | |
| `vault_comment_resolve` | resolves or reopens a thread | see below |

These tools do not change the note, so they also work if the Assistant may not change files. In a note a model may resolve any thread that consists of comments, even one of yours; in a plugin's document only one it began. Its instructions tell it to do this only when the matter is done. An open change waits for you: a model can take back its own, never another. It cannot reopen what you have accepted or rejected.

If a conversation has read something private, you are asked before a comment is written outside private folders. If you say no, the words stay in the chat.

## Which files the model reaches

A send and a review reach this one note only, whatever vaults and repositories the workspace opens to the model otherwise. The tools for tasks, templates and repositories, and Pia's own tools, are left out. If the note lies in a Private folder, the model still needs the right to read it.

## When something fails

| What happens | What remains |
|---|---|
| The model cannot be reached | Your messages are unsent. Each thread says that there was no answer |
| Drey is closed or crashes during a send | Answers already written stay, and what they answer counts as sent. Your messages in the other threads are unsent, and you can send again |
| The note is closed before the send begins | Nothing is sent |
| The answer is written, but a later step of the turn fails | The answer stays, and a message says what failed |

There is no time limit. A model on your own computer may need many minutes for five threads.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Drey sends no comment to a model by itself.** A model that you ask about the note can read its comments with its tools. | A comment may be half a thought, or not meant for anybody. | `comments.service.spec.ts`, `unsent.spec.ts` |
| **A message counts as sent only when its thread has an answer.** | It would never be sent again, and you would wait for ever. | `comments.service.spec.ts` |
| **One send at a time.** | Two turns would write into the same chat and the same threads. | `thread-answer.spec.ts` |
| **A review gets no conversation and writes nothing directly.** | It would repeat what the author thinks, or change the text it should judge. | `review-runner.spec.ts`, `comments.spec.ts` |
| **The core knows no plugin that answers.** | Comments must work without the Assistant. | the registries `CommentRevisers` and `ReviewRegistry` |

## Where a change goes

**A new review profile:** a plugin registers it with `comments.registerReviewProfiles`. A profile is a name and instructions.

**Another partner that answers comments:** `comments.registerReviser`. Today the first one that registered gets every send, so a choice between two would have to be built.

**A narrower reach for a send or a review:** in `ChatEngine`, where the access of the turn is decided. The window already asks for this note only.

## Architecture decisions

- [What a model finds waits for you, what you asked for is written](../../../09_architecture_decisions/0174-a-requested-change-is-written-at-once.md)
- [One place decides who may read](../../../09_architecture_decisions/0141-one-read-point.md)
- [No time limit](../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)
