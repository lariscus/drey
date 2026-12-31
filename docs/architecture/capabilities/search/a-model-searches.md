# A model searches

**Decision:** a model searches with a tool, `vault_search`, that opens the notes on every call and returns lines with their numbers. Only a filter by tag asks an index. What the model may see is checked for each file, before anything of it goes into the answer.

This page belongs to [Search](../search.md), which explains the indexes and the owner's searches.

## Introduction and goals

**Problem it solves:** you ask the Assistant: "Which fenders do I need?" The model does not know your notes. It has to find the place, read it and answer from it. It also cannot look at a screen: whatever the answer of the tool leaves out does not exist for the model.

- **A hit can be followed.** The model gets the path and the line, and can go on reading from there.
- **The model can narrow the search** to a folder or a single note.
- **What is missing is named.** The answer mentions a closed folder, a vault or folder that could not be read and a list that was cut off.
- **Nothing closed leaks,** not even through a file name.

## Context and scope

| Who searches | Where the tool runs | Unsaved text | Filter by tag |
|---|---|---|---|
| Assistant | Main process | Yes | Yes |
| A program on Drey's MCP server | Main process | Yes | Yes |
| Workers of Crew | Drey Service | No | No |

**Drey Service** is Drey's background process, and the workers of Crew get their note tools there. It knows neither the open tabs nor the indexes, and it builds none. Crew's part in it also lists the notes with its own code: it skips folders named `tickets` and the chats folder, but not the folders with `_` at the top of a vault, and it searches a vault inside another one twice. What git ignores it leaves out by the same class as Drey (`GitIgnoredPaths`, see [What git ignores](../search.md#what-git-ignores)). **Target:** workers can filter by tag. **Today:** the tool does not offer them the filter.

Two further tools search. `tasks_list` reads the task index; the workers do not have it. `repo_grep` searches a code repository through git and is described with the [vault toolset](../../building-blocks/vault-toolset/README.md).

## Solution strategy

- **Read the files, keep nothing.** Between two calls nothing is remembered. So the answer is never old, and it works in a process without an index.
- **One tool for all.** `VaultTools` serves every caller. Callers differ only in the options they pass.
- **Drey does not search ahead.** No hits are added to a question on their own. The model decides whether and what it searches.
- **Bounded, and honest about it.** A search has limits, and the answer says when one was reached.

## Building block view

```mermaid
classDiagram
    direction TB
    class VaultTools {
        list(options)
        call(name, args, options)
    }
    class ToolScope {
        many(vault)
        isReleased(vault, path)
        readRefusal(vault, path)
    }
    class ReadPoint {
        access(mayReadPrivate)
        mcpCallOptions()
    }
    class OpenDocsBridge {
        dirty()
    }
    class ToolVault {
        <<interface>>
        searchableNotes(vault)
        readFile(path, vault)
    }
    class SectionSearchProvider {
        <<interface>>
        whenIndexed(scope)
        unread(scope)
        search(query, scope)
    }
    VaultTools --> ToolScope : which vaults, which files?
    ToolScope ..> ReadPoint : uses its lists
    VaultTools --> OpenDocsBridge : unsaved texts
    VaultTools --> ToolVault : lists and reads
    VaultTools --> SectionSearchProvider : only with tags
```

*An arrow means "calls". The dashed arrow means that the caller gets the lists from `ReadPoint` and passes them along. In Drey Service the same rules answer, through `ServicePartNotes`, over the lists that Drey has sent.*

#### `VaultTools`: the tools of a model

`VaultTools` lists the tools and runs a call. The search itself is the function `vaultSearch`. It checks the arguments and decides between words and tags. `searchByWords` opens the notes, `searchByTags` asks the index, and both write the answer as text.

#### `SearchGaps`: what the answer could not cover

`SearchGaps` collects during one word search what it had to leave out: vaults and notes that could not be read, notes that were too long, notes beyond the limit. At the end it turns this into lines of the answer. The function `openGaps` stands before it and before the tag search. It lets only those unread places count that the caller may know of.

#### `ToolScope`: what this one call may touch

A `ToolScope` exists for one call. It works out which vaults are meant, and answers for each path whether the caller may read it. The search asks it three times: for the list of files, before a file is opened, because a file can be a link that leads elsewhere, and before a hit is shown, because the way to the file may have changed while it was read.

#### `ReadPoint`: the owner's lists

`ReadPoint` knows which folders the owner has marked as *Private* or *Deny*, which files are on the list *Never read*, and whether the model connection may read private folders. It does not know about searching. [Private folders](../private-folders.md) explains the rules.

#### `OpenDocsBridge`: the unsaved text

The tabs live in the window, the tool in the main process. `OpenDocsBridge` asks the window for all texts that are not saved. If the window does not answer within five seconds, the search goes on with the files.

#### `ToolVault`: where the files come from

This interface hides the process. In the main process the vault layer stands behind it, in Drey Service `DiskToolVault`, which reads the disk. `searchableNotes` gives the notes without what git ignores, and the folders that could not be read.

## Runtime view

### Searching for words

The model calls `vault_search` with `{"query": "new fenders"}`.

```mermaid
sequenceDiagram
    participant M as Model
    participant T as VaultTools
    participant S as ToolScope
    participant O as OpenDocsBridge
    participant V as ToolVault
    M->>T: vault_search("new fenders")
    T->>S: which vaults?
    T->>O: which texts are not saved?
    loop each vault
        T->>V: list the notes, without what git ignores
        T->>S: leave out what is closed
        loop each note
            T->>S: may it be read?
            alt it has unsaved text
                T->>T: take the text of the tab
            else
                T->>V: read the file
            end
            T->>T: findLines
            T->>S: if there are hits: may it still be read?
        end
    end
    T-->>M: lines with numbers, and what was left out
```

The answer names the note and the heading, `boats/Trip.md` and *Rigging #todo*, and below them each line with its number:

```text
4: - [ ] Order new fenders 📅 2027-03-01
```

If the model names one single file in `path`, this file is searched even if git ignores it or if it is no note.

Sections that hold a word only in another form (`Rechnung` for `Rechnungen`) wait until the last note is searched. They follow under "Other forms of the words:", as far as the limit has room.

The search stops as soon as it has enough lines. The model can then read on with `vault_read` from line 4, or search again with other words.

### Searching by tag

With `{"tags": ["todo"], "query": "fenders"}` the section index answers, because it already knows the tags of each section.

1. For each vault that the caller may read, the tool waits with `whenIndexed` until the first round is through. If the owner stops the turn, the waiting ends.
2. It asks the provider which folders and notes the index misses (`unread`), and then for the sections with these tags and words.
3. It drops each section that lies outside the named folder or that the caller may not read.
4. It compares the words once more, by its own rules, so that quotation marks and upper case count as in a search without tags.
5. When all vaults are searched, it applies the limit: first the sections with the words as asked, then those with another form of one.

A hit is then a section with an excerpt and the line where the section **begins**. Unsaved text is not found, because the index knows only what was saved. Drey Service has no such index; there the tool says so and suggests a search by words.

### What the answer says when something is missing

| Case | The model reads |
|---|---|
| Nothing found | How many files were searched, and the advice to try other words |
| More lines than allowed | "stopped at 30 lines", and how to narrow the search |
| More sections than allowed, with tags | The number of all, and "first 30 shown" |
| More tasks than allowed | How many were left out |
| More than 2,000 notes in a vault | How many files were not searched, also if nothing was found |
| A note that is too long | How many notes were searched only up to the limit |
| Closed folders | "searched allowed folders only", and the names of the folders, whether or not something in them matches |
| A vault whose notes could not be indexed, with tags or tasks | The name of the vault, and that its notes are missing |
| Secret files, files on *Never read*, and saved conversations, where they are closed | *Nothing.* They are left out silently. |
| A vault whose folder is gone, for example on a drive that is not connected | That this vault "is not there at the moment" and its notes are missing. If the model asked for another vault by name, it is not mentioned. |
| A vault that is there but cannot be read | Its name, and that its notes are missing. The others are searched. Only if none can be searched is the answer an error. |
| Folders and notes that cannot be read, with words, with tags, in `tasks_list` and in `vault_list` | The name of the vault and how many folders or notes it could not read, but not which |
| The same, where they are closed to the caller | *Nothing.* They are not even counted, because the number would tell that something is there. |
| A note with a second name on the disk (a hard link) | *Nothing.* It is refused, not unread ([why](../private-folders/judging-a-read.md)). |
| Notes that git ignores | *Nothing.* Only when the model named a folder and there was nothing to search in it, the advice to check the path adds that of such files only one named in `path` is searched. |

## Crosscutting concepts

### Limits

| Limit | Value |
|---|---|
| Lines or sections in an answer | 30, at most 100 if the model asks for more |
| Lines shown for one section, when searching for words | 3. A regular expression shows every line that matches. |
| Characters shown of one line | 240 |
| Notes searched in each vault, without tags | 2,000 |
| Text searched in each note, without tags | The first 512 × 1,024 characters |
| Tasks in `tasks_list` | 150 |

### How it differs from the Search panel

The same words can give different hits here and in the Search panel. This is worth knowing when somebody says "but I can find it".

| | Search panel | `vault_search` with words |
|---|---|---|
| Source | Index, and unsaved tabs | Files, and unsaved tabs in the main process |
| Quotation marks | Ordinary characters | Keep a phrase together |
| Whole word | Can be chosen | Not offered |
| Accents and written-out umlauts | Make no difference, except in a regular expression | The same |
| Other forms of a word | Found, unless *Match case*, *Whole word* or *Replace* is on | Found, unless `case_sensitive` is set |
| Regular expression | On each line, then on the whole section | Line by line, on the same thread; the five seconds count for each note |
| File name | Counts for the part before the first heading | Does not count |
| Templates and prompts | Left out | Searched |
| What git ignores | Left out | Left out, unless the file is named in `path` |
| Order | Path, vault, line; other forms last | Vault, path, line; other forms last |
| End of the result | Pages, until all are shown | Stops at the limit |

Both use `splitSections`, so a section is the same in both. Both compile a regular expression with `compileSearchPattern`: with full Unicode rules (flag `u`), and without them if the pattern is valid only then. Both compare parts of words, and all words must be in one section.

### Rules

| Rule | Why | Held by |
|---|---|---|
| **No text and no file name of a closed folder is in an answer.** | The mark of the owner would be worth nothing. | `access.spec.ts` for the tools, `server-access.spec.ts` for the MCP server |
| **A closed vault is neither waited for nor named as missing, and an unread place that is closed is not counted.** | The model would learn something about it. | `shared/vault-tools/search.spec.ts`, `search-gaps.spec.ts` |
| **What could not be read is told with its number, never with its name.** | A name can say too much, and the number is enough to doubt an empty answer. | `search-gaps.spec.ts` |
| **Unsaved text replaces the file.** | The line numbers must fit what the model reads next. | `vault-tools.spec.ts` |
| **With and without tags, words are compared by the same rules.** | One query would mean two things. | `shared/vault-tools/search.spec.ts` for case, phrases, regular expressions and the file name |
| **A search that stops at the limit says so.** | The model would take a part for the whole. | `vault-tools.spec.ts` |
| **Search does not use an index for words.** | It must also work in Drey Service, and give exact lines. | *Nothing.* |

## Architecture decisions

| Decision | What it settles here |
|---|---|
| [ADR-0071](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md) | One toolset for every model. Its search reads the files. |
| [ADR-0072](../../../09_architecture_decisions/0072-vault-context-by-text-search.md) | The model searches with words. There are no embeddings. |
| [ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md) | One place judges what a reader may see. |
| [ADR-0116](../../../09_architecture_decisions/0116-the-workspace.md) | What git ignores is not searched. |

## Risks and technical debt

- **A very long note is searched only at its beginning.** A match after the first 512 × 1,024 characters is missed. The answer says how many notes were cut, but not which.
- **A window that does not answer looks like a window without unsaved text.** The model then finds the saved text and cannot know it.
- **A large vault is read again with each call.** Two searches in a row read all notes twice. No limit in time exists.
- **Hits come in the order of paths.** With a common word, the 30 lines can be used up before the best note is reached. The answer advises to narrow the search.
