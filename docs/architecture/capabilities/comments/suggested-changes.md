# Suggested changes

You ask the Assistant to tidy up your plan. When does it write into the note, when does it only propose, and what exactly happens when you click **Accept**?

## The idea

You ask: "Make the snow rule in `Winter mode.md` more precise." You ordered this change, so the Assistant writes it into the note, and you read the finished text ([below](#a-change-you-asked-for)). You ask instead: "Review the plan." Now it finds things you did not ask it to change. So it does not write. It proposes, and the note stays as it is.

**One proposal is one decision.** The Assistant renames *acorn* to *nut* in ten sentences. That is one suggested change with ten places, one reason and one click. You do not want to decide ten times on the same question.

**Every proposal says why.** A model that gives no reason is refused and has to try again. (A model without tools cannot give one. Its proposal carries your question instead, and after comments were sent no reason at all.) You decide by the reason, not by comparing words.

**Accepting is an edit like your own.** The new words go into your tab, unsaved, and `Ctrl+Z` takes them back. Only your save brings them into the file.

Not every change can wait like this. A new file, a moved one, a picture or a diagram has no text in which a proposal could be shown. Then the **write rule** counts: the setting that says whether models may change files, and whether Drey asks you before each change.

## Who proposes, and who writes

| Who changes an existing Markdown note | What happens |
|---|---|
| The Assistant in a conversation, for what you asked | written directly, and the text before is kept |
| The Assistant in a review, in an answer to a comment, or for something it found by itself | a suggested change |
| Another plugin that lets a model work with Drey's tools for notes | a suggested change, unless it asks for direct writing |
| A model without tools that answers with the rewritten note | a suggested change, also when the note is open in no tab. If it is no saved Markdown note, or its comment file cannot be read, a sentence says so |
| Crew's Pia, who adds a requirement to a concept note after you confirmed her card | a suggested change. Refused where an open change stands |
| A program on Drey's MCP server | written directly. Drey asks you first, unless you switched the asking off |
| A coding agent of Crew | written directly, in the vaults it may write to |
| Text recognition of an image in the note | written directly, after you have seen it |
| You | written directly, not tracked |

A suggested change never opens a question of its own, because accepting it is the answer. The exception is a conversation that [has read something private](../private-folders/private-in-a-conversation.md).

The Assistant writes directly, under the write rule, what cannot be proposed: a new file, a file that is not Markdown, a move, and a tab that was never saved. A deletion is always asked. With writing switched off, it can still propose for the note that goes along with your question, and for a tab that was never saved it asks each time. All other files are closed.

## A change you asked for

The words go into the note at once. Before that, Drey keeps the text as it was. This kept text is a **step**: one for each request and note, however often the model wrote in it. If the text cannot be kept, nothing is written.

| Component | Decides | Does not decide |
|---|---|---|
| `commit` | that the step is kept before the write | which texts belong together |
| `ChangeStepStore` | which writes are one step, how long it stays | what differs |
| `placesBetween` | what differs, from the two texts alone | which text is "before" |
| `ChangesService` | which step you look at, Undo and Done | how a place is drawn |

**The program says what changed, not the model.** The model only delivers text. So the count, the marks and Undo are right even when its answer describes the change wrongly.

**Undo keeps what you typed.** It compares three texts: before, after and now. Where you wrote in the same place, it shows both and you choose. It can take back a request, everything that is still open, or one place. If a line would be lost with that place, its neighbour goes along, or you are asked.

**A step lies in Drey's own data on this computer**, not in the vault. It outlives a restart, follows a note that is renamed in Drey, and goes with **Done**, with an Undo that is saved, when the note is deleted, or after 30 days. Of a note Drey keeps 20 steps. With one more, the two oldest become one, so the first text is never lost. A note that another program deleted keeps its steps until the optional watcher reports it or Drey makes a new note of that name. A tab with unsaved typing takes the change and stays unsaved. A program on Drey's MCP server leaves a step too, but one that cannot be kept does not stop it.

## Who takes part

```mermaid
flowchart TB
    subgraph P["Proposing"]
        CO["commit<br/>propose, ask or write?"] --> SC["suggestChange<br/>demands a reason"]
        SC --> PT["proposeTrackedChanges<br/>cuts the text into places"]
        PT --> WC["writeChange<br/>what about earlier changes?"]
    end
    WC --> F[("Comment file")]
    F --> RD["ReviewDoc<br/>finds the places"]
    subgraph D["Deciding"]
        RD --> SS["SuggestionsService<br/>accept, reject"]
        SS --> T["Tab of the note"]
    end
    SS -->|"the decision"| F
```

*Above in the main process, below in the window. Between them there is only the comment file.*

| Component | Decides | Does not decide |
|---|---|---|
| `commit` | whether a change is proposed, asked for or written | what a proposal looks like |
| `suggestChange` | that there is a reason, and that the model has seen the present text | |
| `proposeTrackedChanges` | where a place begins and ends | which words are better |
| `writeChange` | what happens to earlier open changes at the same passage | whether you accept |
| `ReviewDoc` | whether a change still has its places. For a model without tools it also takes the way of the upper half | |
| `SuggestionsService` | that everything goes in at once, and what is recorded | whether the tab is saved |
| `DiagramChangesService` | the same decisions for a diagram | |

## The flow

### A change is proposed

```mermaid
sequenceDiagram
    participant M as Model
    participant C as commit
    participant S as suggestChange
    participant W as writeChange
    participant F as Comment file
    M->>C: vault_edit: old words, new words, why
    C->>C: write rule, access, private?
    C->>S: this is a note, so propose
    S->>S: is there a reason? is the text still the same?
    S->>S: cut into places
    S->>W: places and reason
    W->>F: under the lock: earlier changes here?
    alt an open change of somebody else
        W-->>M: refused, ask the owner
    else none, or its own
        W->>F: write the change
        W-->>M: waits for the owner
    end
```

**1. `commit` decides the way.** All tools that change text end here. It refuses a file that is not UTF-8, asks if the conversation has read something private, and sends an existing note to `suggestChange`.

**2. The text is cut into places.** `proposeTrackedChanges` compares line by line and then word by word. If a sentence is changed at more than one spot, the whole sentence becomes one place. Otherwise you could get half a sentence of the old and half of the new.

**3. `writeChange` looks at what is open here already:**

| At this passage stands | What happens |
|---|---|
| nothing | the change is added |
| a change of the same author, from an earlier question | the new one replaces it as a whole. The old one is kept as *superseded* among the settled threads, and its reason is put before the new one. Its places that the new change does not touch are no longer proposed |
| a change of the same author, from the same question | the model corrects itself. What it replaces leaves no trace, except that the reason of a change it takes back whole goes into the new one |
| a change of another author | refused. The model is told to ask you |
| a suggestion that another program wrote | refused as well |

Within one question the model builds on its own proposals: its second edit starts from the text with the first one in it. But if it reads the note, it gets the note, not its proposal.

### You accept

```mermaid
sequenceDiagram
    actor Y as You
    participant S as SuggestionsService
    participant F as Comment file
    participant T as Tab
    Y->>S: Accept
    S->>F: read once more
    S->>S: is it still open? does every place stand?
    alt yes
        S->>T: all places in one step
        S->>F: accepted
        T-->>Y: new words, tab not saved
    else no
        S-->>Y: the card shows how it stands now
    end
```

**Accept** puts all places into the tab in one step, and one undo takes them all back. The file on disk is still the old one. The change stays recorded as accepted even if you undo it, and cannot be reopened. The words are in your hands from here on.

**Reject** records the decision. The text is not touched. You can reopen a rejected or superseded change, unless another open change stands at its passage by now.

**Accept all** takes every open change that still fits, in one step. A change that does not fit, or that overlaps another, stays open. **Reject all** rejects every open change that Drey wrote. A suggestion of another program stays.

**Build**, the button on a concept note that hands it to Crew, accepts everything that fits, whoever proposed it, as long as the new words are recorded in Drey's form (`isSuggestion`), and saves before the note is read. If the note has open changes but no tab, Build refuses, because an accepted change needs a tab.

### When something comes in between

| What happens | What becomes of the change |
|---|---|
| You edit the passage | It cannot be placed any more, only **Reject** is left. Undo your edit, and it is back |
| A coding agent writes other words there | The same |
| The model replaces the change while you read it, and you accept the old one | Nothing is accepted. The card changes, without a message |
| The model takes back only some places of a change with several | The change keeps its card. If you had not seen that yet, **Accept** puts nothing into the note: Drey says so, the card shows the new form, and you decide again |
| Somebody changes or removes this very proposal in the last moment, after Drey has read the file, and you accept | The words are already in the tab. The decision does not count, and Drey asks you to look again |
| You reject a change whose words or reason are different by now, or that is gone | The rejection does not count, and Drey asks you to look again |
| Writing the decision fails | The words are in the tab, and the decision [waits](the-comment-file.md#when-it-cannot-be-written) |
| Drey crashes after you accepted | The change counts as accepted, and the text comes back with the [session copy](../saving/restart.md), apart from the last seconds |
| You close the tab with *Don't save* | The new words are gone, and the change still counts as accepted |

### Diagrams

A diagram is a picture. Nobody can show a proposal inside its source text. So the Assistant writes it at once instead of proposing it, and the **way back** is kept. (You are asked first if writing is switched off, which can happen only with a diagram you attached, and if the conversation has read something private.) `recordDiagramChange` stores the version from before in the diagram's own comment file. If the Assistant writes several times before you decide, the oldest version stays, so there is one card and one way back.

You keep the change, or you restore the old version. Restoring works only while the file is exactly what the Assistant wrote (compared by a hash). If you or somebody else has drawn since, Drey shows both versions side by side, because restoring would erase that work.

The diagram is written before its record. If Drey crashes in between, there is no card. If only the record fails, the model is told, and it can tell you.

## What a model sees of open changes

| Who reads the note | What it gets |
|---|---|
| A model in Drey, or a program on Drey's MCP server | the text of the open tab, with your unsaved edits and accepted changes, without the open ones |
| A coding agent, or Crew's Pia | the saved file |

In an ordinary question an open change is visible to a model only through the comment tools. (A send brings along the open changes of its threads.) So a second question may bring the same proposal again, if the model does not look there. It then replaces the first one.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **All ways that change text go through `commit`.** | A new tool would write where all others propose. | `suggest.spec.ts`, `comments.spec.ts` for the existing tools. A new tool: *nothing* |
| **One call is one change, whole or not at all.** | You would have half of a renamed term in the note. | `change-store.spec.ts`, `suggestions.round-trip.spec.ts` |
| **A sentence changed at two spots is one place.** | Half of the old and half of the new sentence would be nonsense. | `sentence-units.spec.ts`, `comments.spec.ts` |
| **Nobody replaces an open change of somebody else.** | A proposal that you have not seen would disappear. | `change-store.spec.ts`: *the file stays byte for byte as it was* |
| **An accepted change goes into the tab, not into the file.** | A save has to stay your decision, with its check for conflicts. | `suggestions.service.spec.ts` |
| **A model settles only its own changes.** | It would accept for you. | `comments.spec.ts` |

## Where a change goes

**A new tool that changes notes:** build it on `commit`, and pass the reason of the model.

**A plugin that wants to propose a text without a model's tools:** `comments.suggest` in the plugin interface. The note must be open, and the answer says whether the change was refused.

**Another file format that cannot show proposals:** add it to `canRecordChange`. Then it gets the way back that diagrams have.

## What is not good yet

- **A model without tools can propose only into an open note.** If the tab is closed meanwhile, its new text is in the chat, but no change appears and nothing says so.

## Architecture decisions

- [What a model finds waits for you, what you asked for is written](../../../09_architecture_decisions/0174-a-requested-change-is-written-at-once.md)
- [One set of tools for notes](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)
- [Comments in a file beside the note](../../../09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md)
