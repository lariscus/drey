# Compacting a long conversation (req-608)

A long chat replays its whole history. Old results of tools give way first ([how](../../architecture/capabilities/conversations/what-the-model-remembers.md#when-it-gets-too-long)); when the words alone no longer fit, `shared/llm/context-assembler.ts` drops the oldest turns whole, and what was said there is gone for the model. Pia's chats send only the last 20 messages. Instead a chat the owner goes on with shall stay usable, without a new chat and without a hint that it is long.

- **A summary where the words no longer fit.** It goes into a sidecar beside the chat file, with the range of turns it covers, and is sent in place of those turns. Open threads and questions stay in it, and a card keeps its id, kind and state. The last turns stay verbatim.
- **The chat file is never rewritten.** It holds the whole history, and the owner may be editing it.
- **The summary is checked.** Card ids and states are compared with the file; a summary that names an id the file does not hold is thrown away. Models drop and invent ids.
- **The threshold is a share of the model's window** (`llm.contextWindows` exists).
- A visible marker in the transcript shows from where on the model sees only the summary.
- A provider's own compaction may be used where the same check of the ids passes.

The replay cases for it exist: `packages/companion/src/evals/fixtures/compaction.ts`.
