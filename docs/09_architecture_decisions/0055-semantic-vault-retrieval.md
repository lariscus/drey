# 0055. The Assistant finds note sections by meaning, with an embedding model inside Drey

| **Status** | Superseded |
|---|---|
| **Date** | 2026-09-27 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | [ADR-0072](0072-vault-context-by-text-search.md) |

## Context

The Assistant reached a whole vault only in two ways. The owner attached files
by hand, and so had to know which ones. Or the model searched and read with
tools, which small local models did badly and which filled the request with
every round.

The owner's daily notes are ordered by date, rarely tagged, and a topic is
spread over many days. He runs small local models and wanted as little context
per question as possible.

An *embedding model* turns a text into numbers, so that texts with similar
meaning lie close together. The app had no native modules (code compiled for
one system) then, so packaging needed no rebuild step.

Plugins may not call each other ([ADR-0044](0044-runtime-plugin-system.md)), so
the search had to live in the Assistant, the one part that used it.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Questions over the whole vault with a small, fixed context.
- No dependence on a model that can use tools.
- No native modules and no database.
- Nothing larger than its one use, the Assistant, needs.

## Options considered

How the Assistant reaches the whole vault.

| Driver \ Option | A | **As before:** attached files and tools | B | **Search by meaning:** the closest sections are put into the request |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: needs tool skill or knowing the file | – | Chosen: small context, no tools needed |

Where the numbers are kept.

| Driver \ Option | A | **A vector database** (`sqlite-vec`), as the roadmap had sketched | B | **One file per vault**, compared one by one |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: the first native module, and a database | – | Chosen: fast enough for a personal vault |

## Decision

When the owner switches the *Vault* choice on, Drey puts the few note sections
closest in meaning to the question into the request. The embedding model runs
inside Drey and knows several languages, because the notes are in German. There
is no database.

What followed for everybody who built on it:

- The unit found was a section under a heading. The index held no text. The
  text was read fresh for each answer, so an old index could rank badly but
  never showed old content.
- The sections went with the current question only. Later turns carried only a
  line that said what was used. A search without a result said why.
- Saved chats were left out, because they repeat the question itself.
- The owner could choose which of the vaults were searched. The search panel
  and programs connected over MCP (a protocol for tools) later used the same
  search.

## Consequences

- The Assistant reached the whole vault with little context.
- The embedding model was downloaded once from a public service on the
  internet, and the first index took a while to build.
- A runtime for the model came with Drey, with stand-ins for two native parts
  of its library.
- A changed embedding model made the index useless until it was rebuilt.
