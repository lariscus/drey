# 0094. The note tools of Crew's agents run in Drey Service, so an agent has them while Drey is closed

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-08 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Crew, the plugin that runs coding agents, starts an agent program such as Claude
Code for a ticket. Such a start is a *run*. The agent often needs the owner's
notes, for example to read a concept or to write a document. It should reach
them through Drey's note tools
([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)), so that Drey can
limit and record what it does.
Crew's decision 0075 had
promised this, but no agent had such tools yet.

Agent programs take foreign tools over MCP, a standard way for AI programs to
call tools. Drey already had an MCP server
([ADR-0021](0021-mcp-vault-server.md)), but it runs inside Drey and ends with
it. Runs go on when Drey is closed. They live in Drey Service, the background
process beside Drey
([ADR-0092](0092-drey-service-the-shipped-background-process.md)).

A run also works with nobody in front of the screen. It cannot wait for a click
on a question.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A run has the note tools whether Drey is open or not.
- There is one implementation of the note tools, so two cannot drift apart.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **In Drey Service, with the shared tools:** the code of the note tools moves to a place both processes use | B | **Drey's own MCP server:** agents connect to the running Drey | C | **Tools of their own in the service:** written anew over the interface the phones use for notes |
|---|:-:|---|:-:|---|:-:|---|
| Works with Drey closed | **★ 5** | The service outlives Drey | 1 | A run would fail when Drey is closed | **★ 5** | The service outlives Drey |
| One implementation | **★ 5** | The same code in both processes | **★ 5** | The same server | 1 | Two versions of one contract |
| **Total** | **★ 10** | | 6 | | 6 | |

**Also considered:** the service hands a write to Drey while Drey is open. The
owner saw this and did not choose it. No reason was recorded then. Looked at
again in December 2026, it was turned down because a write would need an open
Drey.

**The price of A,** known when it was chosen: a write does not pass through a tab
that is open in Drey.

## Decision

Drey Service serves the note tools to the agents of Crew, with the same code that
Drey uses itself (option A). It is the only option that meets both drivers.

The tools belong to Crew's part of the service
([ADR-0145](0145-drey-service-is-dreys-a-plugin-adds-its-part.md)). Drey's MCP
server for other programs is not touched by this.

**What an agent gets**

- Tools to list, search, read, edit, write and move, and those for comments
  ([ADR-0113](0113-comments-and-suggestions-as-mrsf-sidecars.md)). There is no
  tool to delete a file.
- The tools of the workspace memory come over the same connection
  (Crew's decision 0127).
- An agent program that takes no MCP server over HTTP runs without these tools,
  and so does every program when the server could not start. The record of the
  run says so.

**What it may read and write**

- A run belongs to the workspace of its ticket
  ([ADR-0116](0116-the-workspace.md)). Through the note tools it reads the
  folders of this workspace and no others. Without a workspace, or when the
  workspaces cannot be read, it reaches no notes.
- It changes files only in the main folder of the workspace. Its profile must also
  allow it to change notes, and the run must not be read-only, as a review is.
  The workspace alone does not decide, because a profile that only reviews or
  tests would then get the right to write too.
- Comments are an exception. Every run may add, answer and resolve them in the
  folders it reads, also a read-only one, because the note itself stays as it
  is. A folder that the workspace holds as *Read only* takes no comments either.
- A move counts as writing, because it also changes the links in other notes. A
  folder that the owner has marked, or that holds a marked one, is not moved,
  because the service cannot carry the mark along.
- Crew has no rule of its own for private folders. At every call it asks Drey's
  read point, the one place that judges every reader
  ([ADR-0141](0141-one-read-point.md)). An agent counts
  as a reader that is not trusted, so *Private* and *Deny* folders are closed to
  it, and so are secret files and those on a *Never read* list. A folder counts
  under every name it has, also when a link leads to it. If the read point has no
  answer, the call is refused.
- After a move Drey still corrects the links in closed notes. The agent is not
  told.
- The folders of the tickets and of the chats, and folders whose name starts with
  a dot, are never served.
- The rights are read anew at every call. What the owner grants or takes back
  applies to the next one. While Drey is closed, the service goes by the lists of
  folders that Drey sent last.
- Nobody is asked. A call that is not allowed returns an error text, and the
  model goes on with it.
- The memory has rules of its own. A run without a known workspace gets none.
  Every other run may store an entry in the memory of its workspace, also a
  read-only one and also where the memory lies in a closed folder. In that case
  it is told nothing of what lies there.

**How the service knows who calls**

- Each start of an agent program gets a random token of its own. It stands for
  the run, its profile and its workspace, and it ends when the program ends. A
  call without a valid token is refused.
- The list of valid tokens holds only hashes, values from which a token cannot be
  calculated. It is never stored, because no agent program is taken over by a
  later service.
- The token is not put on the command line, which other programs can read, nor
  into the working copy of the code, where an agent could commit it. Claude Code
  gets it in a file in the folder of the run, which the service removes when the
  program ends. The other agent programs get it in the message that opens their
  session.
- The server listens on this computer only and turns away requests from web pages
  of other addresses.
- These tokens are not the ones of paired phones
  ([ADR-0086](0086-tickets-remote-access.md)).

**What a write keeps**

- A note that changed since the agent read it is not overwritten. The agent is
  told to read it again.
- A write takes the same lock as a save in Drey. Where
  [ADR-0060](0060-save-conflicts-and-local-note-history.md) keeps versions, the
  replaced text goes into the note's local history first. If the lock or the
  version cannot be had, the note is not changed.
- While the service does not know where the history of a folder lies, it replaces
  and moves no note there. It still writes new notes, files that are not notes,
  and comments, and then without Drey's lock.

**What is recorded**

- Every call is a line in the record of the run: the tool, the profile, the
  file, whether it was allowed, refused or failed, and how long it took.

## Consequences

- An agent can work with notes while Drey is closed.
- A new note tool is written once. Drey and the agents both get it.
- An open tab in Drey does not take part in the write. Drey hears of the change
  and loads the note again. A tab with unsaved text is marked as changed on disk
  instead. An agent never sees text that is not saved yet.
- The limits hold for these tools only. An agent program can also open files by
  itself. What holds it back there is decided elsewhere
  (Crew's decision 0139), and such a write
  leaves no version in the local history.
- The tools run in the same process as the runner. While the service is down, no
  run is started and there are no note tools.
- The tools and the judgement of folders are Drey's, the tokens and the
  profiles are Crew's. A change of the shared tools has to keep both working.

**Look at it again when** writing past an open tab causes trouble in practice.
The service could then hand a write to Drey while Drey is open.
