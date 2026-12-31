# Documentation

Read before writing under `docs/`.

- Git is the history: the commit message says what changed and why. No changelog.
- A rejected idea is one line in `specs/decisions.md`.
- Update `specs/frontmatter-schema.md`, `specs/architecture-change.md`, `specs/architecture-pictures.md` or `specs/plugin-list.md` when a file format changes; the manual (`docs/manual/manual.md`, shipped in the app) only when user-visible behaviour changes.
- Architecture documentation is written only through the `architecture-documentation` skill, on its triggers.
- ADRs (`docs/09_architecture_decisions/`, index in `docs/09_architecture_decisions.md`) are written only through the `architecture-decision-record` skill, and only for a decision that shapes the system and is expensive to change, such as a changed invariant of `AGENTS.md`. A detail of the user interface or of the code goes into the area file or a comment.
- An ADR starts Proposed. The owner's word makes it Accepted, not the change that builds it. From then on it is closed: only the status and *Superseded by* change, and a later decision is a new ADR. A number is never used again.
- `node scripts/adrs.mjs check` reads the form, the links and the index; `node scripts/adrs.mjs changed <base>` reports what a branch did to decided ADRs. An ADR in an older form is converted by the skill's section 8; until then it gets no additions.

## The architecture pages

- They are one folder tree of plain Markdown under `docs/architecture/`; `README.md` there lists every page under "All pages", and a plugin's page lies under `building-blocks/plugins/<id>/`.
- A page names its components by their real type names in backticks; that ties it to the files that export them (`scripts/arch-docs-names.mjs`). A type that is not built yet stands on a line with `⚠ planned`. A new, moved or renamed type is corrected where the text names it.
- A page names a decision only as a link to its file (`[ADR-0044](../09_architecture_decisions/0044-...)`); `check` reports a bare number.
- Before changing code, `node scripts/arch-docs.mjs pages <path>` names the page to read.
- A change that makes a sentence of a page false changes that page in the same branch. `node scripts/arch-docs.mjs changed <base>` lists the pages a branch concerns, `check` what no longer matches.
- A building block picture is a text file `parts.blocks` beside its page, drawn as `parts.svg` by `node scripts/arch-docs.mjs draw` (format: header of `scripts/arch-blocks-core.mjs`). Edit the text, never the SVG; `check` fails when they differ. Sequences and states stay Mermaid.
