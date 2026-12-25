# Code reader

The code reader has one responsibility: it says what the code of one commit offers and who uses it. It is a block of its own because several features ask that question. If each read the code by itself, each would have its own idea of what a component is, and a plan could be right in one place and wrong in another.

This page opens the block *Code reader* of [Drey](../../README.md#5-building-block-view). It is the package `packages/code-facts`.

## Context and scope

**It is responsible for**

- the facts of one commit: exported names and their members, who uses a name, who calls a member, channels between processes, packages, and what the documents fix;
- what changed between the facts of two commits;
- saying what it could not read;
- starting its program with its limits, and stopping it.

**It is not responsible for**

- deciding when to read, and keeping facts for later: whoever asks does that;
- judging a change. [`checkChange`](../../../../specs/architecture-change.md#checking-it) holds a plan against the facts, [`compareBuilt`](../../../../specs/architecture-change.md#comparing-it-with-what-was-built) holds what was built against the plan, and `shared/architecture-levels` says how much a change weighs.

| Interface | Who uses it | What it is for |
|---|---|---|
| `CodeFactsProgram` | The plugin [Architecture](../plugins/architecture/README.md); the command [`architecture-check`](../../../agents/architecture-check.md); Crew, once it takes the dev kit | List a commit, read it into a file, compare two files. |
| `changeFactsOf` | Whoever checks a planned change or what was built | Turn the facts into the `CodeFacts` that `checkChange` and `compareBuilt` take. |
| `runCodeFacts` | A plugin or a command that ships the program in a package of its own | The program itself, to be bundled into one file. |

## Building block view

![Code reader: CodeFactsProgram and changeFactsOf are asked by others; treeFacts and compareTrees run in a program of their own; DeclarationReader, CallReader and ChannelReader read the code; git and TypeScript lie below](parts.svg)

*The violet row runs in a process of its own, and so do the readers below it.*

### `CodeFactsProgram`: a program with nothing in its hands

The code that is read may come from anybody, and a large repository takes most of a gigabyte. So the reading is not done inside Drey. `CodeFactsProgram` starts a second process for each reading and hands it the files of the commit through its input. That process may read only its own folder and the files named to it. It may not write, start anything or see the environment, where keys could stand. It ends itself above 3 GB, and `CodeFactsProgram` ends it after ten minutes. It runs with low priority. Nothing of the project is executed: neither its settings, nor its plugins, nor its own TypeScript.

The files come from git and not from the folder, so what is not committed plays no part, and the same commit always gives the same facts. A reading that fails ends in a `ReadingFailed` with its reason.

### `treeFacts`: the facts of one commit

`DeclarationReader` finds the exported names and their public members. `UsageReader` finds which name uses which other name. Private members are not among those a component offers. They stand apart, under `places`, with the line of every member: a plan that names one is told that it is private, and a call that stands in one is found there (`inside`). `MemberReader` adds what one wants to know of a member without opening the file: whether it is a method, the first sentence of its comment, and which other members of the same class it calls. For a function these are the helpers its file keeps to itself.

`CallReader` finds who calls which member. Much code speaks to an interface and never names the class behind it. `StandIns` finds that class: it says so itself (`implements`), or an object of it is used somewhere as the interface. Such a call counts for the interface and for the class, and carries the name of the interface (`through`). It then means that the class can be the one called, not that it is. Who answers for a class answers for what that class answers for.

A function can be handed over by itself too, as in `new GuardedNoteWriter({ replace: atomicWriteFile })`. The writer calls `replace` and never names the other. `Fillings` collects what was put there, `HandedOver` follows it. The call then counts for `atomicWriteFile` and carries the name it has at the caller (`handedAs`). A small function in between is looked through as far as it calls something each time it runs. What it calls only under a condition is left out. When it calls a private member of the class that hands it over, the call stands under `hiddenCalls`, because no other component could make it.

Nobody can always say which function a call reaches. So every called name has one count, `oneOf`: its own body, the subclasses and classes that answer for it, and everything that was put in its place. Two ways to the same function count once. A value nobody can follow, such as the result of a call, a condition or a spread, counts as one more, because it can be any function. No `oneOf` means: this one and no other was found.

`StandIns` knows no list of places where an object changes its type. At every expression the compiler is asked which type is wanted there, and `TypePairs` compares it with the type the value has: also inside lists, maps, promises, other objects, and the arguments and answers of functions. A value of the type `any` or `unknown` that is used as an interface or a class of the tree can be anything: all members of that type get one more that nobody can follow. A function whose arguments come from somebody unknown is treated the same.

`Listeners` finds who calls back. A plugin hands a function to `save.onNoteSaved`; a list in `PluginHost` keeps it; `emitNoteSaved` goes through that list and calls what is in it. The facts hold such a member with every place that handed something over (`listening`).

### `ChannelReader`: the channels between processes

A channel connects two places by a name only, so no import shows it. `ChannelReader` looks for one kind, the messaging of Electron, by this rule:

- a method of `ipcMain` or `ipcRenderer` that comes from `electron`;
- `send` of something called `webContents`, and `handle` of its `ipc`;
- any other `send` or `handle` that does not belong to the project's own code, if it names a channel that a window uses.

The name has to be a constant. If a function gets it as a parameter, the calls of that function are looked at. In every other case the place is listed as unknown, with what stands where the name should be. Nothing is guessed.

The two places are seldom the components one wants to know about. In the window, a preload script puts an object on `window`, and only that object calls Electron. In the main process, a function registers the answers and hands each question on. `ChannelSides` finds who stands behind both, for example for `note:save`:

| Side | What the code says | What the facts hold |
|---|---|---|
| Window | `exposeInMainWorld('dreyApi', { saveNote: … })`, and the interface `Window` gives `dreyApi` a type | `servedBy`: `NotesIpc.saveNote`. Whoever calls that member asks in this channel |
| Main process | every answer the handler gives comes from `noteManager.saveNote(request)`, but for a fixed one such as `null` | `answeredBy`: `NoteManager.saveNote` |

Both come from the compiler and never from equal names. A window that reaches its object by a cast, or a handler with an answer of its own, leaves the field out. The end then stays where the channel is written.

## What the facts do not know

A missing entry must not look like the answer "nobody". Everything the reader notices and cannot settle therefore stands in the facts:

| Where | What it holds |
|---|---|
| `TreeListing.unread` | Product code in languages TypeScript does not read, and repositories inside this one |
| `TreeListing.excluded` | TypeScript and JavaScript that is left out: tests, scripts, installed and built files. An import that leads there is a gap |
| `gaps.files`, `gaps.imports`, `gaps.names` | Files with mistakes, imports that lead to no file read or whose name is known only at run time, names without a readable shape |
| `gaps.calls` | Calls of a member whose owner is not known, by the name of the member; `*` for a member that is only known at run time |
| `gaps.templates` | Classes with an HTML template. The template may call any of their members and is not read |
| `channels.unknown` | Places that take part in a channel without a constant name, or that hand Electron's messaging on |
| `channels.kinds` | The kinds of channel that were looked for at all |

`changeFactsOf` passes `unread` and the gaps of files, imports and names on, because the check asks for names and their users. It does not ask for members or channels yet.

Installed packages are never read. Types that come out of them are unknown, which is where most entries of `gaps.calls` come from. One exception is built in: Angular's `inject(Store)` gives a `Store`.

## Data and delivery

The facts are one JSON file per commit. `FACTS_FORMAT` counts up when their form or meaning changes, and whoever keeps them reads again then. New fields stand beside the old ones, so a consumer that does not know them goes on working.

TypeScript is a tool of the checkout and no dependency of the app. `scripts/bundle-code-facts.mjs` puts the program, the compiler, the types of the language and the licences into `dist-electron/code-facts/`, about 13 MB. In an installed Drey the folder lies unpacked beside the archive of the app (`app.asar.unpacked`), because the program is allowed to read plain files only. `codeFactsIn` knows the two places inside the folder.

## Architecture decisions

**One reader for Drey and its plugins.** A feature that needs to know more of the code extends this reader and does not bring its own. The cost: every consumer carries the compiler, and code in other languages is only named as not read ([ADR-0159](../../../09_architecture_decisions/0159-a-planned-change-of-the-architecture-is-text-that-code-checks.md), `⚠ proposed`).

## Risks and technical debt

- The rule for channels goes by names. An object that is called `webContents` and is none would count as one.
- A class handed over by a path the compiler cannot type, such as a list of an installed package, is not found behind its interface. Where the value comes back under the type of the interface, the count says that there is one more, but not which.
- What an HTML template hands to a component, and what Angular is told to give in place of a class (`useClass`), changes no count.
