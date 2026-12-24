# 0061. The window is created while plugins still activate, and requests that need them wait

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-10 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The packaged program felt slow to start. Measurements showed a start that did
one thing after the other:

- The main process (the part of Drey with access to the computer) found and
  activated all plugins, and started other services, before it created the
  window.
- The window then read about 1.5 MB of code and activated ten plugins, one
  after the other, before it drew anything.
- The last session was restored by reading one file at a time.
- The main process started a round that reads all notes to build the indexes,
  on top of the one the window starts anyway. These rounds competed with the
  reading of files that the start itself needed.

Plugins activate in the main process, as
[ADR-0044](0044-runtime-plugin-system.md) sets out. A window that exists
earlier could ask for something that no plugin has registered yet.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Work that can run side by side does.
- The window never sees plugins that are half activated.
- What plugins add to the window appears in the same order at every start.

## Options considered

How the window is kept from seeing a half-activated plugin system:

| Driver \ Option | A | **Waiting requests:** requests that depend on plugins wait in the main process | B | **Order:** the start sequence makes sure plugins are ready first |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: no tie between window creation and start order | – | Not chosen: it ties the two together |

It was also asked how far to reorder, for example whether plugins should load
only after the first drawing. No reason was recorded for the answer.

## Decision

The main process starts plugin activation and creates the window right after,
so both run side by side, and each request that depends on plugins waits until
activation is done.

Loading the window's code now overlaps the work of the main process instead of
waiting for it. Waiting requests were preferred over a fixed order because
they tie nothing in the start sequence together.

What follows for everybody who builds on it:

- A new request from the window that reads or calls what plugins own has to
  wait for activation.
- A plugin that asks to hear of the window after the window already exists is
  told at once. Early and late plugins behave the same.
- The window loads the code of the plugins side by side and then activates
  them one after the other, in a fixed order.
- The window starts the one round that builds the indexes. The main process
  starts none of its own.
- The last session reads its files side by side and opens the tabs one after
  the other.
- The window stays hidden until it reports that it is ready, or until a time
  limit has passed. A small splash window shows the progress until then.
- Drey's own files and the files of plugins are served to the window as
  streams, with headers for caching.
- The log records how long the steps of the start took.

## Consequences

- The start got only a little faster on the developer's machine, about 5 to 10
  percent. The gain grows with slower disks, more plugins and more tabs.
- The time to launch the process and the virus scan of a new build stay as
  they were.
- A slow plugin no longer holds back the creation of the window, but the
  window still waits for it before it is ready.
- A request that forgets to wait brings the race back without any error, for
  example as an empty list of tags.
- A plugin can be told of the window during its own activation and must cope
  with that.
- The caching headers had no effect when they were measured: the browser
  engine did not cache what Drey serves this way. They are kept because they
  are correct and may work in a later version.
