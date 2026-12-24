# Drey roadmap

Open work only, one line each, worked top to bottom. A row is named by a slug; a finished or dropped row is deleted.
Every row was read against the code on 2026-12-24. Ids like `req-505` are the old repository's.

## In work

## First: small gaps

- missing-folder-drafts: while the main folder of the open workspace is missing (moved, drive not connected), text typed in that state gets no backup copy, so a crash loses it. `App` (`src/app/app.ts`, the start-up effect) has no `activeVaultPath` then and never calls `session.restore()`; `SessionService.ready` stays false, so `saveLayoutNow` stores nothing and no backup is scheduled. It concerns files outside the vault, new unsaved tabs and notes of the other folders. The tabs and copies stored before are not touched and come back with the folder: a fix must keep that, so it stores the new texts beside them, never over them.

## Next

- quick-capture: a key opens a small field; the text lands in today's daily note with the time, with a screen clipping if wanted (owner's idea).
- update-channel: Settings lets the owner choose *Stable* or the newest development state (owner, 2026-12-24).
- public-release: one path for giving a new version to the public: whole tests on Windows and Linux, licences, what is new, then his release. Architecture and code are held together while building (row `architecture-kept` in Crew's roadmap), so a version only checks what changed outside Crew since the last one. Before the first public version he goes through the main pages of both parts once.
- function-and-architecture: a split view, what the software does on one side and the architecture of exactly that on the other (owner, 2026-12-24). Concept and three designs first; nothing is built before he has chosen.
- req-1004: a file a worker's own program writes in a note folder keeps no version; a snapshot before such a run would settle it.
- req-601d: terminal find, the warning before a paste of several lines, and links ([details](../docs/design/open/terminal-find-and-links.md)).
- req-505: search ignores accents (word forms only if that is not enough).
- req-818: open documents and attachments travel as names Pia reads with `vault_read`, not as pushed text.
- req-519: Drey's MCP server sends instructions at initialize.
- req-520: state "add, don't rewrite" in the Assistant's tool rules.
- req-192: the uninstaller ends a running Drey Service.
- device-save-hooks: notes saved from a phone run no plugin save hooks.
- search-in-core: the core owns the Find panel and its mode registry, so search, tasks and tags integrate more closely and no list depends on the Tags plugin (owner, 2026-12-22). The panel itself is reworked with it, simpler and more complete (owner, 2026-12-24): match options and scope in view, two lines around a hit, hits while typing. Drafts first; this reopens the row in `decisions.md` against toggles in view.
- req-732: redo the manual's screenshots after the polish pass.
- req-608: conversation compaction, deterministic first, summary in a sidecar ([details](../docs/design/open/chat-compaction.md)).
