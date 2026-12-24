# 0143. The model searches the notes itself, and Drey selects none beforehand

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-20 |
| **Decided by** | Owner |
| **Supersedes** | [ADR-0069](0069-agentic-vault-exploration.md), [ADR-0072](0072-vault-context-by-text-search.md) |
| **Superseded by** | none |

## Context

Until now two ways led from the owner's notes into a request to the model.
Drey itself added sections that contain words of the question, found by
text search ([ADR-0072](0072-vault-context-by-text-search.md)). And a model
that can call tools searched and read the notes on its own.

The first way put text from notes into a request without anybody asking for
that text.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The model searches deliberately.
- As few ways as possible carry text from notes into a request.

## Options considered

No other options were recorded.

## Decision

The model searches the notes itself with its tools, and Drey adds no
sections to a question beforehand.

A deliberate search was preferred, and one way less carries text from notes
into a request.

What follows for everybody who builds on it:

- Every turn of the Assistant on this computer can search all vaults of the
  open workspace. What it may read there is decided by the owner's access
  rules.
- Drey still has no embedding model and no index by meaning. The reasons in
  [ADR-0072](0072-vault-context-by-text-search.md) hold.

## Consequences

- There is one way less to check when it matters what leaves the computer.
- A model that cannot call tools gets no text from the notes beyond what the
  owner attaches.
- Old chats keep the sources they were answered from.
