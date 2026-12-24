# 0092. Drey has one visible background process that outlives Drey only when the owner says so

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-08 |
| **Decided by** | Owner; how the program, the icon and the window run was chosen while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey ran two processes beside itself that nobody saw. The *tickets engine* keeps
the tickets of Crew, the part of Drey that runs coding agents, and served phones
while Drey was closed. The *fleet runner* started and watched the agents. A
third thing, Drey's MCP server, through which other programs use Drey (MCP is a
standard way for AI programs to call tools,
[ADR-0021](0021-mcp-vault-server.md)), ran inside Drey and ended with it.

This hid failures. On 2026-11-07 the owner could not switch on the Autopilot,
the switch that lets agents start by themselves, and nothing said why. Chats
also seemed to need the Autopilot. The owner ruled that invisible background
processes are not good, and wanted one process that ships with Drey, that
components can plug into, with a window of its own and an icon next to the
clock. It was also to serve Drey's MCP server.

Building it raised a further question: should a process outlive Drey at all
unless somebody asked for it? This changes where the runner and the engine live
(Crew's decision 0075,
Crew's decision 0088).

## Decision drivers

**Weighed.** No order of importance was recorded.

- The owner sees what runs and why it does not, and can stop it.
- Work can go on while Drey is closed.
- Nothing goes on after Drey unless the owner switched it on.
- A part that is not shown costs no memory.

## Options considered

### Should a process outlive Drey?

- **Drey stays in the taskbar** while agents run. Not chosen: closing Drey must
  then end the runs.
- **An optional service**, a process of its own that outlives Drey once it is
  switched on. Chosen.

### Where do the icon and the window live?

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Inside the service:** the service is a windowless Electron program | B | **In Drey:** a window or tab of Drey | C | **A small process of their own,** started by the service |
|---|:-:|---|:-:|---|:-:|---|
| Icon there while Drey is closed | **★ 5** | The service holds it | 1 | No icon exactly when the service matters | **★ 5** | Lives as long as the service |
| No memory for what is not shown | 1 | A browser engine stays, also with the icon hidden | – | not recorded | **★ 5** | Paid only while icon or window is shown |
| **Total** | 6 | | 1 | | **★ 10** | |

One score of B is not recorded. It could not bring B level with C.

## Decision

Drey has one background process, **Drey Service**, for everything that must go
on while Drey is closed. It ships with Drey, it is visible, and it outlives Drey
only when the owner switches that on.

The owner preferred an optional service: work can go on without Drey, and
nothing does so unasked. Icon and window live in a small process of their own,
so the service itself needs no browser engine.

**The process**

- There is one service for each user. Whoever starts one first looks for a
  running one.
- It runs under Drey's own program file, so there is nothing more to install.
- Drey starts it when something needs it. Windows starts it at sign-in when the
  owner switches that on, which also switches background mode on (see below).
- Drey and the phones are its clients. Closing Drey does not end it by force. It
  decides for itself when to leave. The owner can stop or restart it, and a
  newer Drey asks it to hand its work to a new service
  ([ADR-0145](0145-drey-service-is-dreys-a-plugin-adds-its-part.md)).

**What runs in it**

- The tickets engine, the Crew runner, a small web server for phones
  ([ADR-0086](0086-tickets-remote-access.md)) and the note tools of the agents
  ([ADR-0094](0094-vault-mcp-served-by-drey-service.md)). All four come from
  Crew, which puts them into the service as a *part*
  ([ADR-0145](0145-drey-service-is-dreys-a-plugin-adds-its-part.md)).
- Drey's MCP server for other programs belongs in the service too, as a part
  that Drey brings itself. This is not built yet: it runs inside Drey and ends
  with it.
- A component that crashes is started again on its own, and the service stays.
  This is not built yet: the components share one process, so a crash of one
  ends them all. An open Drey then starts the service again, at most three times
  in ten minutes and not after a start that failed. An agent program may outlive
  the crash for a while with nobody watching it.

**Visible**

- While the service runs, an icon next to the clock says whether it is well or
  has a problem. When the service has gone, the icon says so for a few seconds
  and goes too. The owner can hide the icon.
- The service has its own window. It shows each component with its state, the
  log, and every agent session with its instruction, its messages and its tool
  calls. There the owner can send a message, interrupt and resume. The output
  exactly as the agent program wrote it is meant to be there too. This is not
  built yet. Components that allow it can be restarted or stopped there.
- Closing the window keeps the service running. Stopping all sessions or ending
  the service from the icon asks first while sessions run.
- The icon and the window hold no state of their own. The icon starts no work by
  itself, and the window's page never gets the service's password.

**How long it stays**

*Background mode* is the setting that lets the service outlive Drey. It is off
by default.

- **Off:** the service leaves ten seconds after the last Drey has gone, or after
  two minutes if none ever came, and stops the running agents. When the owner
  closes Drey while work would end, Drey asks: stop it and quit, keep it running
  (which switches background mode on), or cancel. Nobody can ask after a crash
  of Drey or when Windows shuts down. An agent that waits for an answer is no
  reason to ask: its question stays.
- **On:** the service stays while a Drey is connected or a part gives a reason.
  Crew's reasons are an agent at work or waiting for an answer, an Autopilot
  that is on, and a paired phone that may connect. Crew's runner can also stay
  awake for up to 15 minutes after its last work. When no reason is left, the
  service waits another 15 minutes, or as long as the owner has set, and leaves.

A service without any part leaves at once.

## Consequences

- One place answers whether anything runs, and why not.
- Agents and phones can go on without Drey, if the owner wants that.
- Drey has a second program to find, to start and to replace after an update.
- With background mode off, closing Drey ends the agents.
- The icon costs memory. On one Windows development build the service took about
  70 MB, the icon about 200 MB and an open window about 90 MB more.
- The password lies in a file in the owner's folder. It keeps out web pages and
  other users of the computer, not a program that reads the owner's files.
- Start with Windows exists on Windows only.
