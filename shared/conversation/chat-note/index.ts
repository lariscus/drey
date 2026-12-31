/**
 * The chat-note grammar (ADR-0048): a conversation note under the chats folder is plain Markdown with
 * `kind: chat` frontmatter and one heading per turn: `## User`, or the assistant's name (`speaker.ts`; what is
 * written is never rewritten) — the note IS the source of truth, and a follow-up replays the full persisted
 * history from it (bug-10(b): tool calls/results and applied-edit content survive in `drey-tool` fences).
 *
 * Owned by the base since req-877 (ADR-0133); the Assistant re-exports it from `plugins/assistant/shared/`.
 * Pure string in, pure string out, no package import — a plugin renderer bundles it. The vault IO is the
 * chat-note store's (`../vault-store/`). Parse is defensive: malformed pieces degrade (dropped
 * lines, empty turns), `parseChatNote` never throws.
 */
export * from './types';
export * from './frontmatter';
export * from './lines';
export * from './parse';
export * from './spoken';
export * from './write';
export * from './stored';
export * from './paths';
export * from './chat-question';
export * from './chat-lesson';
export * from './chat-skill';
export * from './chat-news';
export * from './report';
export * from './card';
export * from './memory';
