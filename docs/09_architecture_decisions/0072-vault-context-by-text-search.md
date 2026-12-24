# 0072. Notes for a question are found by text search, not by an embedding model

| **Status** | Superseded |
|---|---|
| **Date** | 2026-10-14 |
| **Decided by** | Owner |
| **Supersedes** | [ADR-0055](0055-semantic-vault-retrieval.md) |
| **Superseded by** | [ADR-0143](0143-the-model-searches-the-vault-itself.md) |

## Context

The Assistant answers questions about the owner's notes. For that, Drey
puts fitting sections of the notes into the request before the model sees
the question.

Since [ADR-0055](0055-semantic-vault-retrieval.md) these sections were
found by meaning. An embedding model, which turns a text into numbers so
that similar texts lie close together, ran on the owner's computer. Drey
kept the numbers of every section in an index of its own.

This did not hold up in use. The hits did not fit the question, and a
search for "einstein" did not find the note that contains this word. The
reasons lay in the method: only closeness counted and a literal match did
not, a small model is weak on names and single words, and a search always
returned its full number of hits, fitting or not.

It was also expensive to keep: a model to download, a slow build of the
index, a runtime for the model with special cases in the installer, and
about 700 lines of code for the index.

Two things had changed since [ADR-0055](0055-semantic-vault-retrieval.md). Drey already kept an index of all
sections for its search panel. And a model that can call tools now
searches and reads the notes itself, with other words if the first find
nothing.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A word that stands in a note finds that note.
- A note is also found when it uses other words for the same thing.
- There is little to ship, to build and to keep up to date.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Leave it as it is:** search by meaning, switched off by default | B | **Repair it:** better sections, a fitting limit for hits, text search added | C | **Own text index:** a full-text index of the Assistant (BM25) | D | **Existing text index:** the section index of the search panel |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Finds the word | 1 | "einstein" is not found | 4 | Found, through the added text search | 3 | Whole words only, weak on German compounds | **★ 5** | Also inside words: "einstein" finds "Einsteins" |
| Finds other words for it | 2 | Hits often did not fit | **★ 3** | A model this small stays moderate | – | not recorded | 1 | "Urlaub" does not find "Reise" |
| Little to keep | 1 | Model, runtime, own index | 1 | The same, plus text search | 3 | No model, but a second index | **★ 5** | Nothing new: the index exists and is kept fresh |
| **Total** | 4 | | 8 | | 6 | | **★ 11** | |

One score of C is not recorded. At most it would bring C level with D.

**Also considered:** a larger embedding model. It would probably rank
better, but building the index would take several times as long.

## Decision

The sections for a question are found by text search in the index the search
panel already keeps, and the embedding model is removed (option D).

*Finds the word* and *Little to keep* decided. The largest gain of the
repair (B) came from its text search, which needs no embedding model. So D
brings that gain without the cost. D finds no other words for the same
thing. That is left to the model, which can search again with its own tools.

What follows for everybody who builds on it:

- Drey has no embedding model and no index by meaning.
- The Assistant keeps no index of its own.
- What Drey finds is a first selection. A model with tools is told to
  search and read further.
- Saved chats are left out of the search, because a chat contains the
  question itself.

## Consequences

- Nothing is downloaded or built before the first question, and the
  installer gets smaller.
- A model that cannot call tools gets only the first selection. It misses
  notes that use other words than the question.
- The first selection needs the tags plugin, which keeps the index.
- An unsaved change in an open tab is not found.
- Plugins lose the interface for search by meaning without a new major
  version of the plugin interface. Only Drey's own plugins had used it.
