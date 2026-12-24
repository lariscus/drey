# 0130. The owner marks folders, and Drey's core judges every path a model wants against these marks

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-10 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A workspace is the set of folders the owner opens for one area of work. Each of
these folders, for example the notes folder or a repository, is a source of the
workspace.

At the time of the decision, what Pia, Drey's companion, could read was chosen by
a switch on the input field, for whole vaults. On the phone there was no such
switch, and she read every vault. A single folder could not be closed, and a
hosted model saw what a local one saw.

Text reached a model in two ways: a tool that reads, and text that Drey put into
the request before any tool ran, such as an attached file. There were several
tools and screens that read, and they did not check the same things.

## Decision drivers

**Must**

- Access is enforced inside Drey, not through the file system.

**Weighed.** No order of importance was recorded.

- One folder can be closed on its own.
- The rule is the same on every way to a model.
- A model with tools can work well with a refusal.

## Options considered

The owner required that Drey enforces the access itself and not through the file
system, so permissions of the file system were out. No other options were
recorded.

## Decision

The owner marks folders in the workspace, and Drey's core decides for every path
a model wants whether these marks allow it, before the file is touched.

A check in one place inside Drey meets the drivers: it closes a single folder,
and every way to a model asks the same rules. Parts of Drey such as Crew apply
the decision and do not make their own.

| Mark | Who may read the folder |
|---|---|
| *Allow* | every model. A folder without a mark is read the same way, unless the workspace file sets another default |
| *Private* | only a connection to a model that the owner trusts ([ADR-0138](0138-private-is-a-connection-flag.md)) |
| *Deny* | nobody |

- A mark lies on a source or on a folder inside it and covers everything below.
  The deepest mark counts.
- The marks are part of the workspace file, so they travel with the workspace.
- The note tools are one set for all of Drey
  ([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)), and they judge
  every file there. Attached files, open tabs and other ways to a model ask the
  same rules ([ADR-0141](0141-one-read-point.md)).
- A path is judged by its name and by where a link on it really leads. A path
  that climbs out with `..` is refused.
- What may not be read may not be written, moved or deleted by a model either.
- Listings and searches leave closed files out and name the closed folders. A
  refusal names the folder and never carries content.
- The Assistant and Pia are told which folders are open and which are closed,
  by name only.
- When the Assistant answers a comment or reviews a note, it reaches that one
  note only, whatever the workspace opens.
- Secret files, such as keys and `.env` files, and files the workspace lists as
  *Never read* are closed whatever the mark says.
- A file with a second name on disk (a hard link) is refused where Drey reads it
  for a model, an agent or a device. Drey cannot tell what the other name is. The
  owner's editor opens it as usual.
- For a folder that two workspaces hold, the open one decides for the Assistant,
  Pia and connected programs. The *Never read* lists are added up.
- Without any workspace there are no marks. Secret files stay closed.

An agent of Crew, the part of Drey that works on tickets, is judged more
strictly. *Deny* and *Private* are closed to it, and the closed folders of all
workspaces are added up. Everything inside a closed folder is closed to it,
even a folder marked *Allow* or a source of its own. A run does not start when
it could not avoid a closed folder. Secret files and *Never read* files are
closed to every run, even if a build needs them.

## Consequences

- The note tools share one check, but each tool has to call it. A new note tool
  or another new way to a model has to ask the rules too.
- An agent is a program of its own and opens files itself. Drey tells it what
  is closed and gives rules to the programs that take them, but a script can
  get around them (Crew's decision 0139,
  Crew's decision 0099).
- A listing follows the links it shows, so that it does not name what lies in a
  closed folder. That costs a system call for each link and each folder.
- A mark on a whole source does not reach another source that lies inside it.
- Counting the names of a file refuses some harmless files too, such as a note
  the owner linked himself.
- A plugin that puts note text into a request by itself is judged only if it
  asks.
- Not judged: what Pia reads of tickets, of her own memory and profile, and of
  the memory of the workspace. Tickets and that memory lie in `.drey` in the
  main folder and stay readable for her when the main folder is closed.
