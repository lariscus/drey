# Comments and suggested changes

Somebody helps you to write a note, and you want to talk about one sentence of it. How do you point at the sentence, how does the other one change it, and how do you keep the last word?

Say you work on `Winter mode.md`, the plan for the winter mode of Nutty Maps, the map for squirrels. You mark the sentence *grey out the nuts under deep snow* and write a comment: "All of them, or only those below one metre?" The Assistant answers in the same place and proposes a better sentence. You see the old and the new wording and accept. Drey follows four ideas here:

- **Point at the place.** A **comment** belongs to a passage. With its replies it is a **thread**, shown on a card beside the text.
- **A proposal is not yet text.** A model that wants to change your note writes a **suggested change**. It counts only when you accept it.
- **The note stays clean.** Both lie in a second file beside the note, the **comment file**. In the note there is no marker and no property.
- **Everybody writes into the same file, one comment at a time.** You, the Assistant, a coding agent and a program on Drey's MCP server can all write at the same time, and nobody overwrites the others.

```mermaid
flowchart LR
    Y["You mark a passage<br/>and write"] --> CF[("Comment file<br/>beside the note")]
    M["A model answers<br/>or proposes"] --> CF
    CF --> C["Cards beside the text,<br/>marks in the text"]
    C --> D["You accept,<br/>reject or reply"]
    D -->|"the decision"| CF
    D -->|"accepted: the new words"| T[("The note, with<br/>the text before kept")]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class Y,D you
```

*A proposal reaches the note only through your click.*

Why a second file? If proposed words stood in the note, the search, the indexes, a git commit and every other program would read them as true, although nobody has approved them. A word processor keeps such changes inside the document and has its own program to read it. A note is plain Markdown that any program may read. The price is that two files belong together, and Drey has to keep them together.

The Assistant signs its comments with the name it has in the window: **Assistant**, the name you gave it in Settings, or the name of the companion while Crew runs, which is Pia. A file can hold several of them. Drey keeps the names you gave it before (`rememberCompanionNames`) and reads all of them as one author (`sameAuthor`), so an old change signed Pia is still the Assistant's own. The name of your account is never one of them: Settings refuse it as a name (`assistantNameProblem`), or your own comments would count as the Assistant's. On these pages *Crew's Pia* is the companion where she writes by a way of her own.

## The parts

| Part | The question | Page |
|---|---|---|
| **The comment file** | What is in it, how do several writers share it, and what happens when the note is moved or deleted? | [The comment file](comments/the-comment-file.md) |
| **The place** | You edit the note. How does a comment stay at its sentence? | [Finding the place again](comments/finding-the-place.md) |
| **Suggested changes** | When does a model propose, when does it write, and what happens when you accept? | [Suggested changes](comments/suggested-changes.md) |
| **Working with a model** | How do your comments reach the Assistant, and how does a review work? | [Answers and reviews](comments/answers-and-reviews.md) |

## What you see

The cards stand in a lane beside the text (`ReviewLane`). One of them is open and stands beside its passage. The others are rows of one line. A settled thread leaves the text and the lane, but you can show it again. If the pane is narrow, the cards stand below their passage in the text.

A suggested change stands in the text itself, old and new together, with its reason and its two buttons ([how](comments/suggested-changes.md#how-a-proposal-looks)). Only one you have talked about keeps its card beside the text, and there the marks follow the setting of the comments button: the new words alone, old and new together, or none. *Hidden* hides everything. **This is only a view.** The file, the search and every other program still have the old text. The source view always shows both wordings.

## Who signs how

| Who writes | Signed as |
|---|---|
| You | the name of your account on this computer |
| The Assistant | the name in force: `Assistant`, with Crew `Pia` |
| A review | the name of its review profile, for example *Architect review* |
| A program on Drey's MCP server | the name of its key; without a key `MCP client` |
| A coding agent of Crew | the name of its persona, otherwise `Crew` |

A name is all that Drey knows about an author. If your account on the laptop has another name, Drey does not take the comments you wrote there for yours, and does not send them to the Assistant as your messages.

## Documents that are no notes

A plugin can draw a document that is no file, for example a plan with a report of what it changes. It can let you comment there as well: the same cards, the same marks, *Comment* on a selection and `Ctrl+Alt+M`. A report has a button at each of its parts.

Three things are different, because such a document belongs to its plugin:

- **The plugin keeps the comments.** No comment file is written.
- **What you have not sent, only you see.** A dot marks it. When it is sent, and what happens then, is up to the plugin. In a note there is no such step for programs: whoever may read the note may read its comments.
- **A program can read, answer and comment, and nothing else.** It has no way to send or to confirm, and it can resolve only what it began itself. Its messages are marked as a program's, whatever it says about itself.

The document belongs to a folder, and whoever may not read that folder does not even learn that the document exists. In the window `CommentLists` puts the cards beside what the plugin draws; for programs `CommentDocumentRegistry` holds the registered documents, and the four comment tools reach them by a name such as `plans://winter-mode`.

## What lies where

| What | Where | Whose |
|---|---|---|
| Comments and suggested changes of `Winter mode.md` | `Winter mode.md.review.yaml`, in the same folder | yours, a plain file |
| Comments whose note is gone, when another note takes its name | `Winter mode.md.review-orphan.yaml` | yours, a plain file |
| Comments that could not be written yet | memory. After a failed try also `session-backups/` in the user data folder | Drey's, gone once they are written |
| Comments on a document of a plugin | wherever the plugin keeps them | the plugin's |
| How changes are shown | the storage of the window | Drey's |

There is no index of comments. The window reads the comment file when a tab shows its note for the first time, keeps it while the tab is open and forgets it when the tab closes. A tool reads the file at each call.

## What you can rely on

- **No open proposal becomes part of your note by saving.** You can go on typing and saving while changes are open.
- **Each place of a suggested change is decided on its own**, and goes in only where its words still stand as they did.
- **The text before an accepted place is kept.** Undo above the note brings it back.
- **A decision is checked against the file.** Drey reads the file again before it accepts. If the proposal is gone by then, nothing is accepted. [Two gaps](comments/suggested-changes.md#when-something-comes-in-between) remain.
- **Two writers at once both keep their comments**, as long as both belong to Drey.
- **What other tools wrote into the file stays**, also fields that Drey does not know.

What you cannot rely on:

- **Comments have no history.** Drey keeps old versions of notes, not of comment files. A deleted thread comes back only from git or a backup.
- **Accepting does not save what you typed.** A tab with unsaved typing takes the new words and stays unsaved. If you close it without saving, they are gone too, but the change still counts as accepted.
- **A comment can move to the wrong place** if its words also stand somewhere else ([why](comments/finding-the-place.md#where-a-comment-can-go-wrong)).
- **A program that does not belong to Drey does not know the lock.** If a sync client writes the comment file in the moment between Drey's reading and writing, its version is replaced.

## Private folders

The comment file lies in the folder of its note and is judged like the note. A model that may not read the note gets its comments neither from the comment tools nor as a file. This also holds for a note on the *Never read* list. If a conversation has read something private, you are asked before one of its comments or proposals is written outside private folders. [Private content in a conversation](private-folders/private-in-a-conversation.md) has the whole rule. You yourself see all comments.

## Where to find it

- [Saving and history](saving.md): how your own typing gets from the tab into the file
- [Tools of the Assistant](../building-blocks/plugins/assistant/capabilities/tools.md) and the [vault toolset](../building-blocks/vault-toolset/README.md): the tools that read and write comments
- [Shell](../building-blocks/shell/README.md) and [vault layer](../building-blocks/vault-layer/README.md): the building blocks that carry this
- [Format of the comment file](../../../specs/frontmatter-schema.md): every field

Decisions: [a plugin's document takes comments](../../09_architecture_decisions/0163-a-plugin-registers-a-document-that-takes-comments.md), [comments in a file beside the note](../../09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md), [a model's changes wait for you](../../09_architecture_decisions/0124-pia-s-changes-are-tracked-changes.md), [one set of tools for notes](../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md).
