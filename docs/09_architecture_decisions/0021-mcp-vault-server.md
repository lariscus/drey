# 0021. Drey offers its note tools to other programs over MCP and asks before they change a note

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-08 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner wanted an AI program, such as Claude Desktop, to read, search and
change the notes, with a regular expression (a text pattern) to narrow down
search results. The Assistant inside Drey was to use the same abilities in a
chat, instead of seeing only the open document. A *vault* is a folder of
notes.

MCP, the Model Context Protocol, is a standard way for AI programs to call
tools. Some MCP clients start the server as a subprocess and talk to it over
standard input and output (*stdio*). Others connect over the network with
HTTP. Drey's rule of having no server is about the data: the notes are files
on disk. A port that listens is still a real departure from it.

A change made by a model also needs a rule for who allows it.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Clients that start a subprocess can connect.
- Network clients can connect.
- No port is open unless the owner wants one.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Stdio only:** the client starts the server | B | **HTTP only:** clients connect to a port | C | **Both:** HTTP, switched on separately, and stdio |
|---|:-:|---|:-:|---|:-:|---|
| Subprocess clients | **★ 5** | Made for them | 1 | They expect stdio | **★ 5** | Served by stdio |
| Network clients | 1 | No network way | **★ 5** | Made for them | **★ 5** | Served by HTTP |
| No unwanted port | **★ 5** | No port | 1 | Always a port | 3 | A port only when switched on |
| **Total** | 11 | | 7 | | **★ 13** | |

For changes by a model the owner decided: every change is confirmed, with a
switch in Settings that skips the question.

## Decision

Drey has an MCP server for the vault tools, reachable over HTTP and stdio,
and a change that a program makes is shown to the owner before it is written.

Both ways are needed, because the two kinds of clients cannot use each
other's way. The HTTP port is a second switch on top of the server's own
switch, because it is a listening socket.

What follows for everybody who builds on it:

- There is one set of vault tools. The server and the Assistant use the same
  code, so there is no second way to write. The Assistant has its own
  switches and write rules
  ([ADR-0063](0063-mcp-client-and-assistant-tool-groups.md),
  [ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)).
- A connected program reaches all vaults of the open workspace, or all
  registered vaults where there is no workspace, and not only the active one. It
  may name a vault. Private folders, denied folders and secret files are
  closed to it ([ADR-0141](0141-one-read-point.md)).
- The server and the port are off until the owner switches them on. The port
  listens only on the same computer and refuses web pages from elsewhere.
- The stdio way is a small script that the client starts and that passes each
  message on to the HTTP port.
- A change of text is shown before and after. A move is asked too. A deletion
  is always asked. With no window, or no answer in two minutes, the answer is
  no.
- A switch in Settings lets programs write without asking. It is off by
  default.
- The protocol itself comes from the official MCP library
  ([ADR-0063](0063-mcp-client-and-assistant-tool-groups.md)).

## Consequences

- External programs and the Assistant gain the same abilities from one piece
  of code.
- A client needs a running Drey with the port switched on, also for stdio.
- The port has no password. Any program on the computer that reaches it can
  read open folders and ask to write.
- Tools that a plugin adds to the server are neither confirmed by it nor judged
  by the access rules.
- With the question switched off, a model can overwrite notes without review.
- Comments are kept beside the notes, and a program adds them without a
  question.
- Drey learns of a change made by a tool right away, although it does not
  watch the files by default
  ([ADR-0018](0018-manual-refresh-no-file-watcher.md)).
- A search by regular expression alone reads the files one by one. That suits
  a personal vault and is no general search index.
