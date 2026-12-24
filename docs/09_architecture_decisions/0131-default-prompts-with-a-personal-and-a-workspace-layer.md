# 0131. A shipped prompt takes the owner's additions from a personal and a workspace file

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-11 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey ships *prompts*, texts that tell its models how to write and work. The owner
wants to add his own standards to them, once for all his projects and once per
project (a *workspace*, [ADR-0116](0116-the-workspace.md)). He does not want to
lose his additions when Drey improves a shipped text, and he wants to strike a
shipped sentence only on purpose.

Until then he could add to none of them. Some texts were fixed in code. Some
files were shipped beside the part that runs agents and never copied, so that
they could not fall behind. Profiles of agents were copied once into a board, and
such a copy follows the shipped text until the owner edits it.

One rule of this kind, how to write to the owner, is used by the Assistant, by
Pia (the assistant who speaks for the crew of agents) and by the agents. Whatever
adds to it has to give the same text in each of these places.

## Decision drivers

**Must**

- The same text comes out in every place that uses a shipped prompt.

**Weighed**

- The owner's additions survive a better shipped text.
- The owner can strike a shipped sentence, on purpose.

## Options considered

The question was how the owner's text is joined to the shipped one. 5 meets the
driver fully, 1 hardly. The scores were added later from the recorded arguments.
A dash means that nothing was recorded.

| Driver \ Option | A | **Additions only:** the owner's text is always added | B | **A copy with a hash:** the owner edits a copy, and Drey notices a changed original | C | **Add or replace:** the owner's file adds, or replaces when it says so |
|---|:-:|---|:-:|---|:-:|---|
| Additions survive | **★ 5** | They follow the new text | 1 | Each small addition is a difference to merge by hand | 4 | Additions never fall behind, a replacement can and says so |
| Strike on purpose | 1 | Never possible | – | not recorded | **★ 5** | The file says that it replaces |
| **Total** | 6 | | 1 | | **★ 9** | |

The total of B leaves out one row. It could not turn the order round.

Two single points had recorded alternatives:

- *Where the owner's files are.* Only in the workspace was rejected, because
  personal standards would be copied into every project. The hidden data folder
  of the application was rejected, because it is invisible and not versioned.
- *Where the code is.* A package of its own was rejected, because it would add a
  project to the lint and test tools for what the workspace package already
  carries.

## Decision

A shipped prompt is put together with two files of the owner, first a personal
one and then one of the workspace, and each file adds to the text unless it says
that it replaces it.

This keeps additions current and still lets the owner strike a sentence.

What follows for everybody who builds on it:

- This holds for the shared texts in the library, today three: how to write to
  the owner, plain writing, and the role of a senior architect. Other shipped
  prompts change only where they contain one of these.

- The files are plain Markdown that the owner sees, edits and can keep in Git:
  `.drey/prompts/<id>.md`, the personal one in the folder where he creates new
  workspaces, the other in the main folder of the workspace.
- Text that adds follows after a blank line. An empty file changes nothing,
  whatever its header says. A file replaces only when its header says `mode:
  replace`. It then takes the place of everything before it, so a replacing
  workspace file also drops the personal additions.
- A replacing file names the version of the shipped text that it replaced
  (`drey-prompt-version`). If the shipped text is newer, or no version is
  named, the owner gets a notice in Settings, with the difference, and in the
  log.
- The Assistant and Pia use the files of the active workspace. A run of an agent
  uses those of its ticket's workspace.
- One library that depends neither on the application nor on a plugin holds the
  shared shipped prompts and puts the text together.
- A prompt is first built with the shipped text as it is. As the last step, each
  place that sends it to a model swaps the exact shipped text for the combined
  one. A prompt without that text is not touched.

## Consequences

- An addition never falls behind: it follows the current shipped text on each
  call, unless another file of the owner has replaced that text.
- A replacement can fall behind, and the notice says so.
- A new prompt that the owner may change gets an id and a version in the library.
- Each call reads up to two small files for each such prompt. Nothing is cached,
  so an edit holds from the next call on.
- Foreseen and not built yet: a third file for each repository, more shared
  texts, and a generated file that gives agents outside Drey the same combined
  text.
