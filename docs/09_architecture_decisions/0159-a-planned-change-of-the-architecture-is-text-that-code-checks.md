# 0159. A planned change of the architecture is a Markdown chapter that code checks and weaves into the pages

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | Owner; the page lines and the interface of the facts were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Agents plan and build changes of software. The owner wants to see what a plan
changes in the architecture before it is built, confirm it, and find it in the
architecture pages afterwards, as one text without a trace of the change.

For that, a plan has to say two things in a form code can read: which components
come, change and go, and how the pages read afterwards. Code then compares it with
the project.

What a project has of components can be read out of its code. Reading Drey that
way takes about 8 seconds and 0.9 GB of memory, measured on 2026-12-24, and it
takes a compiler. Two readers of the same code would each have their own idea of
what a component is.

Words used here: a *component* is a name the code exports. To *weave* is to put
the new text of a section in the place of the old one.

## Decision drivers

**Must**

- No text of a page is lost or stands twice.
- What was not read or not found is never shown as right or as unchanged.
- It works for a project of any kind that has its architecture pages in Markdown.

**Weighed**

- The owner can read and judge it without a tool.
- Code can check it line by line.
- An agent writes it without many attempts.
- It can lie wherever a plan lies.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A Markdown chapter:** a list of `key: value` and the new text of each section in a code block | B | **A data file** (YAML or JSON) beside the pages | C | **The changed pages on a branch:** the difference is the plan | D | **Free text** that a model compares with the code |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Readable without a tool | **★ 5** | Plain sentences, the pages as they will read | 2 | Whole sections of Markdown inside a data format | 3 | The text is clear, what comes and goes has to be guessed | **★ 5** | Plain sentences |
| Checked line by line | **★ 5** | Each line names one thing | **★ 5** | The same | 2 | Pages do not say who uses what | 1 | Each check can come out differently |
| Written without many attempts | 4 | Slips of form are read and noted | 3 | One wrong indent breaks the file | 4 | Ordinary editing | **★ 5** | No form |
| Can lie anywhere | **★ 5** | In a file or as one chapter of another text | 3 | A file of its own | 1 | Needs a branch before anything is decided | **★ 5** | Text |
| **Total** | **★ 19** | | 13 | | 10 | | 16 | |

## Decision

A planned change is the Markdown chapter `### Architecture change`, as
[`specs/architecture-change.md`](../../specs/architecture-change.md) describes it.
Drey owns the format and the code for it, and there is one reader of code.

**The format and its code (built)**

1. The code is pure, in `shared/architecture-change/`: it reads the
   chapter, checks it, weaves the texts in and compares pages. It opens no file. A
   plugin gets it as `@drey/kernel/architecture-change`, so nobody writes a second
   parser.
2. A chapter that changes something ends with a last line of its own. Without it the
   text may have been cut off and is refused. A key nobody knows is refused by its
   name. A slip of form that leaves the meaning clear is noted and read.
3. A section is replaced only if it still reads as at confirmation. If one place
   stands in the way, nothing is changed and the place is named.
4. A section that a new text leaves out has to be said to go.
5. The check holds the change against plain facts that are handed to it
   (`CodeFacts`). It says "not found among the exported names", and it lists what
   the reading left out. A line agrees only when everything it needs was looked up.

**One reader of code (built, nothing in Drey starts it yet)**

6. The facts come from one reader, the package `packages/code-facts`, which plugins
   take as `@drey/kernel/code-facts`. It reads one commit through git and knows
   exported names, not private ones. `changeFactsOf` gives the check its facts.
7. A feature that needs to know more of the code extends this reader. It does not
   bring its own.

## Consequences

- A plan can be checked and woven into the pages without a model, and the same plan
  with the same facts and pages always gives the same answer. Whether the plan is
  good, and whether a decision really fits it, a person has to judge.
- The code returns texts and writes none. Whoever writes them has to keep to the
  documentation folder and to check links on the disk.
- Whoever keeps a confirmed change also keeps how its pages read at that moment, or
  the commit they can be read from.
- An agent has to write whole sections. That costs more text than a difference, and
  the section reads as one piece.
- A change can name only what is exported. A private function is described with the
  component it belongs to.
- When a page was changed at the same place meanwhile, somebody has to merge the two
  texts. The code does not guess.
- The format is a contract with plugins: a key can be added, but a key that is
  removed or gets another meaning breaks them.
- The reader needs the TypeScript compiler, with its types about 13 MB, wherever it runs, and reads
  only languages that compiler knows. For other projects the check says that it did
  not check.
