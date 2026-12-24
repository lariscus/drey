# 0018. Drey reads outside changes on a refresh and does not watch the folder by default

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A vault is a folder of notes. Other programs can change its files while Drey
runs. A file watcher is a component that gets told about such changes by the
operating system.

The roadmap had planned one. It was to tell apart a change of only the
frontmatter (the header block of a Markdown file), a change of the body and a
new file, to feed the tag index, and to raise conflicts.

Two things then changed. With
[ADR-0017](0017-tags-as-labels-and-section-index.md) frontmatter became thin,
so there was no change of only the frontmatter left to detect, which had been
the main reason for the watcher. And the tag index is rebuilt from a plain
read of the files, so showing what is on disk is one single operation.

## Decision drivers

**Weighed.** No order of importance was recorded.

- There is little to build and to maintain, especially where errors are easy
  to make.
- Outside changes are noticed.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **File watcher:** Drey is told about each change and updates itself | B | **Refresh:** Drey reads the files again after its own writes and when the owner asks |
|---|:-:|---|:-:|---|
| Little to build | 1 | Own writes to filter out, delays, start and stop | **★ 5** | One operation that exists anyway |
| Outside changes noticed | **★ 5** | At once | 1 | Not before the next refresh |
| **Total** | **★ 6** | | **★ 6** | |

## Decision

Drey does not watch a vault folder by default. It brings the file tree and its
indexes up to date after its own writes, and reads outside changes when the
owner refreshes.

*Little to build* decided. The totals are level, but Drey is a tool for one
person on one machine, where late news of an outside change was accepted.

What follows for everybody who builds on it:

- A refresh is a full one: the file tree, the indexes of the plugins and the
  open tabs without unsaved text follow the disk.
- A part of Drey that writes files tells the rest of Drey about them. It does
  not rely on anybody watching the folder.
- A watcher is an addition on the same path, which the owner switches on
  ([ADR-0045](0045-optional-vault-file-watcher.md)).

## Consequences

- With no watcher, a change by another program stays unseen until the next
  refresh. An open tab may show an old text until then.
- A save does not overwrite such a change unasked
  ([ADR-0060](0060-save-conflicts-and-local-note-history.md)).
- There is nothing to filter, delay, start or stop unless the owner switches
  the watcher on.
