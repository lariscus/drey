# 0208. Pia's memory belongs to Drey, in two compartments of plain files that agents outside Drey read and write too

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-28 |
| **Decided by** | Owner: one memory with two compartments, both in Drey, and what he says is kept at once. Where the code lies and how both sides write was worked out on that |
| **Supersedes** | none. Decides what [ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md) left open, where her memory lies, and changes [ADR-0118](0118-pia-lives-in-drey-a-thin-companion-core.md) there |
| **Superseded by** | none |

## Context

Pia is part of Drey, but her memory lies in the code of the plugin Crew. Without Crew the Assistant knows nothing of the owner in the next chat. With Crew there are two memories, one about him and one about the project, with a page each, and in a chat hardly anything gets in: each line needed a click, and a correction never replaced the old line.

The files are good as they are: `.drey/pia/` beside the workspaces for what is about him, `.drey/memory/` in a project for what is about it. Crew's agents read and write the second one while they work, some of them in Drey Service while Drey is closed.

## Decision drivers

**Must**

- The entries he has stay as they are, and Crew's agents go on with the same files at the same time.
- What was learned from something *Private* reaches only a model that may read it.
- A text from others cannot put a line into the memory by itself.

**Weighed**, most important first

- The memory works with Drey alone.
- An agent works while Drey is closed.
- One place decides how a line is written, found and replaced.
- Little to build and to keep.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Stays with Crew:** the Assistant asks the plugin | B | **Only Drey writes:** everybody else calls it | C | **Drey's, with shared stores:** a chat calls Drey, an agent outside uses the same code on the files |
|---|:-:|---|:-:|---|:-:|---|
| Works with Drey alone | 1 | No plugin, no memory | **★ 5** | Yes | **★ 5** | Yes |
| Works while Drey is closed | **★ 5** | As today | 1 | Nobody answers | **★ 5** | Straight on the files |
| One place decides | 2 | The chat needs rules of its own | **★ 5** | One writer | 4 | One code, two processes, one lock |
| Little to build | 3 | A way into the plugin | 2 | A service for it | **★ 4** | Two stores and a call |
| **Total** | 11 | | 13 | | **★ 18** | |

**Ruled out:** a database or an index of meanings ([ADR-0072](0072-vault-context-by-text-search.md)); a new format, because it would convert his entries; a model that judges whether a line is worth keeping.

## Decision

Option C.

1. **Two compartments, by what a line is about.** About the owner: `.drey/pia/` in the folder for new workspaces, for every workspace and every profile of Pia. About the project: `.drey/memory/` in its main folder. The formats are unchanged ([specification](../../specs/frontmatter-schema.md)).
2. **The stores are shared code** in `packages/workspace/src/memory`. Each change reads the files again, touches only the ones it means and holds a lock across processes. In a repository a change of the project's memory is one commit of that folder, made once the lock is free.
3. **In Drey one service owns the rest** (`ctx.memory`, SDK 1.270): which compartments a reader has, what travels along, what a search finds, which line a sentence corrects, and Undo. The Assistant, the settings and a plugin go through it. A run outside Drey takes the stores.
4. **His own sentence is kept at once**, word for word, with Undo under the answer. The program compares it with what he typed; case and slips of the pen do not matter. What he pasted, dropped in or took from the `/` menu is not his: the composer sees it and the message says so. A message that does not say it has no words of his. Words that are not his, and any line after a text from others was read in the chat, wait for his click, because such a text could have told the model what to keep.
5. **Replacing and forgetting take his click.** The program finds the old line, the model may name it. A correction is kept beside it, and a card shows both: *Replace* or *Keep both*. Nobody guesses from his words whether the old line still holds, for a line too many does less harm than a lost rule of his. What leaves goes to the archive, and Undo brings it back, unless one of the lines was changed since. On the Memory page he changes and deletes directly. What an agent corrects in the project's memory, and what a plugin keeps back until he says yes (`CompanionLayersProvider.proposed`), stands above it with *Keep* and *Drop*.
6. **Lines about him travel along; of the project only titles**, and a search gives the texts. The model has no limit on searches.
7. **Nothing leaves because it is old.** Use decides which titles travel, and the search finds the rest. An entry leaves when it is replaced, deleted, or among the lowest of more entries than an index holds; his own words never leave to make room.
8. **Private stays private.** A line from a chat that read something private lies in `.drey/pia/private/`, not in an open project, because agents read that folder and it is committed; no file or commit there names it. A line kept because of a private one is private too. A project that is private as a whole keeps its entries itself. Only a model that may read *Private* finds it or hears how many there are, and a chat that gets one is private from then on.
9. **With Pia off** the files stay, and nobody reads them for a chat.

## Consequences

- Drey remembers without a plugin, and there is one page for both compartments.
- Crew can drop its stores, its tools for the chat and its two pages. Until then Drey leaves Crew's memory parts out of a chat, by their names.
- Two processes write the same folder. The lock holds only while both take it under the same name; an older Crew takes its own, so two changes in the same moment could each miss the other in the index. The entries are separate files and are not lost, and the next change writes the index anew.
- What he says word for word is kept as he said it, also with the words around it that say nothing.
- Whether a model notices what is worth keeping remains its judgment. The program can only hold what it hands over.
