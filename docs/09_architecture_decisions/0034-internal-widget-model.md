# 0034. Panels are described in one registry inside Drey, and there is no plugin runtime

| **Status** | Superseded |
|---|---|
| **Date** | 2026-09-09 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | [ADR-0044](0044-runtime-plugin-system.md) |

## Context

The panels at the sides of the window were listed in several places at once.
Adding one meant changing all of them.

The owner asked for a "plugin structure": panels that can be switched on and
off in the settings, more panels later, and a defined way for a panel to reach
the open document, the file tree and the standard queries (tags, tasks,
search). A panel that was switched off in the View menu also still took up a
strip with its title. Two panels had no entry in that menu, so once folded they
could not be opened again from it.

A plugin runtime, code of others, and a sandbox were expressly not wanted. This
refined [ADR-0016](0016-feature-module-convention.md).

## Decision drivers

**Weighed.** No order of importance was recorded.

- A further panel is added in one place.
- A panel can be switched off and disappears entirely.
- Nothing is built for users who do not exist yet.

## Options considered

How panels are described.

| Driver \ Option | A | **Keep the fixed list** of panel names and add details and a switch | B | **A registry:** one list of descriptions, from which everything else is derived | C | **A public plugin contract**, with manifest, life cycle and events |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: a new panel still means changes in several places | – | Chosen: one entry adds a panel | – | Not chosen: speculative, nothing outside Drey would use it |

Two smaller points were settled as well. A check at run time of what a panel
may reach was put off, because it means nothing without a sandbox. A View menu
entry that only folds a panel to its title was refused, because the owner asked
for the whole panel to disappear.

## Decision

Every panel is described once in a registry inside Drey, and panels can be
hidden or switched off (option B).

What followed for everybody who built on it:

- A new panel was to reach documents, files and queries through one defined
  surface. The existing panels were not changed.
- Each panel declared what it reaches. This was information only.
- The settings stored the panels that were switched off, not those that were
  on. So a new panel was on without any change of stored settings.
- Every panel that could be removed had a row in the View menu that hid and
  showed it. A panel switched off in the settings had no such row and stood
  nowhere in the window.

## Consequences

- Panels could be added without touching the rest of the window.
- The declared reach did not restrict anything.
- The window layout had to remember hidden panels.
