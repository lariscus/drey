# 0016. A feature folder of the core is entered only through its index file

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey is split into a main process, a window and shared code
([ADR-0001](0001-electron-process-split-contextbridge.md)). That was the only
structural border in the code. Inside each part, the files of one feature lay
among unrelated ones, and any file could import any other. A refactoring
touched files all over a part, and no feature said what the rest may use.

The owner also wanted some features to become the seed of a plugin system one
day. That argued for drawing the borders now, without building a plugin
runtime yet.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A feature has a declared public surface, so a change stays inside it.
- A later plugin runtime becomes a smaller step.

## Options considered

The recorded arguments are too few for scores.

| Driver \ Option | A | **Feature folders with an index file:** A rule on imports, checked by lint | B | **Plugin runtime at once:** Features are loaded at run time |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: draws the borders without a runtime | – | Named as a later step, not wanted yet |

## Decision

A feature of the core lives in its own folder, and code outside enters it only
through the folder's index file (a "barrel": a file that re-exports what
others may use). This gives each feature a declared surface at low cost.

- The index file exports only what other code needs: the service or class,
  the types that cross the border and a few public functions.
- Files inside a folder import each other directly, not through the index.
- Lint, the automatic code check, rejects a deep import into the folders that
  its configuration lists.
- A visual component may be imported by its path where exporting it from the
  index would create a circle of imports.
- The contract between window and main process is used by both sides and
  belongs to no feature folder.
- This rule is for the code of the core. Features that are plugins follow
  [ADR-0044](0044-runtime-plugin-system.md), which also decides that they are
  loaded at run time.

## Consequences

- New feature code has an obvious place and a declared surface.
- Moving something that others use changes the index file. A new feature
  folder has to be added to the lint lists.
- Some exports are written twice, once in the file and once in the index.
- The lists in the lint configuration are kept by hand. A folder that is not
  listed is not protected.
