# 0054. A file outside the vaults opens in place, and the main process decides which files the window reaches

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-23 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A Markdown file could be opened only from inside a vault, a folder of notes
that Drey knows. A double click on such a file in the Windows Explorer did
nothing: Drey was not offered for it and did not read the files it was started
with.

Two facts limit the answer. Every document in Drey was addressed by its vault
and its path inside it, and a file from anywhere else has no vault. And the
window must not read arbitrary files
([ADR-0001](0001-electron-process-split-contextbridge.md)): it has no file
access of its own and asks the main process, the part of Drey with full
rights. A plain "read this path" request would give it that access back.

## Decision drivers

**Must**
- The window cannot read or write whatever path it likes.

**Weighed.** No order of importance was recorded.

- Drey behaves like a default editor: saving changes the file that was opened.
- Opening a file changes nothing else.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Read only:** a tab that only reads; "Save as" makes a copy | B | **In place:** a tab that saves back to the same file | C | **Add a vault:** offer to add the folder as a vault | D | **Copy in:** copy the file into the active vault |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Like a default editor | 2 | Cannot save the file | **★ 5** | Saves where it came from | – | not recorded | 1 | Changes go into a copy |
| Nothing else changes | **★ 5** | The file is never touched | **★ 5** | Only the opened file | 1 | Each double click changes the list of vaults, with a dialog | 1 | Duplicates the owner's data unasked |
| **Total** | 7 | | **★ 10** | | 1 | | 2 | |

One score of C is not recorded. At most it would bring C to 6, still behind B.

## Decision

A file that the system hands to Drey and that lies in no vault of the open
workspace opens in a tab of its own that saves back to the file, and the main
process lets the window reach only files that it admitted itself.

Option B behaves like a default editor. It reaches no more than A: a file can
be written only if it can also be read.

What follows for everybody who builds on it:

- Drey offers itself for `.md`, `.markdown`, `.mdx` and `.txt`. The installed
  app registers these types, the portable Windows build does not.
- A file inside a vault of the open workspace opens as an ordinary note.
- The window names a path, and the main process serves it only if it admitted
  it: handed over by the system, listed from a plain folder of a project, or
  noted by Drey itself beside unsaved text. Such files have one of the four
  types and at most 50 MB.
- A plugin's main process code may claim a file, and then saves it itself. A
  file that it claims as read-only may have any type. It is served as text
  only and at most 5 MB. A secret file, one on the list of files that are never
  read, is refused, and so is a hard link, a second name for a file that lies
  elsewhere. Drey never saves such a file and gives its text to no model.
- Drey's own save never creates the file again if it is gone. If another
  program has changed the file, Drey asks, and the replaced text is kept as a local version
  ([ADR-0060](0060-save-conflicts-and-local-note-history.md)).
- This way of saving never writes into a vault of the open workspace, nor into
  a folder that any workspace marks *Read only*.
- Nothing is added to the file, and none of the steps of a note save runs.
- After a restart such a tab comes back only if it holds unsaved text or a
  plugin claims the file.
- Files that Drey is started with wait until the window asks for them. Later
  ones are sent to it. Sending them at once was rejected, because the window
  may not be listening yet.

## Consequences

- A text file opens and saves from anywhere without setting up a vault.
- Windows lets no app make itself the default. The installer adds Drey to
  "Open with". It also takes the default for the four types where the owner
  never chose a program, so a `.txt` file may start to open in Drey.
- Such a file gets no index of tags or tasks and no images by relative path.
- It is written in place and without a lock, so a power cut during a save can
  leave it incomplete.
- A file dragged from outside into the window does not open.
