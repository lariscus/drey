# 0240. Go and C# are read by their own compilers, as WebAssembly inside the locked-down program

| **Status** | Proposed |
|---|---|
| **Date** | 2027-01-01 |
| **Decided by** | Owner: the picture of a project also for C# and Go, built as the trial proposed; the details were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The plugin Architecture draws a project from facts the code reader takes out of a commit
([ADR-0159](0159-a-planned-change-of-the-architecture-is-text-that-code-checks.md)). Until now it knew only TypeScript and
JavaScript. For another language one thing decides whether the picture can be believed: which method does `app.Start()`
mean? Only the types say it. And the project may come from anybody, so the program that reads it runs with
Node's permission model: it writes nothing, starts nothing and sees no environment.

The decision is expensive to take back: two more toolchains for the build, a fifth of the download for two more
languages, and facts others build on.

## Decision drivers

**Must**

- Nothing of the project that is read is executed, and the program that reads writes nothing, starts nothing and reaches
  no network.
- The picture claims nothing that is not true. What was not read is said.

**Weighed**, most important first

- The calls are found, also those through an interface.
- The user installs nothing.
- The app grows little.

## Options considered

5 meets the driver fully, 1 hardly. B, C and D each fail a driver that must be met, whatever their total.

| Driver \ Option | A | **The compilers' libraries as WebAssembly:** `go/types` and Roslyn inside the program that exists | B | **The same libraries as native programs** | C | **Indexers:** `scip-go`, `scip-dotnet` | D | **A parser without types:** tree-sitter |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Nothing is executed, nothing reached | yes | Traced on hostile projects: one process, no file written, no connection | no | The lock holds only what runs in Node | no | A build command of the project ran during the trial | yes | |
| Claims nothing untrue | yes | 20 of 20 connections checked by hand were right | yes | The same | yes | | no | 10 % wrong in Go, 24 % in C# |
| Calls are found | **★ 5** | None missing of 6,287 the indexer knows in Go, none of 7,946 uses in C# | **★ 5** | The same | **★ 5** | The reference here | 2 | 27 % and 68 % missing |
| Nothing to install | **★ 5** | | **★ 5** | | 1 | The SDK, and the packages from the network | **★ 5** | |
| The app grows little | 3 | About 20 MB more to download, 52 MB on disk | 2 | A program for each system | 1 | 175 MB, and the SDK | **★ 5** | 6 MB |
| **Total** | **★ 13** | | 12 | | 7 | | 12 | |

## Decision

Recommended: A.

1. The reader of each language is a small program around the library of its own compiler. It gets the texts of the commit
   and answers with the part of the facts that depends on the language. It runs inside the process that reads
   TypeScript, with the same rights.
2. Go and .NET themselves are not needed: the declarations of their standard libraries ship with the readers. Packages of others
   are not in the commit, so a call into one or back from one is said to be unsure.
3. Project files are read as text. Their conditions are not followed and their targets never run. Go is read as on Linux.
4. The form of the facts is the same for every language, and whoever draws them does not ask which one it is. What nobody
   looks for in a language is named in the facts (`gaps.notSought`).
5. The readers are built once for each state of their sources, outside every checkout, and the pipeline demands them
   in a package. A build without them works and names Go and C# as not read.

## Consequences

- C# is slow: 129,000 lines took 43 seconds, where the same library as a native program took 24; an expression as deep as only a generator writes it is left out. Go took 6 seconds for 80,000 lines.
- Whoever changes a reader needs Go, and the .NET SDK with its WebAssembly tools. Nobody else does.
- A new version of Go or C# is understood only once the readers were built with it.
- What is decided at run time stays unknown: reflection, and which class the dependency injection hands in. Generated code,
  Razor and XAML are not read.
- The kit for plugins and the command `architecture-check` have no readers of Go and C#. They name such code as not read, as before.
