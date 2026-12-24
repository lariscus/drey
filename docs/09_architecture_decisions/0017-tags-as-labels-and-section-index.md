# 0017. Tags are free words in the note text, found through an index of sections

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | [ADR-0005](0005-tag-first-classification.md), [ADR-0006](0006-master-document-tag-mechanism.md), [ADR-0007](0007-on-save-tag-pipeline.md) |
| **Superseded by** | none |

## Context

A tag is a word with a `#` in front, which marks a topic. The first tag design
spread over three decisions:

- A typed known tag routed an entry without the model, and the model guessed
  only for text without a tag
  ([ADR-0005](0005-tag-first-classification.md)).
- Each tag had a master document that described it and collected a summary
  and a history ([ADR-0006](0006-master-document-tag-mechanism.md)).
- A save copied the inline tags into the frontmatter (the header block of a
  Markdown file) and appended each tagged entry to the master document of its
  tag ([ADR-0007](0007-on-save-tag-pipeline.md)).

In use this proved heavy. The whole tag system leaned on frontmatter, so the
header felt like mandatory bookkeeping. Much of the automation was never
finished or never sat right: new tags passed through an inbox, entries were
duplicated on purpose, and near-duplicate tags had only a one-time
confirmation as a brake.

What the owner wanted was to type a tag freely, to have existing tags
suggested, and to pull up every place where some tags and maybe some words
appear, as a list with links into the files.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Notes need no mandatory header.
- There is little automatic machinery and there are few undefined cases.
- A tag can be typed freely, and every place with it can be listed.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Keep the design:** routing, master documents and copies on save | B | **Tags as folders:** an overview file for each tag, and the model sums changes up the tree | C | **Labels and search:** tags are only text, and a search shows where they stand |
|---|:-:|---|:-:|---|:-:|---|
| No mandatory header | 1 | The whole system leaned on frontmatter | – | not recorded | **★ 5** | The header holds no tags |
| Little machinery | 1 | Much of it was never finished | 1 | Still too much, rename and conflicts undefined | **★ 5** | Nothing to route or copy |
| Type freely, list every place | 3 | Tags typed, places copied into one document | – | not recorded | **★ 5** | The list is computed on demand |
| **Total** | 5 | | 1 | | **★ 15** | |

Two scores of B are not recorded. At most they would not bring B level with C.

## Decision

Tags are free words in the note text, and Drey finds them through an index of
note sections that it builds from the files.

It does what was wanted with the least machinery. Nothing has to be declared,
copied or kept in step, so B, which also replaced the old design, lost for its
automation and its open cases.

What follows for everybody who builds on it:

- A tag is `#` followed by a letter, then letters, digits, `_` or `-`. It
  stands at the start of a line or after a space, is read without regard to
  case, and does not count inside code. `#task` is reserved for task lines.
- A tag may be nested with `/`, as in `#project/frontend`. This is only a
  naming convention, not a folder. A search for `#project` also finds it.
- There is no list of tags to maintain, no tag folders and no routing by tag.
  Frontmatter holds no tags, and a save adds no frontmatter.
- A section is the text from one heading to the next. The text before the
  first heading is a section too. The index holds every section, with and
  without tags, so a search for words also finds notes without a tag.
- The index is held in memory, one for each vault (a folder of notes)
  that is in use, and is never written to disk. It reads changed notes again after
  saves and other changes, and on a refresh
  ([ADR-0018](0018-manual-refresh-no-file-watcher.md)). Templates, prompts and
  files that git ignores are left out.
- The tags plugin owns the index. Other parts of Drey ask it through the
  search interface that the plugin registers.

## Consequences

- Frontmatter is optional. It no longer says what a note is about.
- No content is duplicated. The view of a topic is a search result, not a
  maintained file, so the written summary for each tag is gone.
- Much code for routing, merging and master documents is removed.
- A search looks at every section in memory, one after another. This was
  accepted as fast enough for the expected size of a vault.
- Each start of Drey reads all notes again.
- A tag that nobody used before cannot be wrong, but near-duplicates can
  arise. They are merged by renaming a tag.
