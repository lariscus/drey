# 0006. Each tag has one master document that describes its topic

| **Status** | Superseded |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | [ADR-0017](0017-tags-as-labels-and-section-index.md) |

## Context

The folders of a vault were not fixed in advance. They grew with the topics,
and each topic was named by a tag such as `#sailing`. Each topic needed one
anchor: the thing that completion lists, that a model reads to sort entries,
that opens as an overview, and that a summary is written into.

The older idea of a separate glossary was folded into this anchor. The
specification had fixed the choice.

## Decision drivers

No drivers were recorded beyond the reasons in *Options considered*.

## Options considered

| Driver \ Option | A | **A glossary store:** topics kept in a store of their own | B | **A database table** for each tag | C | **A plain file** for each tag |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: no store of Drey's own was wanted. The glossary became part of the file | – | Not chosen: no database was wanted | – | Chosen: one readable file, editable outside the app |

## Decision

Each tag has one Markdown file of the type *master* that holds what Drey knows
about the topic (option C).

What followed for everybody who built on it:

- Its properties block at the top named the kind of thing (topic, person,
  team, project or term), a one-sentence description for the model, the tag it
  owned, and other spellings that completion should match.
- Its text had three fixed parts: a summary, the only part a machine might
  overwrite, and only when the owner pressed a button, free context, which no
  automation touched, and a history in order of time.
- A small topic's file lay at the top of the vault. A grown one was to become
  the index file of a folder for that topic, and the other notes in that folder
  were to belong to the topic without naming it. This move was put off and not
  built with this decision.
- The folders for daily notes and templates were no topics.

## Consequences

- A topic was one file that could be read and edited anywhere.
- The list of topics for the model was derived from these files and not kept
  twice.
- Two files could claim the same tag by hand editing. The one read last won.
- A tag without such a file could be completed, but no entry could be sent to
  it.
