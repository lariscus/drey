# Backlinks

The Backlinks plugin answers which notes link to the open note. It keeps the wiki links of all notes and shows each line that leads here in a panel. It is a block of its own because the core keeps no index of the other direction: it follows a link from the text to its target, and searches the notes for links only when one is renamed.

This page opens the block *Backlinks* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the index of the wiki links and embeds of all notes of the open workspace,
- working out which of them lead to one note, also from other vaults,
- the Backlinks panel.

**It is not responsible for**

- the rules for where a link leads: the core, which applies them on a click ([Links between notes](../../../capabilities/links.md#backlinks)),
- rewriting links when a note is renamed: the core,
- recognising and drawing links in the editor: the core.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Panel in a dock | Owner | See and open the lines that link to the open note |

The panel keeps the id `backlinks`. Backlinks registers nothing that another plugin or a model could ask.

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin host](../../plugin-host/README.md) | Registration and the calls between the two parts |
| [Vault layer](../../vault-layer/README.md) | Reading rounds, save and change notices |
| [Shell](../../shell/README.md) | The open note, and opening a note at a line |
| Link rules of the core | Where a written target leads |

## Building block view

![Backlinks consists of the panel in the window, and of collectBacklinks, BacklinkIndex and extractLinkTargets in the main process](parts.svg)

*The plugin owns the index and the panel; the rules for where a link leads belong to the core.*

### The Backlinks panel

The panel follows the focused note of a vault and shows one row for each link to it, with the note, the heading above the link and the line (`BacklinkRow`). A click opens that line, in another vault if the row comes from there. It asks again when the focus or the open tabs change, and when the main process part says that the index changed. It keeps no rows beyond the ones it shows.

### `collectBacklinks`: which links lead here

This function answers one question: which links lead to this note now? It takes the current list of notes and applies the core's rule, `resolveLinkTarget`, to each link, so that a row and a click in the text follow the same rules. A link of a note to itself is left out. `collectFallbackBacklinks` adds the other vaults. A link from there counts if that vault looks in this one too (`linkReach`: the owner allows it, or they are the open project and the notes folder), its target is not found at home, and this note is the first match in the other vaults. The active vault is asked first, then the others in the order of the registry.

### `BacklinkIndex`: the links of all notes

`BacklinkIndex` holds for each note its links as they are written, one index per vault of the open workspace. It does not hold where they lead. It reads templates too, unlike Search and Tasks, but no drafts, no files that are no notes and nothing that [git ignores](../../../capabilities/search.md#what-git-ignores). It is filled and kept current with the same shared code as their indexes ([The section index](../../../capabilities/search/the-section-index.md)).

### `extractLinkTargets`: the links of one note

This function takes the text of one note and returns its wiki links and embeds with target, line, heading and the text of the line, cut after 160 characters. Links in the frontmatter, in code (fenced, indented or inline) and in comments are skipped. It uses the core's one rule for where a link stands (`linkSyntaxOf`). Counting another kind of link belongs here, together with the rule that finds its target.

## Runtime view

The panel and the index change on their own. Two things can then go wrong: an answer that comes too late, and a question that comes too early.

```mermaid
sequenceDiagram
    participant P as Backlinks panel
    participant Q as Backlinks,<br/>main process part
    participant I as BacklinkIndex
    P->>Q: question 1: note A
    P->>Q: question 2: note B
    Q-->>P: rows of note A
    P->>P: a newer question is open, drop them
    Q->>I: first round done?
    I-->>Q: not yet
    Q-->>P: rows so far, still being built
    I-->>Q: round finished
    Q-->>P: links updated
    P->>Q: question 3: note B
    Q-->>P: all rows
```

The panel numbers its questions and drops the answer to an older one. Right after the start the index is not complete, and the answer says so; the panel then shows "being built" above the rows it has. If no round has been started for a vault yet, the question starts one. If a question fails, the panel shows the message in place of the rows, and the next question clears it. If a vault, a folder or a note could not be read, for example because the drive is gone, the answer names it (`unreadNames`). The panel then says that it could not be read, not that nobody links here. Links that were read there earlier are still listed.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| The links | The text of the notes | Lost only with the notes |
| Link index | Memory of the main process | Built again from the notes after each start |
| Shown rows | Memory of the window | Asked again |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Do not store in the index where a link leads. | A new or renamed note would make entries wrong although no note changed. | *nothing* |
| Take the link rules only from the core. | A row must name the note that a click opens. | `backlinks.spec.ts` for the results; *nothing* compares them with a click |
| Say "being built" until the first round is done, and tell the panel when it is. | An empty list reads as "nobody links here". | `first-round.spec.ts` for the main process part; *nothing* for the panel |
| Name a vault, folder or note that could not be read. | The missing links would look like none. | `first-round.spec.ts` for the main process part, for a whole vault; `shown-indexes.spec.ts` for the names |
| Keep no index for a vault outside the open workspace. | The panel would show notes that do not belong there. | `other-workspace.spec.ts` |
| Drop an answer when a newer question is open. | Wrong rows would stand under the right note. | *nothing* |
| Keep the panel id `backlinks`. | The layout of the core names it. | *nothing* |
| Ask the read point before a model gets rows of this index ([INV-SYS-05](../../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection)). | The rows quote lines of all notes, also of Private folders. No model gets them today. | *nothing* |

A model that should ask for backlinks needs a provider like the ones of Search and Tasks, with a gate around it, not the channel of the panel.

## Architecture decisions

**The index keeps links as written, and their targets are worked out at each question.** A rename, a move or a new note changes the answer without reading any note again. A link to a note that does not exist yet appears as soon as that note is created, because the main process reports a new note before its first save. The price is that each question goes through all links of the vault and of each vault that may look in others.

**The query uses the core's link rules.** Panel and click then follow the same rules. They can still differ when a `.mdx` or `.markdown` note has the same name (see Risks and debts). The price is that the index works only for the links those rules know. ([ADR-0046](../../../../09_architecture_decisions/0046-wikilinks.md))

**Links from other vaults follow the owner's opt-in of the source vault.** A vault that may not look elsewhere adds no row to another vault. The price is that the query needs the indexes of several vaults. ([ADR-0051](../../../../09_architecture_decisions/0051-multi-vault-registry.md))

**The message "links updated" carries no data.** The panel asks again, and the main process part decides what the answer is. The price is one question after each save anywhere.

## Risks and technical debt

- "Being built" covers only the note's own vault and the vaults that may look elsewhere. While a vault earlier in the search order is still being read, a link from elsewhere can be listed here although it leads there. The answer corrects itself after the round.
- The index knows neither the notes that git ignores nor their names, but a click still opens one when no other note has the name. Such a note has no backlinks: its panel stays empty and does not say why.
- The index holds only `.md` notes, but a click also finds `.mdx` and `.markdown` notes. If two notes have the same name, the panel can list a link at the `.md` note although a click opens the other.
- Only wiki links and embeds in saved `.md` notes count; Markdown links do not. Code is recognised by a simpler rule than in the editor ([Links between notes](../../../capabilities/links.md#backlinks)).
- The line text of every link of every vault is held in memory, which limits how much a row can show.
