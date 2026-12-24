# Drey roadmap

Open work only, one line each, worked top to bottom. A row is named by a slug; a finished or dropped row is deleted.
Every row was read against the code on 2026-12-24. Ids like `req-505` are the old repository's.

## In work

## Next

- update-channel: Settings lets the owner choose *Stable* or the newest development state (owner, 2026-12-24).
- public-release: one path for giving a new version to the public: whole tests on Windows and Linux, licences, what is new, then his release. Architecture and code are held together while building (row `architecture-kept` in Crew's roadmap), so a version only checks what changed outside Crew since the last one. Before the first public version he goes through the main pages of both parts once.
- divide-right: *Divide right* in the document area, areas with their own tab row and width that join in a narrow window, kept in the session and in saved views (ADR-0156, chosen by the owner 2026-12-24).
- divide-down: the same downward, with heights (ADR-0156).
- move-between-areas: a tab dragged to an edge or onto another tab row, or moved by key; focus from area to area (ADR-0156).
- function-and-architecture: a split view, what the software does on one side and the architecture of exactly that on the other (owner, 2026-12-24). Concept and three designs first; nothing is built before he has chosen.
- req-1004: a file a worker's own program writes in a note folder keeps no version; a snapshot before such a run would settle it.
- req-601e: `path:line` in the terminal opens a tab in Drey, and the hosts of `~/.ssh/config` are offered as profiles ([details](../docs/design/open/terminal-find-and-links.md)).
- req-818: open documents and attachments travel as names Pia reads with `vault_read`, not as pushed text.
- quit-while-writing: when a drive hangs during *Replace all* or *Save all*, Quit says what it waits for and offers to quit anyway.
- req-732: redo the manual's screenshots after the polish pass.
- req-608: conversation compaction, deterministic first, summary in a sidecar ([details](../docs/design/open/chat-compaction.md)).
- point-at-element: in the web browser the owner clicks an element of a page and writes what should change; Drey hands picture, element and page to whoever takes such notes, a plugin or the assistant (owner, 2026-12-24; first after the work that runs now).
