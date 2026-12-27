# 0198. The window of the model limits a tool result, and a question to the owner waits for his answer

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner, for both directions: restrictions that prevent nothing go. The coordinator: a cautious number stays where the window is not known. The share of the window and the end for connected programs were worked out while building |
| **Supersedes** | none. Changes one point each of [ADR-0021](0021-mcp-vault-server.md), [ADR-0063](0063-mcp-client-and-assistant-tool-groups.md) and [ADR-0071](0071-unified-vault-toolset-and-agent-loop.md) |
| **Superseded by** | none |

## Context

Two fixed numbers stood in the way of the Assistant.

A tool result ended at 20,000 characters, a note at 12,000, and in each later answer 2,000 were left of it, also for a model that takes a million. The model read a long note in several rounds, and read it again for the next question. Since old results are cleared once the window fills up, these numbers protect nothing where the window is known.

A question about a search, a page, a move or a deletion went away after two minutes, and the model was told that the owner had declined. He came back and read that he had refused something he never saw.

## Decision drivers

**Must**

- A request never outgrows a window that is known.
- What the model hears about the owner's answer is true.
- No program acts on a yes it no longer waits for.

**Weighed**, most important first

- The model works with the whole text, not with a part.
- The beginning of the conversation stays the same, so the provider's cache holds.
- A model whose window nobody knows goes on working.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A share of the known window** | B | **Higher fixed numbers** | C | **No limit, only clearing** |
|---|:-:|---|:-:|---|:-:|---|
| Whole text | **★ 4** | A quarter of the window, more is read on | 3 | Too small for a large window, too large for a small one | **★ 4** | One long answer pushes out all others |
| Same beginning | **★ 5** | A result stands the same in every later turn | 2 | Shortened in the next turn | 3 | Cleared more often |
| Unknown window | **★ 5** | The old numbers stay | 2 | A small model refuses the request | 1 | Nothing can be cleared in time |
| **Total** | **★ 14** | | 7 | | 8 | |

## Decision

A.

1. **Known window** (his entry in Settings, or a model of Anthropic): one tool result may have as many characters as the window has tokens, about a quarter of it, and 20,000 at least. A file, a page and a repository file come whole up to that and otherwise say how to read on.
2. A result that does not fit beside what stands there is cut to what fits, and the model is told. It then counts as not read whole, so the note cannot be overwritten on its strength.
3. In later answers a result goes back as it stood. Only when the window fills up are the oldest cleared, as before.
4. **Unknown window**, and a program connected over MCP: 20,000 for a result, 12,000 for one read, 2,000 in later answers.
5. **A question to the owner waits** until he answers. Stop, the end of the chat, closing the window and quitting take it away.
6. A program connected over MCP gets an end two minutes after its question is shown: it stops waiting by itself, and a later yes would act behind its back.
7. *Declined* is said only after his no. Every other end is told as what it was. All of this stands in one file, `electron/ipc/owner-questions.ts`.

## Consequences

- One answer can cost more tokens than before, up to a quarter of the window for one call. It is read from the cache in the next rounds.
- The window that is entered for a local model has to be right: too large an entry now fills the prompt faster.
- A question nobody answers holds its chat until he presses something there. Other chats go on.
- Several questions about changes stand one behind the other. Before, the next one answered the open one with no.
