# 0001. The window has no Node access and reaches the system only through one typed bridge

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-05 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey is built with Electron. An Electron application has a *main process*,
which may use the file system and the operating system, and a *renderer*,
which is the web page inside a window.

The app needs access to the files of the vault (the folder of notes), an HTTP
client for a language model on the owner's computer, and functions of the
operating system such as a global hotkey, a tray icon and popup windows. A
sandboxed web page can do none of this on its own.

Electron's shortcut is to give the renderer Node access, so that it calls
these functions itself. Then every bug in the page, and any pasted or
rendered content from elsewhere, runs with full access to files and
processes. There is no boundary between showing notes and reading or writing
any file.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A fault or foreign content in the page cannot reach files and processes.
- A new feature needs little wiring.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Node in the page:** the renderer calls Node and Electron itself | B | **Bridge:** the renderer is isolated and asks the main process through a fixed interface |
|---|:-:|---|:-:|---|
| Boundary | 1 | Every bug has full access to files and processes | **★ 5** | The page reaches only what the interface offers |
| Little wiring | **★ 5** | Simpler to set up | 2 | Each feature needs a channel, handler and type |
| **Total** | 6 | | **★ 7** | |

## Decision

The renderer gets no Node access, and it reaches the system only through one
typed interface that the main process answers.

The boundary counts more than the extra wiring. Giving the page Node access
is simpler, but it leaves no protection at all.

What follows for everybody who builds on it:

- Every window that Drey opens is sandboxed, has context isolation (its
  scripts do not share their world with the script that builds the bridge)
  and has no Node access.
- In the main window, the *preload* script, which runs before the page,
  offers the page one object, `window.dreyApi`. It hands out no raw message
  channel.
- File and model access happen outside the page. The requests and answers of
  the core have types that both sides share, defined in one place. Plugins
  send their own requests over channels that the core provides.
- The page of the main window carries a Content-Security-Policy, a rule the
  browser enforces about what a page may load and run. Scripts come only from
  Drey and its plugins. Inline script and `eval` are blocked, and a script
  can open no network connection.
- Plugin code that runs in the main page follows the same rules. It reaches
  the network through the plugin's part in the main process. A page of its own
  that a plugin shows in a frame is not covered by this policy.

## Consequences

- A new ability, such as reading a file or calling a model, needs an entry in
  the interface, a handler and a type.
- A bug or injected HTML in a note cannot reach outside what the interface
  offers. The interface itself includes strong abilities, so this limits the
  damage and does not remove it.
- The compiler keeps both sides in step on the shape of requests and
  answers.
- The removal of unsafe HTML is no longer the only protection: markup that
  gets through still cannot run a script.
- The policy still allows inline styles, which the user interface and the
  editor need, and pictures from the web, which notes may show.
- A plugin's main part is trusted code with full access
  ([ADR-0044](0044-runtime-plugin-system.md)). The boundary protects against
  the page, not against a plugin.
