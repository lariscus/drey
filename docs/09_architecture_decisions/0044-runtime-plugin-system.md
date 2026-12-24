# 0044. Features are plugins that Drey loads at run time and runs as trusted code

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-10 |
| **Decided by** | Owner |
| **Supersedes** | [ADR-0034](0034-internal-widget-model.md) |
| **Superseded by** | none |

## Context

[ADR-0016](0016-feature-module-convention.md) gave each feature its own folder
and stopped short of a plugin system, that is, of parts that are loaded when the
application runs. [ADR-0034](0034-internal-widget-model.md) turned the panels at
the side of the window into a list, but still with every feature built in.

So every feature was wired into the core. The main process created every
service, saving a note called the tag index, the task index and the automatic
actions, and the editor had the features built in. A change to one feature
reached through the core, and a change to the core put every feature at risk.

The owner wanted to limit how far a change reaches, by separating the core from
plugins. The plugins had to be able to work with the open document.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A change to one feature stays inside that feature.
- A feature reaches the document simply, through a small interface.
- Code that plugins and the core share exists once, and the editor library is
  never loaded twice.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

### How a feature is separated from the core

| Driver \ Option | A | **Built in:** features stay compiled into the application, each in its folder | B | **Trusted plugins:** loaded at run time, running inside Drey's processes | C | **Isolated plugins:** loaded at run time into a separate host process |
|---|:-:|---|:-:|---|:-:|---|
| Change stays inside | 1 | Does not limit how far a change reaches | 4 | Own folder behind an interface, but no isolation | **★ 5** | A crash of a plugin is contained too |
| Simple access | – | not recorded | **★ 5** | Direct calls in the same process | 1 | A message for each access, a far larger interface |
| **Total** | 1 | | **★ 9** | | 6 | |

The missing score of A cannot lift it above B.

### How the part of a plugin that runs in the window is built

| Driver \ Option | A | **File by file:** each source file is loaded on its own | B | **One file per plugin:** a bundler joins the sources, and the build refuses foreign imports |
|---|:-:|---|:-:|---|
| Shared code once | 1 | Plugins keep copies, and copies drift apart | **★ 5** | Plugins import the shared code |
| Editor library once | **★ 5** | A second copy fails loudly at load | 4 | Only the build's check prevents a second copy |
| **Total** | 6 | | **★ 9** | |

**Also rejected:**

- A channel of its own between the processes for each plugin: freely chosen
  channel names would be a security risk for no gain.
- Plugins of Drey's own built with the window's framework, and only foreign
  ones with plain elements: less work, but two ways to mount a plugin.
- Switching plugins on and off while Drey runs: put off.

## Decision

Each feature that can be left out is a plugin: a folder that Drey finds and
loads at start and that runs inside Drey's own processes as trusted code. It
reaches the core only through a versioned interface, the SDK.

The aim was to limit how far a change reaches while a plugin still works with
the document directly. Isolation lost: Drey is a local tool for one user who
installs the plugins himself, and isolation would have made every access to a
document a message and the interface far larger.

**Core and plugins.** The core holds what every feature needs: the window with
its frame, the editor, files, the model connection, conversations, the
server for other programs and the plugin host, which finds and runs the plugins. Features such
as tags, tasks, the browser tab, templates and the Assistant are plugins.

**Shape and discovery.**

- A plugin has a part in the main process, a part in the window, or both, and
  types that the two share. A manifest file names it and its parts.
- Drey finds the plugins it ships with, those installed in the user data folder
  ([ADR-0010](0010-app-settings-storage.md)) and those of one extra folder for
  development. A shipped plugin wins over an installed one with the same id.
  The owner can install a plugin from a package file.
- The SDK has a version. A plugin made for another major version is not loaded.
  Members that no plugin uses may also go in a minor version, because a major
  one would shut out every plugin that ships with Drey.

**Meeting the core.**

- The core imports no plugin. It offers lists, called registries, in which
  plugins enter what they add: panels, commands, settings pages, kinds of tabs,
  editor extensions, reactions to saves and vault changes, search and more.
  Whoever asks a registry accepts the answer that nobody is there. The one
  import is of types: the core's list of text keys names the plugins' texts.
- A plugin imports neither another plugin nor the code of the window or the
  main process.
- A plugin can read and watch documents, insert at the cursor, ask the owner to
  confirm a rewrite, open documents, and read and write files of a vault.
- One channel carries calls from the window part to the main part and one
  carries events back, for all plugins. An unknown plugin or method is refused.

**Five rules.** Code refers to them by number.

1. A part in the window imports no package at run time. The editor library
   comes from the core, because a second copy of it breaks the editor without
   an error. So do shared parts such as the terminal view. A library that only
   one plugin needs may lie ready-built in the plugin's folder.
2. A plugin draws plain page elements and does not depend on the version of the
   window's framework. Its window part has no Node, so it reaches files and
   programs only through the core or through its main part. Plugins of Drey's
   own are loaded the same way as installed ones. In a few places the core
   still knows one by name; only the terminal plugin, for example, may run
   commands for others
   ([ADR-0137](0137-a-command-a-plugin-runs-is-a-terminal-session.md)).
3. A plugin keeps its settings in a file of its own.
4. The core writes the saved note first. Plugins react to the save afterwards.
5. A panel keeps its id, because the stored window layout refers to it.

**Start, failure and switching off.**

- The window parts are activated before the first screen, so that stored layouts
  and tabs find what plugins register.
- A part that fails to start is set aside and its registrations are removed. The
  other plugins go on.
- The owner can switch a plugin off. Its window part is removed at once, its
  main part runs until the next start. Installing, removing and switching on
  take effect at the next start.
- A plugin can declare that it is off until the owner switches it on.

## Consequences

- A feature can be added or left out without a change to how the core works.
- Plugins are not contained. A faulty or hostile one can read and write what
  Drey's user can. The permissions in a manifest describe and do not restrict,
  and Drey's protections hold only for plugins that keep to the SDK.
- The SDK has to stay compatible, and it grows with each new need of a plugin.
- A plugin installed from a package can break at a minor version that removes a
  member it uses.
- Features of two plugins can only meet through a registry of the core.
- The window's security policy has to allow scripts from plugin folders
  ([ADR-0001](0001-electron-process-split-contextbridge.md)).
