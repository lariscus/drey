# The living picture for C# and Go

| | |
|---|---|
| **State** | tried on two real projects; nothing of it is built. The throwaway lies on the branch `living-picture-languages-trial` |
| **Decision it needs** | the owner's yes, then an ADR: compilers of other languages inside the locked-down program |

## The problem

The Architecture plugin draws a project from its code, but only from TypeScript and JavaScript. For a C# or Go project
it has nothing to show. To be worth trusting, a picture needs the types: which `Start` does `app.Start()` mean? And the
project may be somebody else's, so reading it must stay as safe as today: nothing of it runs, and the program that reads
writes nothing, starts nothing and reaches no network.

## Recommendation

**Use the compilers' own libraries (`go/types`, Roslyn), built to WebAssembly, inside the locked-down program that
exists today. Go first, then C#.** It was the only way tried that is both safe and right. The user installs nothing.
A native helper program would be faster, but it would stand outside the lock, which holds only what runs in Node.

| Way | Right? | Runs project code? | Needs SDK or network? | Size, licence |
|---|---|---|---|---|
| **Compiler library as WebAssembly** | Knows the types. Against the indexers below: 0 connections missing | No: one process, no file written, no connection (traced on three made-up hostile projects) | No | Go 10.6 MB, BSD-3. C# 41 MB, MIT |
| Indexers `scip-go`, `scip-dotnet` | The reference here | **Yes.** A test project's build command ran while it was only being indexed; for Go the C compiler was started | SDK, and the packages from the network | 20 MB and 155 MB unpacked, Apache-2.0, plus the SDK |
| Parser without types (tree-sitter) | Guesses by name, also with better rules. Held against the compiler, Go: 10 % wrong, 27 % missing. C#: 24 % and 68 % | No | No | 0.4 MB and 5.9 MB, MIT |

## What was measured

| | Go: Caddy, 80,000 lines | C#: Prowlarr, 129,000 lines |
|---|---|---|
| Reading in the locked-down program | 6.4 s, 480 MB | 43 s, 500 MB |
| The same library as a native program | 0.9 s | 24 s |
| Calls the indexer knows, and we miss | 0 of 6,287 (7 are said to be unsure) | 0 of 7,946 uses (see below) |
| Ten connections found, checked by hand | 10 right, 0 wrong | 10 right, 0 wrong |
| Ten calls drawn from the source, by hand | 6 named, 2 said to be unsure, 2 rightly nothing; 0 missing | 5 named, 2 inside their own class, 3 rightly nothing; 0 missing |
| Calls said to be unsure | 1,897 | about 2,200 |

- "Right" includes calls through an interface. Six of the ten in Go say "one of 138", two of the ten in C# "one of 56"
  and "one of 12": true, but of little help.
- Of the C# uses, 111 are said to be unsure. 743 constructors in attributes and base calls, and 419 uses within one type,
  are not recorded; a rule sorted these groups, not a person.
- We also find connections the indexers do not have (216 in Go, 3,689 in C#). Most are interface calls or projects that were
  not indexed. Only samples were looked at.

## What the picture cannot show

- **Other people's packages.** They are not in the commit, so a call into one, or back from one, is counted as unsure.
- **What is decided at run time:** function values, reflection, which class the dependency injection hands in.
- **Code that is not there as text:** source generators; Razor and XAML files are named as not read.
- **Other systems.** Go is read as on Linux; 19 files of Caddy for other systems are named as not read. Conditions in C#
  project files are not followed.
- **Overloads in C#** share one name; the jump leads to the first.
- Ports, IPC channels and package lists are not looked for. The picture has to say so; today it would just stay empty.

## The price

- **Size.** About 20 MB more to download, a tenth of today's installer (212 MB), and 52 MB on disk. C# is 16.5 MB and
  41 MB of it. Without compiling ahead, C# takes 15.5 MB on disk, but a project of 27,000 lines took 62 s instead of
  17 s. Who has no C# or Go pays only the size: neither reader is loaded.
- **The build.** The pipeline needs Go and the .NET SDK with its WebAssembly tools; the C# part takes about four minutes.
  The readers change rarely, so one build can be kept.

## How large the real build is

Two pull requests, one per language. The trial took about 1,200 lines of Go and C# and under 200 lines of TypeScript; with
tests and the pipeline it may become twice that (an estimate).

1. **The facts** get two optional fields, the folder a Go package is known by and the file of a method when a type is
   spread over several, and say what was not looked for. The picture keeps knowing nothing of the language.
2. **The readers**, cut to the size rules, their build in the pipeline, and the licence texts.
3. **The plugin:** components in the top folder can be named, and the line about IPC goes where there is none.
4. **Tests:** a tiny project to its facts for each language, one that shows that nothing of the project runs, and one
   more case in the existing end-to-end test.

**Still open.** Node's memory limit does not hold WebAssembly, so the readers need one of their own. One crash in the
Go library under WebAssembly was avoided, its cause is not known. Nothing larger than 129,000 lines was tried, and
nothing on Windows. The overview of Caddy has 21 arrows and is crowded; some run out of the picture at its right edge.

## The pictures

Taken in the running app. Names and the order of steps are written by hand, as for TypeScript; lines come from the code.

| | Overview | One function |
|---|---|---|
| Go | ![Overview of Caddy](living-picture-languages/go-overview.png) | ![Load a config in Caddy](living-picture-languages/go-function.png) |
| C# | ![Overview of Prowlarr](living-picture-languages/csharp-overview.png) | ![Search an indexer in Prowlarr](living-picture-languages/csharp-function.png) |
