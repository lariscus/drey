# 0122. Shells run through node-pty in a process of their own, and the window names only a profile and a folder

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-26 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner wants real shells inside Drey: PowerShell, cmd, WSL and Git Bash, with
colours and full-screen programs such as editors in the terminal. A plain pipe
to a program cannot give this. It needs a pseudo terminal, which makes the
program believe that a person sits in front of it. On Windows this is ConPTY,
and from Drey's runtime, Node, it means a native module, that is, compiled code.
Drey had none, and its packaging assumed that nothing has to be compiled.

A shell can do everything its user can. The risk is not the owner who types, but
something else that drives the shell: a taken-over window, a cloned vault that
defines what runs, a model, or Drey's own settings leaking into the shell.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Programs behave as in a real terminal.
- Nothing has to be compiled, and the library is well kept.
- A crash or a flood of output does not harm the process that saves notes.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

### How a shell gets a terminal

| Driver \ Option | A | **node-pty:** Microsoft's library, used by VS Code, with ready-built binaries | B | **Plain pipes:** the means built into Node | C | **A repackaged node-pty:** `@lydell/node-pty`, small packages per platform | D | **Older ready-built forks** |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Real terminal | **★ 5** | Pseudo terminal | 1 | No colours from most programs, no full screen | **★ 5** | Same code | – | not recorded |
| Nothing to compile, well kept | **★ 5** | Ready-built, holds across runtime versions | **★ 5** | No native code | 3 | One person redistributes a beta line | 1 | Behind the original, tied to runtime versions |
| **Total** | **★ 10** | | 6 | | 8 | | 1 | |

The missing score of D cannot lift it above A. C is the fallback if trimming
the package of A proves awkward.

### Where the library runs

| Driver \ Option | A | **In the main process** | B | **In a process of its own** |
|---|:-:|---|:-:|---|
| No harm to saving | 1 | A native crash or a flood freezes or ends it | **★ 5** | Only that process is hit |
| **Total** | 1 | | **★ 5** | |

**Also rejected:** ConPTY files that node-pty brings along, in place of those of
Windows. The library calls this experimental.

No other options were recorded for the rules on who may start what.

## Decision

Drey uses node-pty, runs it only in a separate process, and lets the window name
a profile and a folder, never a command line.

node-pty gives a real terminal without compiling anything on Windows. The
separate process keeps a native crash away from the process that saves notes.
The narrow request answers the risk that something other than the owner drives
a shell.

1. **The library.** On Windows, Drey uses the ConPTY that comes with Windows.
2. **The process.** It starts with the first shell. After a crash it is started
   once more; after a second crash the terminal stays off until Drey starts
   again. When Drey quits, the shells end with it.
3. **What may start, and where.** A profile is a shell that can be started: a
   program with its arguments. Profiles come from this computer only: the
   system's shells, what installed programs such as Windows Terminal and Git
   offer, and the owner's own, which the settings page stores on this device.
   Never from a vault or a workspace definition. The folder, with links
   followed, lies in a folder of the open workspace or in the home folder. An
   own profile may set a folder elsewhere and variables of its own, because the
   owner wrote it. Commands of other plugins run as such sessions too, checked
   by the plugin that hands them over; their folder only has to exist
   ([ADR-0137](0137-a-command-a-plugin-runs-is-a-terminal-session.md)).
4. **The environment** is the user's own without Drey's variables.
5. **A session belongs to the window that started it.** Only that window can
   use or end it, and it ends when the page of the window goes.
6. **No model touches a terminal.** No tool and no context of a model reads or
   writes one, and the plugin makes no network call. What a program in the
   shell does is the owner's action.
7. **Off by default.** The owner has to switch the plugin on
   ([ADR-0044](0044-runtime-plugin-system.md)).
8. **Output** is collected into batches, and a program is paused while too much
   of its output is not yet processed.

## Consequences

- Drey has a native module. The package grows by about 2 MB, and its files have
  to lie outside the application archive. A build for Linux compiles it.
- A new boundary of trust: a plugin that runs programs. A taken-over window
  could write itself an own profile. It gains nothing, because it could already
  type into a shell. A vault cannot.
- Each new way to start something needs its own check in the main process.
- Telling whether a program runs in a shell works on Windows only.
- After a hard end of Drey, shells may live on for a while.
