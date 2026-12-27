# Suggested changes

You ask the Assistant to tidy up your plan. When does it write into the note, when does it only propose, and what exactly happens when you click **Accept**?

## The idea

You ask: "Make the snow rule in `Winter mode.md` more precise." You ordered this change, so the Assistant writes it into the note, and you read the finished text ([below](#a-change-you-asked-for)). You ask instead: "Review the plan." Now it finds things you did not ask it to change. So it does not write. It proposes, and the note stays as it is.

**You decide each place on its own.** The Assistant proposes a new opening and a shorter ending with one call. In the note these are two places, each with its own **Accept** and **Reject**, so you never accept a place you have not looked at. Only what is drawn as one piece shares one click: the changes within one paragraph, one list item or one table row, or the cells of a new column. If it renames *acorn* to *nut* in ten paragraphs, these are ten places, and **Accept all** takes them together. Ten times in one paragraph, it is one place.

**Every proposal says why.** A model that gives no reason is refused and has to try again. (A model without tools cannot give one. Its proposal carries your question instead, and after comments were sent no reason at all.) You decide by the reason, not by comparing words.

**Accepting writes the place, and the text before is kept.** The new words go into the note like a change you asked for, so the same bar above the note takes them back. If your tab has unsaved typing, it takes the words and stays unsaved.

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
        RD --> SS["ProposalsService<br/>places, accept, reject"]
        SS -->|"the place, by the main process"| T["The note, and a step"]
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
| `waitingIn` | which places are one decision, whether the note has a text already, and which proposals say the same | what is written |
| `ProposalsService` | what goes in with one click, and what is recorded | how a place is drawn |
| `ChangeSteps.accept` | that the note still reads as on the screen, and that the text before is kept | which place |
| `SuggestionsService` | the same for a card with a conversation, and for Build | |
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
| a change that brings the same text at the same place, blank lines apart | it stays one. The model is told that it waits already |
| a suggestion that another program wrote | refused as well |

Within one question the model builds on its own proposals: its second edit starts from the text with the first one in it.

### How a proposal looks

It is drawn in the text, with the drawing of [a change you asked for](#a-change-you-asked-for), but the other way round: the old words are the note's own, the new ones are only drawn. A few words are struck with the new ones after them. A passage written anew stands in two boxes, *Now in the note* and *Proposed*. Under it is the reason with the two buttons. This works in a table and in Source mode as well.

The drawing is always the same. Neither the pointer nor a click makes it larger, so the text does not move while you decide. The bar above the note counts what is open and leads from place to place.

A question that the model can put as a choice between wordings stands under its passage, with one button for each answer. A remark without a wording is a comment, and so is a proposal you have talked about: both keep their card beside the text.

### You accept

```mermaid
sequenceDiagram
    actor Y as You
    participant S as ProposalsService
    participant F as Comment file
    participant M as Main process
    Y->>S: Accept this place
    S->>F: read once more
    S->>S: is it still open? does the place stand?
    alt yes
        S->>M: the place, and the text on the screen
        M->>M: does the note read so? keep it as a step
        M-->>Y: the new words are in the note
        S->>F: this place: accepted
    else no
        S-->>Y: the place shows how it stands now
    end
```

**Accept** writes exactly the places of one decision. The rest of the same change goes on waiting: the comment file keeps the decided places as a settled record of their own (`settlePlaces`). A decision stays recorded as accepted even if you undo it, and cannot be reopened.

**The place you click is the place that is decided.** The same words can stand in several places, so a place is known by where it was recorded and by the text around it, not by its words. A second click while the first is being written counts as the same click.

**Nothing goes in twice.** `sameChange` and `standsAlready` compare the texts. If the note has the text by now, at this place, the place says so, and **Accept** only settles it. If two proposals bring the same section at the same place, the first one goes in and both are settled. A second table row, list item or line of code that reads like its neighbour is no repetition: it can be accepted.

**Reject** records the decision. The text is not touched. You can reopen a rejected or superseded change, unless another open change stands at its passage by now.

**Accept all** takes every open place that still fits, in one step. A place that does not fit, or that overlaps another, stays open. **Reject all** rejects every open change that Drey wrote. A suggestion of another program stays.

**Build**, the button on a concept note that hands it to Crew, accepts everything that fits, whoever proposed it, as long as the new words are recorded in Drey's form (`isSuggestion`), and saves before the note is read. It writes into the open tab and keeps no step. The way back is the editor's own undo, or an older [version](../saving/versions.md) of the note. If the note has open changes but no tab, Build refuses, because an accepted change needs a tab.

### When something comes in between

| What happens | What becomes of the change |
|---|---|
| You edit the passage | This place cannot be put in any more, and says so. Only **Reject** is left. The other places of the change still can. Undo your edit, and it is back |
| A coding agent writes other words there | The same |
| The model replaces or takes back a place while you read it, and you accept the old one | That place is not accepted, and Drey says so. What still reads the same goes in |
| The note changes in the very moment you accept | Nothing is written, and Drey says so |
| Somebody changes or removes this very proposal in the last moment, after Drey has read the file, and you accept | The words are already in the note. The decision does not count, and Drey asks you to look again |
| You reject a change whose words or reason are different by now, or that is gone | The rejection does not count, and Drey asks you to look again |
| Writing the decision fails | The words are in the note, and the decision [waits](the-comment-file.md#when-it-cannot-be-written) |
| Drey crashes between the text and the decision | The note has the words. The proposal still waits and says that the note already has its text |
| You close a tab with unsaved typing with *Don't save* | The new words are gone with it, and the change still counts as accepted |

### Diagrams

A diagram is a picture. Nobody can show a proposal inside its source text. So a model writes it at once instead of proposing it, and the **way back** is kept, also when a program on the MCP server changed it. (You are asked first if writing is switched off, which can happen only with a diagram you attached, and if the conversation has read something private.) A draw.io drawing is changed by names ([Vault toolset](../../building-blocks/vault-toolset/README.md)), and `DiagramSketch` shows it as boxes and arrows with the difference in green and pale red, also when the file holds the page packed. `recordDiagramChange` stores the version from before in the diagram's own comment file. If the Assistant writes several times before you decide, the oldest version stays, so there is one card and one way back. If you drew in between, a new record starts with what you drew, so your work is what comes back.

You keep the change, or you restore the old version. Restoring works only while the file is exactly what the Assistant wrote (compared by a hash). If you or somebody else has drawn since, Drey shows both versions side by side, because restoring would erase that work.

The record is written before the diagram, and taken back if the diagram cannot be written. If the record fails, the diagram stays as it is and the model is told. If Drey crashes in between, there is a card for a change that did not happen.

## What a model sees of open changes

| Who reads the note | What it gets |
|---|---|
| A model in Drey, or a program on Drey's MCP server | the text of the open tab, with your unsaved edits and accepted changes, without the open ones |
| A coding agent, or Crew's Pia | the saved file |

The text does not hold the open changes, so the model is told of them. `waitingProposals` puts a short list beside the text when a model reads the note with `vault_read` and when the note goes along with your question: how many wait, for which passage, and the old and the new words, marked as data. The answers of an open question are listed the same way. The list is capped, and it is judged like the comment file itself: who may not read that hears nothing.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **All ways that change text go through `commit`.** | A new tool would write where all others propose. | `suggest.spec.ts`, `comments.spec.ts` for the existing tools. A new tool: *nothing* |
| **Unrelated places are never accepted together.** | You would accept something you have not seen. | `proposed.spec.ts`, `waiting-units.spec.ts` |
| **What is one decision goes in whole or not at all.** | You would have half of a sentence, or a column without its cells. | `proposals.service.spec.ts` |
| **The same text at the same place goes in once.** | You would have the same section twice. | `same-change.spec.ts`, `change-twice.spec.ts`, `waiting-units.spec.ts` |
| **A sentence changed at two spots is one place.** | Half of the old and half of the new sentence would be nonsense. | `sentence-units.spec.ts`, `comments.spec.ts` |
| **Nobody replaces an open change of somebody else.** | A proposal that you have not seen would disappear. | `change-store.spec.ts`: *the file stays byte for byte as it was* |
| **An accepted place is written only into the text you saw, and that text is kept** as a step. Build is the exception: it writes into the open tab. | A change in between would be overwritten, or could not be taken back. | `accept.spec.ts` |
| **A click decides the place it is on, also where others read the same.** | You would reject one place and lose another. | `change-parts.spec.ts`, `proposals.service.spec.ts` |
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
