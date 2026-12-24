# Drey: agent instructions

The tool-neutral entry point. [`CLAUDE.md`](CLAUDE.md) holds the rules for every change and binds every
agent; `docs/agents/` holds the detail of an area, read before the first change there (table in `CLAUDE.md`).

**Platform conventions: tell the owner.** When a request goes against a general convention of the platform or
of common UI practice (Windows patterns, OS dialogs, keyboard and accessibility norms, Electron or Angular
idioms), say so before building: name the convention, where the request departs, what following it would look
like, and let the owner choose. A brief that passes such a request on carries the same note.

**Design philosophy.** For everything a user sees: form follows function; *kanso* (reduced to the essential),
*ma* (empty space as structure), *shibui* (restrained elegance). Drey reads like a well-set document and is a
tool for eight hours of concentrated work a day. Priorities in this order: (1) lasting legibility, (2) semantic
elements that cannot be mistaken for each other, (3) quick visual orientation, (4) sensible density,
(5) aesthetics. Calm comes from order and proportion, never at the cost of contrast; every element has a
function (no needless borders, shadows, cards, decoration); type and spacing carry hierarchy, colour only
function and meaning; as few optical axes and indentations as possible; no textures or Japanese ornaments.
