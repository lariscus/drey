# Drey roadmap

Open work only, one line each, worked top to bottom. A row is named by a slug; a finished or dropped row is deleted.
Every row was read against the code on 2026-12-24. Ids like `req-505` are the old repository's.

## In work

## Next

- public-release: one path for giving a new version to the public: whole tests on Windows and Linux, licences, what is new, then his release. Architecture and code are held together while building (row `architecture-kept` in Crew's roadmap), so a version only checks what changed outside Crew since the last one. Before the first public version he goes through the main pages of both parts once.
- function-and-architecture: what the software does on one side and the architecture of exactly that on the other (owner, 2026-12-24). Built for "Saving and history". Left: pictures of the other functions, drawn when one of them is about to change.
- req-1004: a file a worker's own program writes in a note folder keeps no version; a snapshot before such a run would settle it.
- req-601e: `path:line` in the terminal opens a tab in Drey, and the hosts of `~/.ssh/config` are offered as profiles ([details](../docs/design/open/terminal-find-and-links.md)).
- req-732: redo the manual's screenshots after the polish pass.
- tabs-behind-a-company-proxy: the Assistant's tabs load nothing on a computer that reaches the web only through a proxy; the tab says so. The gate would hand each checked connection on to that proxy, and the check of the address then rests on the proxy's own look-up (ADR-0177).
- req-608: conversation compaction, deterministic first, summary in a sidecar ([details](../docs/design/open/chat-compaction.md)).
