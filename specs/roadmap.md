# Drey roadmap

Open work only, one line each, worked top to bottom. A row is named by a slug; a finished or dropped row is deleted.
Every row was read against the code on 2026-12-24. Ids like `req-505` are the old repository's.

## In work

## Next

- public-release: one path for giving a new version to the public: whole tests on Windows and Linux, licences, what is new, then his release. Architecture and code are held together while building, so a version only checks what changed outside Crew since the last one. Before the first public version he goes through the main pages of both parts once.
- function-and-architecture: what the software does on one side and the architecture of exactly that on the other (owner, 2026-12-24). Built for "Saving and history". Left: pictures of the other functions, drawn when one of them is about to change.
- quit-while-a-shell-starts: without Drey Service, a quit in the second a terminal starts can take from 20 seconds to over a minute (`taskkill` gives up after 5 s; seen in `terminal.spec.ts` under load, 2027-01-01).
