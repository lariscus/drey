# How the architecture is guarded

**Decision:** a rule of the architecture is checked by a machine wherever a machine can check it, and breaking it fails the check that runs before a change is taken over. Where old code does not keep a rule yet, its places stand in a list that may only get shorter.

**Problem it solves:** many changes are made by coding agents and in parallel. A review does not reliably notice a single forbidden import, but one import from plugin to plugin is enough that neither can be switched off alone. The lists make it possible to introduce a rule before the old code is clean.

## What is checked

| Rule | Checked by |
|---|---|
| The window, the main process and the shared code do not import each other in the wrong direction. The core imports no plugin. | lint (`eslint.config.mjs`) |
| The core does not name Crew in its code. | lint, with a list of exceptions (`CREW_NAMES_LEFT`) |
| A plugin imports no other plugin and nothing from the code of the window or the main process. Shared code, `libs/` and `packages/` are allowed. | lint |
| Crew does not read the lists of private folders itself. It asks Drey's read point. | lint (`no-raw-lists`), not in tests |
| Crew's service keeps its own layers. | lint, and a test of its own |
| No new ring of files that import each other. | `check-cycles.mjs`, with a list |
| A file, a function and its parameters stay small. | lint with a list (`SIZE_BASELINE`), **only in `packages/`** |
| A started task is not forgotten: its result is awaited, or it is marked as deliberate. | lint |
| No test is switched off silently. | `skip-guard.spec.mjs`, with a list |
| The version number of the SDK (`PLUGIN_API_VERSION`) is the newest one that its comments describe. | `versions.spec.ts` |
| Every plugin of this repository runs with this version of the SDK, and no two plugins, nor a plugin and the core, own the same text area. | `plugin-requirements.spec.ts`, `plugin-catalog.spec.ts` |
| Texts come from a catalog, sizes and gaps from tokens. | tests, each with limits: see [Text and languages](text-and-languages.md) and [The look](the-look.md) |
| What these pages name in the code exists, their links work and their pictures match their text. | `arch-docs.mjs check` |
| A page is looked at again when code that it names has changed. | `land-block.mjs gate`, see below |

## The tests

There are four levels, from fast to slow:

1. **Logic without a window.** By far the most. They run in plain Node.
2. **Parts of the window** in a simulated browser.
3. **Tests with real programs**, such as git or the ticket program of Crew.
4. **The built app**, operated through its window.

A change runs only the tests of the files it touches. Levels 1 to 3 run once together (`test-all.mjs`), before a block of changes is taken over, the tests with the ticket program included. In smaller runs those start only when a change reaches it. Level 4 is slow, so a block runs only the part that its changes reach. How to run each of them is in [the toolchain guide](../../agents/toolchain.md).

## How these pages stay true

A page of the architecture names its components by their real type names. This connects the page to the code. Before a block of changes is taken over, three cases are told apart:

| Code that a page names | The page | What happens |
|---|---|---|
| Changed | Changed too | Goes through. |
| Changed | Not changed | A model reads the change beside the page. It corrects the page, or it writes down why the page is still true. Without one of the two the block is not taken over. |
| Not changed | | Nothing. |

- **The question comes once per block,** not at every commit. Most commits touch code that some page names, and a question that comes too often is only waved through.
- **New code that no page names starts no question.** Whether it belongs into the architecture is decided by the one who builds it.
- **A changed page is not checked again.** The rule makes sure that someone looked at the page, not that every sentence is right.

## What depends on people

- **Whether something belongs in the core or in a plugin.** Lint sees imports, not responsibilities.
- **Whether a plugin asks before it gives note text to a model** ([INV-SYS-05](../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection)).
- **Plugins from a package.** They were built elsewhere. When Drey loads one, it checks the manifest and the texts, nothing of the above.

## Deviations and debts

- **The limits for size hold only in `packages/`.** The largest files of the window and the plugins can go on growing.
- **The pages that Crew shows in a browser have no rule about layers.**
- **One old ring remains** in the window ([chapter 11](../README.md#11-risks-and-technical-debt), row 14).
