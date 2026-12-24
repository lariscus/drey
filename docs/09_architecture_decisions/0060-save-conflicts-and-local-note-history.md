# 0060. A save conflict is asked, and a replaced note is kept as a local version

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-10 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey overwrote the text of notes without a trace, in two ways.

A tab with unsaved changes won silently. A note changed on disk in the
meantime, by a sync client or another program, was overwritten by the next
save. On a synced vault (a folder of notes) that loses data. The file watcher,
which reports changes by others, is off by default
([ADR-0045](0045-optional-vault-file-watcher.md)), so nobody saw it either.

And many writers change notes without being confirmed line by line: the
Assistant, other AI programs, a renamed tag, a link update. The only way back
was the undo of an open tab.

Later two more cases showed the same loss. A phone saves notes through Drey
Service, a second program on the computer. Both compared the file's time and
then replaced the file, so two saves at almost the same moment were both
accepted and one text was gone. And a file that was not in the UTF-8 encoding
was read with letters lost, and a save wrote that text back.

## Decision drivers

No order of importance was recorded.

- No text is lost without the owner knowing.
- It works in the default setup, without a watcher.
- The vault stays a plain folder of plain files.

## Options considered

Where a conflict is noticed.

| Driver \ Option | A | **At the save:** compare the file with the state the tab started from | B | **By the watcher:** react to reports of changes |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: works with the watcher off | – | Not chosen: the default setup would keep losing data |

What the owner is asked.

| Driver \ Option | A | **Merge view:** choose block by block, edit the result | B | **One or the other:** keep mine or use the disk version | C | **Merge part of the editor library** |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: keeps both sides' work | – | Not chosen: loses one side when both changed different parts | – | Not chosen: a second editor in a dialog, without "both" as an answer |

Where earlier versions live.

| Driver \ Option | A | **Drey's data folder** | B | **Inside the vault** | C | **Git** |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: nothing syncs, the history cannot become a conflict | – | Not chosen: more to sync, and the history itself can conflict | – | Not chosen: a dependency and a `.git` folder in a plain folder |

A version of every save of the owner was not chosen: the habit of pressing
`Ctrl+S` would push the meaningful versions out of a limited list.

How two programs are kept apart.

| Driver \ Option | A | **Lock file per note** in Drey's data folder | B | **One writer:** all saves through one program | C | **Lock on the note** by the operating system | D | **Lock file beside the note** |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen by the owner | – | Not chosen: each program's saves would depend on the other running | – | Not chosen: others would see a locked note, and there is no portable way | – | Not chosen: sync and git would pick it up |

Writing without the lock when it cannot be taken was not chosen: that is the
silent loss again.

## Decision

A save that finds another state of the file than the one it was made for writes
nothing and asks, and the text that a write replaces is kept as a version
outside the vault.

Noticing at the save was chosen because it needs no watcher. The merge view and
a history outside the vault keep the text without adding anything to the vault.

What follows for everybody who builds on it:

- A save names the state of the file it was made for. If the file of a tab is
  another one now, the merge view shows the text on disk beside the own one.
  Drey never merges such a note without showing the result. If only the time
  differs and the text is the same, it saves without a question. A model that
  finds its file changed is refused and reads it again.
- Chat notes and drafts save themselves. Drey joins their typed text with the
  text on disk without a question.
- The check, the version and the replacement happen in one step under a lock
  for the note, which Drey and Drey Service share. If the lock cannot be had,
  nothing is written. Files outside every vault are checked too, but take no
  lock.
- The history lies in Drey's data folder, never in the vault. The writers of
  Drey and Drey Service that replace a note in a vault go through one guarded
  writer, which keeps the version. Not every one of them checks for a conflict
  first. A plugin that writes its files with an engine of its own, as Crew does
  with tickets, answers for them itself.
- The owner's own saves make at most one version in five minutes, a coding
  agent one per run as long as nobody else's version comes between, everybody
  else one each time.
- No versions: files that are not Markdown (text files outside every vault have
  them), chat notes, drafts, and notes over 2 MB. The history can be switched
  off. It is limited in days and in number per note.
- If a version cannot be kept, the owner's save goes on. A save from a phone or
  by a coding agent through Drey Service is refused.
- A restore puts the old text into the tab. The file changes only with the next
  save.
- A note or text file that is not UTF-8 is never replaced by text, not even
  after an answered conflict. Settings files that only Drey writes are not
  checked. Drey does not convert encodings.

## Consequences

- A save can be refused, and the tab then stays unsaved.
- Every replaced note costs a read of the old file and at most one small file.
- A file whose time did not change although its text did is not noticed. If a
  note of a vault is gone, that is no conflict: saving its tab creates it
  again. A file outside the vaults is not created again
  ([ADR-0054](0054-opening-files-from-the-os.md)).
- Two computers do not share a lock. A change from the other one is seen only
  when the sync client has delivered it.
- The history is no backup. It belongs to one computer and is gone with Drey's
  data folder.
- Not covered: the versions of a deleted note cannot be opened, attachments
  have none, and what other programs replace has none unless an open tab still
  holds the text.
