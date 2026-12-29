# Pia's memory

You tell the Assistant once that you never work on Fridays. Next week, in another chat, it should know. And when the acceptance moves from the 15th to the 29th, the old date must not come back.

## The idea

The memory is a few plain files with two compartments: what is about you, for all workspaces, and what is about one project. You say `the acceptance is on 29 January now`. The new line is kept at once, and a card under the answer shows *Old* and *New*. You press *Replace*, and from then on only the new line holds.

```mermaid
flowchart LR
    Y["Your sentence"] --> D["MemoryDesk<br/>is it yours?"]
    D -->|"yes"| M["PiaMemory<br/>is there a line about the same?"]
    D -->|"no, or after foreign text"| C["Card"]
    M -->|"there is: Replace or Keep both"| C
    C -->|"your click"| M
    M --> O[("About you<br/>.drey/pia/")]
    M --> P[("About the project<br/>.drey/memory/")]
    A["Crew's agents"] --> P
    O & P --> L["The next chat"]
```

*The model hands over a sentence. The program decides whether it is kept at once.*

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `TypedWords` in the composer | what of a message you typed or dictated, and what you pasted, dropped in or took from the `/` menu | what follows from it |
| `MemoryDesk` in the Assistant | whether a line is kept at once or waits on a card, and what the row under the answer says | where the line goes |
| `PiaMemory` in `electron/memory/` (`ctx.memory`) | what travels along, what a search finds, which line a sentence may correct, and how a change is taken back | whose words they are |
| `MemoryPlaces` | which folders a reader has, and which of them are private or closed | what stands in them |
| `OwnerMemory`, `ProjectMemory` in `packages/workspace` | how the files are read and written, by you, by Pia and by agents, and what an agent may change | who may read them |
| `MemoryCommits` | that a change of a project's memory in a repository is one commit of that folder, that the commits of Drey and Drey Service take turns, and that no save waits for a hook | when there is a change |
| `OwnerTicks` | whether you ticked the reviewer or the tester on this very line. What you change, delete or bring back takes the tick along; a file changed by anybody else has none | the other roles, which need no proof |
| `MemoryCards` | what a click on *Undo* or on a card does, from the chat note | anything the window says |
| `MemoryPage` | what the settings show: all lines, also those no model may have, and what waits for your word, here or in a plugin | |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Kept at once is only a sentence you typed in this chat, and only while the chat read no text from others.** Pasted text is not yours, nor is a message nobody saw being written. | A web page or a pasted mail could tell the model what to remember about you, and every later chat would follow it. | `memory-chat.spec.ts`, `typed-words.spec.ts` |
| **In a chat a line is replaced or forgotten only by your click.** The program finds the old line, and the card shows it. | What a sentence means is a guess, and a line too many does less harm than a lost rule of yours. | `memory-chat.spec.ts` |
| **A line kept because of a private one is private itself.** `PiaMemory.keep` passes the mark on, for every caller. | It says something about the private one. | `memory-chat.spec.ts` |
| **Without your click an agent changes only what an agent wrote.** `merge`, `setRoles` and `putAway` of `ProjectMemory` ask for the word: `pressed` or `agent`. A line you wrote or confirmed, or one for a reviewer or a tester, is refused. So is one you brought back, and one that is part of a correction that waits for you. A correction of such a line stands beside it and names it, until you decide. | A nightly tidying could rewrite your own rule, and whoever is judged could write to the judge. | `agent-entries.spec.ts` |
| **Undo does nothing when one of its lines was changed since.** | It would bring back a line that no longer holds. | `pia-memory.spec.ts` |
| **A line from a private chat never lies in the folder of an open project.** It goes to `.drey/pia/private/`, and no open file or commit names it. A project that is private as a whole keeps its entries itself. | Agents read the project's memory, and it is committed. | `memory-chat.spec.ts`, `pia-memory.spec.ts` |
| **A chat that is given a private line is private from then on**, before the model reads it. | The next question could carry the line to a model that may not have it. | `memory-chat.spec.ts` |
| **Each change reads the files anew, under a lock across processes.** | An agent writes the same folder in the same minute. | `stores.spec.ts` for changes made in between, `owner-ticks.spec.ts` and `memory-commits.process.spec.ts` for two programs at once |
| **A file that would lose something is not rewritten.** | The entries are yours, and some are written by hand. | `stores.spec.ts` |
| **Nothing leaves because of its age.** | A rule that is seldom needed is still a rule. Use decides only which titles travel along. | `memory-dream.spec.ts` |

## Where a change goes

**What the model is told about the memory:** `memory-tools.ts` in the Assistant. **When a sentence counts as yours:** `packages/workspace/src/memory/own-words/`. **Which old line a sentence corrects:** `memory-match.ts` beside it. **What you typed:** `typed-words.ts` in the composer, `own-words-turn.ts` in the Assistant. **The files:** the stores there, and with them the [format](../../../specs/frontmatter-schema.md).

## Architecture decisions

- [The memory belongs to Drey, as shared files](../../09_architecture_decisions/0208-the-memory-belongs-to-drey.md)
