# 0091. Texts on screen come from catalogs, read through one ICU runtime

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-06 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Every text Drey showed was English and written into the code. Counts were glued
together from parts, and dates used whatever format the computer had.

A round of new surfaces had to run in four places at once: the main process
with its native dialogs, the window (built with Angular), the plugins that draw
plain HTML, and Mission Control, the web page that a phone or a tablet opens. A
plugin may not bundle packages of its own
([ADR-0044](0044-runtime-plugin-system.md)).

The owner ruled that these surfaces are written once and can be translated from
the start: no text in the code, no sentence assembled from parts, correct
plurals, and numbers, dates and money formatted by the platform's `Intl`
functions. Layouts must take labels that are 40 percent longer. English is the
first language and the only one shipped. The owner also chose ICU
MessageFormat, a common notation for texts with placeholders and plurals.

## Decision drivers

**Weighed.** No order of importance was recorded.

- One mechanism for all four places, so nothing has to be kept in step.
- Plurals and ordinals are right.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **One library per place:** Angular's tools in the Angular apps, own formatting elsewhere | B | **Simple templates:** a library that only fills `{name}` | C | **One ICU runtime:** `intl-messageformat` with JSON catalogs |
|---|:-:|---|:-:|---|:-:|---|
| One mechanism | 1 | Four places to keep in step | – | not recorded | **★ 5** | The same code in all four |
| Plurals | 2 | Two ways to do plurals | 1 | Plurals are common and it lacks them | **★ 5** | ICU, which translators know |
| **Total** | 3 | | 1 | | **★ 10** | |

One score of B is not recorded. It cannot bring B level with C.

**Ruled out:** Angular's built-in translation alone. It covers only the Angular
apps, fixes the language when the app is built, and a plugin could not share a
key with the core.

**Also considered:**

- Nested JSON in a catalog. Rejected, because with a flat file the key in the
  code is the key in the file and can be searched.
- A lint rule instead of a test to find texts in the code. Rejected, because the
  linter did not read Angular templates and could not know the catalog.
- Guarding the whole repository at once. Rejected, because it would report
  thousands of texts that this decision does not move.

## Decision

The code does not contain the texts it shows. It names a text by a key, a
catalog holds the English ICU message for the key, and one ICU runtime,
`intl-messageformat`, reads the catalogs in all four places.

One runtime for all places was the point. It also keeps a second copy of the
library out of every plugin.

What follows for everybody who builds on it:

- Each part that shows texts has its catalog: the core has one, each plugin
  brings its own, and Crew (the plugin for tickets and AI workers, with its
  service and web pages) has one that all its parts share.
- A plugin's keys begin with the plugin's id. The keys of Crew are the large
  exception: most of them keep the areas they had in the core's catalog. Two
  other bundled plugins keep one older key each.
- The plugin host checks a plugin's catalog and adds it to the runtime. A
  plugin asks for texts through the SDK and never bundles the runtime.
- A key has the form `<area>.<thing>[.<state>]` in lower snake case. It names
  what the text is for, not its wording.
- A sentence is one message. No caller joins two messages or glues a word onto
  one.
- A missing key or a missing value never breaks the window. The key appears
  instead. A development build reports it once, an installed Drey does not.
- Numbers, money, durations and dates are formatted through `Intl`.
- New surfaces use catalogs from the start. Older surfaces move area by area. A
  test guards the folders that have moved, and each file marked for it: they
  hold no visible text and name no key that does not exist.
- The content of notes, the instructions for models and log lines are not in a
  catalog.

## Consequences

- A reader finds everything a surface says in its catalog.
- A misspelled key that is written out fails the type check or a test.
- A second language needs no change to the texts in the code. It still needs
  translated catalogs, a setting, and code that loads the chosen language.
- Until all areas have moved, two kinds of text live side by side.
- The test is a heuristic. A text that looks like code slips through, and code
  that looks like text needs an exception comment.
- `intl-messageformat` is shipped with Drey, about 50 kB minified with its
  parser.
