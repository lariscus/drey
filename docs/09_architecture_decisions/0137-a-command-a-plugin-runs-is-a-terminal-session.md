# 0137. A command a plugin runs is a terminal session

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-16 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A ticket of Crew says under *How to try it* which commands show the result. The
owner wants to run one with a click, see its output under the step, stop it, and
move *the same run* into the Terminal panel when it asks something.

A plugin may not import another plugin or the core's main code
([ADR-0044](0044-runtime-plugin-system.md)). The Terminal plugin already owns the
shells: their process, their environment without Drey's variables, the question
at quit while something runs, and their end with their window
([ADR-0122](0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md)).
The owner's rule is that Drey leaves no hidden or detached process behind.

## Decision drivers

**Must**

- Drey leaves no hidden or detached process behind.

**Weighed.** No order of importance was recorded.

- One owner of processes, with one question at quit and one way to stop.
- The same run can move into the Terminal.
- The output can be shown under the step.
- What runs is checked.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments. A dash means that nothing was recorded.

| Driver \ Option | A | **The plugin starts it:** Crew's plugin starts the process itself and reads its output | B | **The window types it:** a Terminal tab opens and the command is typed into it | C | **A registry in the core:** the Terminal offers to run a command, and another plugin's main part hands it one |
|---|:-:|---|:-:|---|:-:|---|
| One owner of processes | 1 | A second one, with its own quit question and stop | – | not recorded | **★ 5** | The Terminal stays the only one |
| Run moves to the Terminal | 1 | There is no terminal to move | – | not recorded | **★ 5** | It is a terminal session from the start |
| Output under the step | – | not recorded | 1 | It cannot be read for the step | **★ 5** | The caller receives it |
| What runs is checked | – | not recorded | 1 | A free command goes to a shell unchecked | **★ 4** | The caller checks, the Terminal does not |
| **Total** | 2 | | 2 | | **★ 19** | |

The totals of A and B leave out two rows each. The missing scores could not turn
the order round.

## Decision

A command that a plugin runs for the owner is a session of the Terminal: the
Terminal plugin offers to run it through a registry of the core, and the other
plugin's main part hands it the command.

One owner of processes and the run that can move into the panel need exactly
this.

What follows for everybody who builds on it:

- The command runs as the owner saw it, on Windows in PowerShell and elsewhere
  in the user's own shell. PowerShell gets it encoded, so that no quoting can
  change what runs. It gets the user's environment without Drey's variables.
  The run reports the command's exit code.
- There is no time limit. Stop ends the command and its process tree.
- A run belongs to the window that started it. Only that window is offered Stop
  and can move it into the panel. It ends when the window closes, loads anew or
  crashes.
- At quit a run counts as something still running. The owner is asked, unless he
  has switched this question off, and the runs end either way.
- Only the Terminal plugin may offer to run commands. Any plugin's main part
  may hand one over. The core does not check who asks or what, and the Terminal
  checks only that the folder exists and that the window did not go away while
  the command was starting.
- The plugin that hands over a command answers for *what* runs.

For *How to try it*, Crew's plugin keeps these rules:

- Its main part reads the step from the ticket itself. The window sends the
  ticket, the number of the step and the text it showed, never a free command.
- The command runs in the ticket's copy of the repository, or else in the
  repository's own folder.
- A command on the block list for every writing agent
  (Crew's decision 0139) is not run. What
  is blocked only without network may run. A step with several commands, a very
  long one, or one with characters that cannot be seen is not run either.

That check looks for known words. A command written to hide what it does passes
it. It guards against accidents. The real protection is that the owner reads the
command, shown whole, before he clicks. That a click happened is checked by the
window alone.

*How to try it* also names changed files, and the text is written by an agent.
So a click on such a file never starts a program or a script. Project files are
the accepted exception, as the owner asked: they open in their own program,
which may run the project's build logic.

## Consequences

- Run needs the Terminal plugin, which is off by default. Without it a step only
  offers to copy the command.
- Under the step the output is plain text and only its newest part. A run moved
  into the panel is an ordinary tab with the newest part of what it had printed.
- A process that has cut itself loose from the run's process tree survives Stop.
- The plugin SDK offers one more thing to plugins' main parts.
