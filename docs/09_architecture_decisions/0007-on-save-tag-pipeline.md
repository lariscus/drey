# 0007. Saving a note collects its tags and copies tagged entries to their topics

| **Status** | Superseded |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | [ADR-0017](0017-tags-as-labels-and-section-index.md) |

## Context

The specification asked for two things on every save: the tags typed in the
text are merged into the list of tags in the note's properties block at the
top, and the date of the last change is updated. It gave this job to a watcher
that notices changed files. No such watcher existed.

The specification also said that a note's main tag decides its place, with one
place only. For daily notes the owner refined this. The daily note stays where
it is, and each tagged entry is also needed with its topic
([ADR-0006](0006-master-document-tag-mechanism.md)).

## Decision drivers

No drivers were recorded beyond the reasons in *Options considered*.

## Options considered

Where the work on save happens.

| Driver \ Option | A | **In the window:** the editor merges the tags, then writes | B | **In the main process**, behind one save call (the process that may touch files) |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: the properties block would have two owners | – | Chosen: copying needs the tag list held there, and a later watcher can use the same path |

How an entry reaches its topic.

| Driver \ Option | A | **Move** the note to the place of its main tag | B | **Append a copy** to the history of the topic's master document |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: the daily note keeps its content | – | Chosen: the daily note is the timeline, the master document the view by topic |

## Decision

Saving a note goes through one call in the main process, which updates tags and
date and appends a dated copy of each entry with a known tag to the history of
its topic.

What followed for everybody who built on it:

- A file without a properties block was written exactly as it was.
- Only the tags and the dates were written. A missing creation date was added.
  All other properties, with comments and style, stayed.
- Daily notes and templates kept their list of tags as it was. Only their date
  of the last change was updated.
- Each copy carried a hidden mark of its source, so that saving again did not
  append it twice.
- The rules for tags, dates and copies lived in shared code without file
  access, where they could be tested. The main process only ordered the steps.

## Consequences

- Text was duplicated on purpose. The one-place rule meant files, not text.
- Tags and date changed only on a save inside Drey, not after a change from
  outside.
- After a change from outside, the list of tags and an open master document
  could be out of date until they were read again.
- The editor took over the rewritten text after each save.
- The main process got a new library for the properties block.
