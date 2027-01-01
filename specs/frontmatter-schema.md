# File & Frontmatter Schema

Frontmatter is **optional** and app-managed; a note is just Markdown, and the
tag system reads the body. The app-understood fields are `title`, `created`,
`updated` — plus `kind` as the document-class marker: `kind: chat` (a chat note)
and `kind: concept` (a concept the owner made one).

## Frontmatter (optional)
```yaml
---
title: 'Boat purchase'
created: '2026-08-01T09:14:27'
updated: '2026-09-05T14:32:00'
---
```
- **The fence:** a `---` line as the very first line, up to the next `---` line, which blanks
  may follow; LF or CRLF. An empty block counts. `...` does not close it, and a block that is
  never closed is no frontmatter.
- All fields optional. A file with **no `---` fence** is written back
  byte-for-byte on save — the app never adds a header that wasn't there.
- With a fence, `note:save` sets `updated:` to the save time **only when
  the note already has that key**. Nothing is ever added — no `updated:`,
  no `created:` — and no other field is touched or removed, so a note
  whose frontmatter belongs to another tool (a mkdocs page) is saved as
  it is (ADR-0065).
- `created:` is a **date+time** stamp (`YYYY-MM-DDTHH:mm:ss`) written by
  whatever creates the file (the daily template, chat notes); a save never adds it afterwards.
  Legacy date-only values (`'2026-08-01'`) in existing files remain valid,
  are displayed as-is, and are **never rewritten** to the new format.
- Always write dates as a **quoted string** — unquoted YAML dates break
  round-tripping.
- `kind: concept` (optional, a note in a workspace's main folder or in any other folder that is not read only) makes the note a
  concept without starting anything: the editor's ⋯ → *Make this a concept* and the palette's
  command of that name write it — the one place Drey adds frontmatter to a note, on the owner's
  explicit command, through the open tab and its guarded save (a fence is added when the note
  has none). *No longer a concept* removes the line and a fence it leaves empty; it is offered
  only while no ticket names the note and it was never built. A note with another `kind`
  (a chat note) is never marked. The Assistant reads it too: a turn on such a note is the architect's, with or without the tickets plugin. The tickets plugin reads it (`concept-mark.ts`); without that
  plugin the concept skills are all the line does.
- `ticket: T-0123` (optional, any note) names the ticket a note belongs to. Nothing in
  Drey writes it; Mission Control's Notes screens read it from the fence and show a link
  to that ticket.
- The editor folds frontmatter behind a collapsible pill (`▸ Frontmatter`);
  expanding it edits the raw YAML directly (no structured field editor).
- **Line endings:** every file format on this page — notes, chat
  notes, templates, `.drey/workspace.md`, and the tickets repository's
  tickets and `_meta` files — is read the same with LF or CRLF line
  endings, and a write-back keeps the ending the file had: a CRLF file
  stays CRLF, an LF file stays LF (the ending of the first line decides;
  a file Drey creates is LF). A UTF-8 BOM before the fence is accepted
  where it was before (`.drey/workspace.md`, the dricket store's
  headers, `SKILL.md`).

## Body

- **Entries** are separated by `## HH:mm` or `## YYYY-MM-DD HH:mm` heading,
  optionally ` — Topic` plus a trailing `#tag` meta line (en dash or `--`
  accepted as separator). Both topic and meta line are optional. The layout
  is the file `<templates>/entry.md` (absent: the built-in
  Classic block `## {{time}}{{title}}` / `{{content}}` / `{{tags}}`) with
  `{{time}} {{date}} {{datetime}} {{title}} {{tags}} {{content}}`
  placeholders; the slash menu's *Entry* row inserts it with an empty draft.
- **Tags**: `#` + a letter, then letters/digits/`_`/`-`, lower-cased; nested
  with `/` (`#project/2024` — first segment must start with a letter, so
  timestamp headings never match). These are label hierarchies, not folders:
  searching `#project` also returns every `#project/*` section. Fenced and
  inline code spans are ignored. Grammar: `shared/tag-grammar.ts`.
- **Tag roles**: three configured prefixes give a tag a
  meaning without changing the grammar — a reading of the tag's text,
  nothing is written. Defaults: **meeting** `#m/{meeting}` and **topic**
  `#t/{topic}` (any text after the prefix, nested allowed); **person**
  `#p/{name}` (an internal colleague) or `#p/{company}/{name}`. A bare
  `#m` / `#p` / `#t` is the role itself; a `#p/…` tag deeper than
  company/name is no person and an ordinary tag. A role's prefix is one
  segment, never `task`, configured in Settings → Tags (the tags plugin's
  `prefixRoles` key); every prefix — role or free colour prefix — is
  unique. Renaming a role's prefix rewrites no note: tags under the old
  prefix keep their text and lose the role. Parser:
  `shared/tag-roles.ts` (`resolveTagRole`).
- **Tasks**: a GFM checkbox line and/or a line carrying the reserved
  `#task` marker (structural, never a tag; a bare `#task` line is done
  when it also carries `#task/done`). Task lines carry **no** machine
  tokens — the Tasks panel writes checkbox state back by re-resolving
  the line against fresh content at tick time and skipping ambiguous
  duplicates (never guessing a twin).
- **Task metadata** (Obsidian-Tasks compatible): a due date
  `📅 YYYY-MM-DD` and a priority glyph (`🔺` highest, `⏫` high,
  `🔽` low; absent = normal) may sit anywhere on a task line,
  whitespace-delimited. Both are parsed into the task record and kept
  out of the task text; malformed dates are ordinary content. The
  emojis stay human-legible annotations — unlike the rejected
  `#task/id:` scheme, they carry no opaque ids, and notes remain fully
  interoperable with Obsidian's Tasks plugin. Grammar:
  `plugins/tasks/shared/task-line.ts`.
- **Reminder** (the form of Obsidian's Reminder plugin):
  `⏰ YYYY-MM-DD HH:MM`, 24 hours, by the clock of the computer, anywhere
  on a task line. Drey notifies at that time while the task is open. It
  is parsed into the task record (`remind`) and kept out of the task
  text; without a `📅` its day is the due date. A sign without a time is
  ordinary content.
- **Completion date** (Obsidian-Tasks compatible): a
  completed task line carries `✅ YYYY-MM-DD`. Unlike the due date it is
  **written by the app**: every done toggle (Tasks panel row, the
  assistant's task block, the editor's `Ctrl+Enter` and Live Preview
  checkbox click) stamps today's date at the line's end — before a
  trailing `#task/done` — and reopening removes it. The token is parsed
  into the task record (`completed`) and kept out of the task text; it
  never marks a task done on its own (the box / `#task/done` decides). A
  box ticked by typing `[x]` by hand gets no date. Tasks completed
  before 57d carry none either: the "completed" view then falls back to
  the first `YYYY-MM-DD` in the note's file name (daily and dated
  meeting notes) and lists tasks with neither last. The text form
  `done: YYYY-MM-DD`, which the removed meeting import wrote, feeds the same field (read-only).

- **Markdown dialect** ([ADR-0070](../docs/09_architecture_decisions/0070-extended-markdown-dialect.md)):
  besides CommonMark/GFM the editor, every Markdown view and the PDF
  export understand bare-URL autolinks, sub/superscript, `==highlight==`,
  GitHub/Obsidian callouts (`> [!note]`; Obsidian's fold suffix —
  `> [!note]-` folded, `> [!note]+` open — folds in the editor on a click
  of the title, the fold is view state, never written back, and
  the exports render the callout open; the keywords, case-insensitive,
  form fifteen families the editor draws apart by icon and colour —
  note, abstract (summary, tldr), info, todo, tip (hint), success (check,
  done), question (help, faq), warning (attention), failure (fail,
  missing), danger (error), bug, example, quote (cite), important,
  caution — `shared/markdown/callouts.ts`; an unknown keyword stays a
  plain quote), `$…$` / `$$…$$` math (KaTeX),
  footnotes, curated `:emoji:` shortcodes and coloured text as Pandoc
  bracketed spans: `[text]{.red}` — one line, the content is
  ordinary inline Markdown, the `]` is followed at once by an attribute
  block (`.class`, `#id`, `key=value`). The palette is `.red`, `.orange`,
  `.yellow`, `.green`, `.blue`, `.purple`, `.muted`, mapped to theme
  tokens (`shared/markdown/color-span.ts`); a span with no palette class
  hides its syntax but stays uncoloured — a hand-written
  `style="color:…"` included: there is no free colour. `[x](y)`, `[[wiki]]`, `[^1]` and
  `[ ]` never start one. Live Preview shows the syntax under the caret,
  View never does; Source shows it as written. All of it is plain text in
  the file — the app stores nothing extra, and a tool that does not know
  the syntax still shows readable Markdown. Shared pure halves:
  `shared/markdown/`.
- **Table cells**: a GFM pipe table is plain Markdown, nothing
  is added to the file. A body cell whose text starts with `=` is a
  **formula**; the editor evaluates it when it draws the table, and every
  other program, Source mode and the PDF export show the text. Grammar
  (whitespace between tokens is free):

  ```text
  formula     "=" expr
  expr        term (("+" | "-") term)*
  term        unary (("*" | "/") unary)*
  unary       "-" unary | atom
  atom        number | "(" expr ")" | aggregate | column
  aggregate   ("SUM" | "AVG" | "MIN" | "MAX" | "COUNT") "(" column ")"
  column      name | "[" name "]"
  ```

  - A number is digits with `.` or `,` as its decimal mark; a cell is a
    number when its whole text is one (no unit, no thousands separator).
    Empty and non-numeric cells are skipped by the five aggregates and
    count as 0 in arithmetic.
  - A column is named by its header, case-insensitive and exact once
    trimmed — a header with spaces or marks goes in brackets,
    `=SUM([Due date])` — or, when no header has the name, by a letter
    (`A` is the first column).
  - An aggregate reads the plain numbers of a column's body rows; formula
    cells in the column stay out, so a total never contains itself.
    Outside an aggregate a column is the same row's cell, so
    `=Hours*Rate` computes the row; a formula may read another formula of
    its row, and a cycle is an error. `AVG` of no numbers is a division
    by zero; `MIN` and `MAX` of none are 0.
  - A value shows with at most two decimals, trailing zeros dropped, in
    the system's locale. An error — unknown column, parse error,
    division by zero, cycle — shows `#ERR`. A cell starting with `==` is
    the dialect's highlight mark, not a formula; the header row is not
    evaluated.
  - **The id column** needs no formula: a column whose header is `ID`,
    `#`, `No` or `Nr` (a trailing dot allowed, any case) and whose
    non-empty body cells are all whole numbers. A row the editor adds —
    `Tab` in the last cell, *Insert row above / below* — gets the highest
    id plus one written as plain text; the ids that are there are never
    renumbered.

  Grammar and evaluation: `libs/markdown-surface/src/table-formula*.ts`;
  the id rule: `table-id.ts` beside it.

## Daily notes — `<dir>/<year>/<month>/YYYY-MM-DD.md`

One file per calendar day, nested by year/month. Created from
`<templates>/daily.md`. Quick capture appends an entry at the end in the form of
`<templates>/entry.md` (built in: a `## HH:mm` heading and the text), a clipping as
`![](attachments/<file>.png)` below the text.
Indexed for tag search. Path handling: `shared/daily.ts`.

The root folder `<dir>` is configurable in Settings → Daily notes
(`AppConfig.daily.dir`, default `daily/`; app config per ADR-0010, so one
folder shape across all vaults — never stored in the vault). Year/month
nesting and the `YYYY-MM-DD.md` file name are fixed (they are the grammar
the calendar matches against). Legacy flat files (`<dir>/YYYY-MM-DD.md`)
stay readable, but only inside the configured folder: notes left under a
previous folder are not migrated and no longer read.

**Pia's section** (written only while the Crew plugin runs): a level-two heading `## Pia`,
under it one list line per journal fact — a plain sentence, then its source
in parentheses, a link when the source is known:
`- “Export keeps the CSV columns” is done. ([T-0042](drey://vault/Tickets/tickets/archive/T-0042.md))`,
the bare label otherwise (`- “Theme picker” failed. (T-0060)`). The sentences
are English, from the catalog (`tickets.companion.fact.*`), worded from
engine facts only (a ticket's title, a persona's name), never from text a
worker wrote; no em dashes. Pia writes only under her own heading: new lines
go after the section's last non-blank line (it ends at the next heading of
level one or two), the heading is added at the note's end when missing, the
rest of the note keeps its bytes and line ends; a fact whose line her section
already holds is not written again. When the day's note does not
exist she creates it through the same creation path as quick
capture — the daily folder, `<templates>/daily.md`, its placeholders — with
one difference: a template line that is only the `{{time}}` heading
(`## {{time}}`) is left out, so her note holds no empty time section. She
never writes while the note's tab holds unsaved changes; the facts wait and
are kept in her state file until written. No frontmatter is added. The
owner may edit or delete the section; she reads what is there. Writer:
`packages/companion/src/journal/journal-section.ts`. The facts
of a ticket ending while Drey runs are written then (after the board settles),
not at the next start; her turn carries one index line of the last seven days
whose note holds list lines under `## Pia`, and `journal_read(day)` reads one
day's section as the note holds it now (`journalEntriesOf`): the list lines from the `## Pia` heading to the next heading of level one or two (or the end of the file), nothing else of the note, on a remote turn as on the desk.

## Chat notes — `<chats folder>/<year>/<month>/<date>-<slug>.md`

The chats folder is the vault's own: the workspace
definition's `chats:` key names it for the main folder (for example
`6 - Ressources/AI Chats`); without the key, and in a plain vault, it is
`chats/`. Only notes under the configured folder count as chat notes —
the chat list, auto-save, the Vault chip's exclusion and the crew's and the
phone's refusal follow it. Changing the key moves nothing: notes in the
former folder stay where they are as ordinary notes (their `kind: chat`
frontmatter is kept); moving them into the new folder in Files makes them
chats again. Inside the folder, only a file whose frontmatter says
`kind: chat` is a chat: a note the owner keeps there without it
is not listed as a chat and no turn, title or edit outcome is ever
written into it.

Standalone Markdown notes with `kind: chat` frontmatter (plus assistant
fields `provider` and `model` of the last answer (of the start until there is
one), optionally `session` — that provider's own session, present only while it
holds every turn of the chat — and `note` — the bound
document as `vaultId::relativePath`; absent for an unbound chat, or in its place `about`: the thing of a plugin the
chat belongs to, as `abilityId::thingId`, quoted; `%`, `"`, `\` and control characters of the id are percent-encoded (ADR-0204). Switching to
another note does not change the chat that is shown; and `readPrivate: true` once a turn of the chat read a
*Private* folder, written when that happens and never taken back, also where the
turn failed or was cut: the chat is then bound to connections allowed to read
*Private* (ADR-0141), and its draft is never written to disk; and `readForeign: ["<source>", …]`, one line of quoted
names, once a turn read text from others (ADR-0152), written and kept in the same way: every change of the chat is then
asked. A value that cannot be read counts as one unnamed source); and `effort: low|medium|high`, the effort level the
owner picked for the chat, taken away when he goes back to *Default*. Any other value counts as none); and `profile`, the id of the Assistant's profile the chat goes on with, the default
one too (absent: the default one, until the next message writes it; an id that no longer exists: nothing answers until he
picks another); and `pickedModel`, the model the owner picked for the chat in place of the profile's, with `pickedProvider`
and `pickedAddress`, where he picked it (without a provider it does not count, but for a plugin's model,
`plugin:<source>/<model>`), all taken away when he goes back to the profile's (ADR-0204). Body: one heading per turn, `## User` or the name of who
answered: `## Assistant`, or the name of the companion a plugin brings (Crew: `## Pia`). Both
are read in every file, also mixed in one. Any other name (letters, digits, spaces, `.`, `'`, `’`, `-`, at most 40
characters, never `User`; else `Assistant` is written) counts as a turn only when the meta comment on the
next line begins with it: `<!-- drey: {"by":"Juno",…} -->`. What is written is never rewritten:
a turn is appended, earlier turns stay byte for byte. Each heading is optionally
followed by ` — <local ISO time>` (a plain dash or `--` is read too),
with tool calls persisted in
```drey-tool fenced blocks. Words of a turn that look like such a block, like the `drey:` comment or like the heading of a turn are
written with a space more (```` ``` drey-tool ````, `<!-- drey : …`, `##  User`), so only what Drey writes is read as structure. The answer of a
profile that was not the default one carries its name then as `"profile":"Proofreader"`, shown above the answer. Where
an owner's words end in a paragraph of links and he attached nothing, the comment says `"attached":0`. A user turn asked about a selection starts with that selection as a Markdown blockquote,
a blank line, then the question. An assistant
turn whose tool calls changed the note holds, in its `drey-tool` fence,
`{"written":{"path":…,"sections":[…]}}` (the rows *✓ section · written*;
sections are heading texts, `""` for the text before the first heading). Where the
text before is kept as a step (ADR-0174), the entry also carries `"vault"`, `"step"` (the step's id) and `"places"` (how
many places the program counted), `sections` is empty, and there is one entry per changed note: the line under the answer
that names the note and takes the step back. For a draw.io drawing `"record"` stands in place of `"step"`: the id of the
change record beside the drawing. For a note that is new with the turn the entry carries `"vault"` and `"created":true`; `"name"` is what the line calls the file where its
file name says nothing (a skill's `SKILL.md`). A report the model handed over with `file_report` is
`{"report":{"id":…,"vault":…,"path":…,"state":"open","text":…}}`: `path` is the place the model suggests, `text` the
report, which is nowhere else until the owner says where it goes. Filed, the line is rewritten to `"state":"filed"` with the
note's `vault` and `path` and without `text`; kept in the chat, to `"state":"kept"`, and the text stands in the answer.
An answer the owner saved as a note carries such a filed line too. What Pia keeps in the memory in an answer is
`{"memory":{"id":…,"state":…,"about":"owner"|"project","words":"said"|"confirmed","text":…,"old":{"id":…,"text":…},"change":{"project":…,"kept":…,"seal":…,"left":…}}}` (ADR-0208):
`text` is the new line, absent when one was only forgotten; `old` the line that left. `state` is `kept` (`change` holds the ids that
Undo needs), `undone`, `open` (a card that waits; `project` is its workspace; with `change` the line is kept already and the card asks whether it replaces `old`) or `declined`; `"pressed":true` marks one kept by his click, `"private":true` a private one. The written entry
is not replayed to the model — only metadata, never the diff. An owner's turn with attachments carries `"attachmentVaults":{"<path>":"<vault id>"}` in its meta comment (ADR-0141): the vault main read each attached file in, so a replay judges and reads that same file again; an attachment without an entry (a turn from before) is read in the active vault, never in another one. A turn with skills (ADR-0181) carries `"skills":[{"name":…,"vaultId":…,"path":…}]` in the same comment: on an owner's turn those he put on the message, on an answer every one whose text the model was given; `"draft":true` marks one tried before it was in use. The text of a skill he put on a message is not in the chat; one the model read stands in the answer's tool entry, like every tool result. Both are judged again where the file lies now before anything of them is sent again, and so is every tool entry that holds the text or the name of a vault's or a repository's file. A tool line is `{"call":{"id":…,"name":…,"arguments":…,"vault":…,"folders":[…]}}` or `{"result":{"id":…,"content":…}}`: `"vault"` is the id of the one vault the call worked in, and its files are judged there. It is optional: a call over several vaults has none (its answer labels each path), nor has one of a tool that knows no vaults, and without it the vault the arguments name counts, else the active one. `"folders"`, also optional, says where the files lie that the result speaks of without naming them (the commits of `git_log`, the entries of a project's memory). An owner's turn may carry `"typed"` there (ADR-0208): `true` when he typed or dictated all of it, else his own words with U+FFFC in place of each passage he pasted, dropped in or took from the `/` menu; absent, nobody saw it being written, and nothing of it counts as his words for the memory. An owner's turn on a concept note may carry `"lessons":[{"text":…,"from":…}]` in the same comment (ADR-0166): what earlier work learned, as it stood in the prompt of this turn (one line each, at most 200 characters, `from` as the chat shows it). It is written where the lines differ from the ones recorded before it in the chat, `[]` where there are none any more, and is not replayed. (The user turn's
`{"hand":…}` line of an old turn is
ignored on read.) An
assistant turn whose model reasoned openly holds that reasoning
in a ````drey-thinking fenced block (four backticks, or one more than the longest run
of them the thinking has on a line, so code fences inside it survive) directly under the meta comment; it is shown
folded in the panel and, like `written`, never replayed to the
model. An assistant turn that records a build carries
`"build":{"ticket":"T-0142","note":"nuts.md"}` in its meta comment (`note` is
left out for a plain order); the panel draws it as one line above the answer,
*Analysing nuts.md · T-0142*, the ticket a link. Not replayed to the model
either. (An old `"barAction"` is ignored
on read.) An assistant turn whose `propose_view` call the host accepted
carries `"view":{"label":…,"layout":…,"plan":…,"sentence":…}` in its meta
comment — the name, the layout as clamped, the plan the card draws and her
sentence (left out when she gave none); the panel draws the card under the
answer, and *Keep as view* hands `label` and `layout` to the host again. A
mangled one is ignored on read. `"away":true` marks both turns of a message that came from a page outside Drey, such as the
phone's (ADR-0215). A turn nobody asked for (ADR-0214) carries
`"news":[{"ability":…,"id":…,"why":"waits"|"broken"|"done"}]`: the things of plugins it speaks of, its text a paragraph
for each in the same order; `"closed":true` marks one whose sentence was held back from the model of the chat. `"foreign":[…]` names whose words
a sentence holds. The sentences are plain text, so what Markdown would read as formatting is escaped with a backslash. An answer she gave by herself once all he
ordered with one message was back (ADR-0227) carries `"back":"<order>"`, and no owner's turn stands before it. What came back
are its first tool lines, each a call named `agent_report` with its result; a model gets them as words of the app. The chats folder is created on demand and **is**
indexed. Chat notes are auto-saved by the engine and never trigger the
save-before-exit prompt.

## Other files the vault holds

- **Pasted/dropped images** go to an `attachments/` folder beside the
  note that references them (`shared/asset-name.ts`), named
  `YYYY-MM-DD-HHmmss-<6 hex>.<ext>`; a dropped Office file is copied
  there as well and linked (Alt-drop links the original instead,
  ADR-0066). Created on demand — not an imposed structure.
- **Diagrams**: `.drawio.svg` / `.drawio.png` are ordinary images that
  carry the diagram, so a note embeds them like any picture; a plain
  `.drawio` opens in the diagram tab (ADR-0064). A **PlantUML** file
  (`.puml`, `.plantuml`) opens as a text tab on its diagram (View) or its
  text (Source), and a ```` ```plantuml ```` / ```` ```puml ```` fence in a
  note renders in Live Preview — drawn by the installed
  `plantuml.jar` under the installed Java; the rendered SVG is cached under
  the app's userData (`plantuml-cache/`), never in the vault.
- **3D models** (the `model-viewer` plugin): `.glb`, `.gltf`, `.obj`,
  `.stl` and `.fbx` open in a viewer tab; a `.gltf`'s `.bin` and textures and an
  `.obj`'s `.mtl` are read next to the file and never leave the vault. Binary
  CAD and Blender files (`.blend`, `.dwg`, `.dxf`, `.3ds`, `.max`, `.skp`, the
  list is a setting) open as an info card and are edited in their own
  program. Nothing is written into these files.
- **PDFs and images** open in their own tabs; Word/Excel/PowerPoint files
  open in their own program and are never rendered (ADR-0066).
- **Review sidecars** `<note>.md.review.yaml` (ADR-0113):
  a note's comments in [MRSF 1.0](https://raw.githubusercontent.com/wictorwilen/MRSF/main/MRSF-v1.0.md)
  — `mrsf_version`, `document` (the note's vault-relative path) and
  `comments[]` with `id`, `author`, `timestamp` (RFC 3339), `text` (plain,
  ≤ 16384 characters), `resolved`, optional `line` / `end_line` (1-based)
  and `start_column` / `end_column` (0-based UTF-16, end exclusive),
  `selected_text` (≤ 4096, never rewritten), `anchored_text` (the text at
  the anchor when it differs), `reply_to` (threads), `type`, `severity`.
  Beside the note, apart from the note's own save; created with the first
  comment, removed with the last. Every writer (the window, the vault tools,
  Drey Service) changes it as operations on single comments, applied to the
  file as it stands under the save lock of the note, and written atomically.
  A decision (accept, reject, resolve, delete) on a comment that changed or
  went meanwhile is left out and told: accept goes by the proposed text, reject
  and delete by the text and the proposal as they were seen. A rewrite keeps the
  file's line endings. A move, a copy and a new file take the save locks of the
  notes concerned until the comments followed; comments that could not follow
  are told. The file tools (`vault_write`, `vault_edit`, `vault_move`,
  `vault_delete`) refuse a comment file by its ending alone, whatever file it
  belongs to: `.review.yaml`, `.review.json` and `.review-orphan[-n].yaml`,
  as source and as target. Whether one may be read, listed or searched is
  decided by the file it belongs to. A model settles no open change of another
  author.
  Drey reads `1.x`, refuses another major version (shown, never written),
  keeps every unknown field, YAML comment and other tool's `x_` field, and
  adds only `x_drey_` fields of its own - the Assistant's **suggestions**: a comment with `type: suggestion` anchored to the passage it
  replaces, `x_drey_proposed` (the new text; empty deletes the passage),
  `x_drey_insert: after` (insert the text after the anchor instead), and,
  once settled, `x_drey_outcome: accepted | rejected | superseded` with
  `resolved: true` (`superseded`: a later call of the same author met the
  open change - its places, reason and replies stay as they were, and none
  of its places is proposed any more);
  a message or a rejected suggestion a hand-over carried to the Assistant gets
  `x_drey_handed: true` once it has answered, not while it is on its way.
  **One call is one change** (ADR-0124): every `vault_propose`
  call of the Assistant on a note, and every `vault_edit` of a caller that
  may only propose, is one open suggestion whose `text` is the
  call's `why`, in as many places as it takes - the first place is the anchor
  of the comment itself, every place after it an entry of `x_drey_places` (a
  list; each entry carries `selected_text`, the line and column fields,
  `x_drey_proposed` and, for an insertion, `x_drey_insert: after`); the field
  is left out for a change in one place, and an older suggestion without the field
  is one with one place. Where the call replaces earlier open changes
  of its author on the same passage (superseded, or a change of the same ask
  taken back whole), its `text` keeps their reasons: each reason line on a
  line of its own, the oldest change first, then the call's `why`, with no
  label words; a line equal to the new reason or to one already kept is not
  repeated, a blank one adds nothing, and over the 16384-character limit the
  oldest lines give way first. "Oldest" is the change's
  `timestamp`; equal times keep the sidecar's order, and a timestamp that
  does not parse counts as the oldest. Within one reason, blank lines go and a
  repeated line stays once; a line equal to the new reason stands only once,
  at the end, as part of it. A line is placed by the change it is read from,
  so a change that already carries an older change's line keeps it where it
  stands: replacing X (which carries Y's line) and an older separate Z gives
  Z's lines, then X's (Y's line first among them), then the new reason.
  A reason is counted as kept (`ChangeWrite.reasonsKept`, the model's *Its
  reason is kept*) only when every line of it stands in the new text; one cut
  in part by the limit is not. A place is a run of changed words, or - where
  one sentence, heading, list item, table row or code line changes in more than
  one run - that whole unit. Every place of an
  open change also records its **context**: `x_drey_before` and
  `x_drey_after`, the text before and after it on its own line, up to 32
  characters each side (fewer at the line's ends; an insertion's passage
  ends at its insert point). A place that is a whole line has empty context
  on both sides, so it records the previous and the next non-blank line
  instead, trimmed, up to 32 characters each, with the line break toward
  the place (`x_drey_before` ends in a line break, `x_drey_after` starts
  with one) - a context within a line never holds one, so the two kinds
  never compare equal. On the comment for the first
  place, in its `x_drey_places` entry for every other; written with the
  place and refreshed whenever its line fields are (a save, a re-record).
  They find a place again once its line moved (the fit rule,
  `shared/review/place-fit.ts`); a place without them (written before) is
  found only where it was carried or recorded, and gets them at the next
  save. A change is decided place by place; only places that show as one (one
  sentence, the cells of a new column) are one decision and go in whole or
  not at all. Where only some places of an open change were decided,
  they leave it and become a settled suggestion of their own (a new `id`, the
  same author, `timestamp` and `text`, `x_drey_outcome`), and the comment keeps
  the others.
  A comment that is no suggestion may carry `x_drey_wordings`, the answers it
  offers, one to four: each entry has a `label` and one place as above
  (`selected_text`, the line and column fields, `x_drey_proposed`, the
  context fields). Taking one writes that place into the note and
  resolves the comment. Drey supersedes or
  rewrites only a suggestion it wrote itself (one with `x_drey_proposed`);
  one written by another tool or by hand is never touched. (Before: at most one open suggestion per
  heading section, with the review model on one per run of changed words.)
  **Diagram sidecars** `<file>.review.yaml` beside a `.drawio`,
  `.drawio.svg`, `.drawio.png`, `.puml` or `.plantuml` file hold what the Assistant
  or a connected program changed in it: a comment with `type: change`, signed by who changed it,
  `x_drey_previous` (the whole file before the first write; a PNG as a `data:` address),
  `x_drey_written` (an FNV-1a hash of what was written: reject restores only while the file still
  matches) and, for a drawing, `x_drey_changes` (how many of its parts changed),
  settled like a suggestion. Writes of one author that follow each other share an open record. Once
  somebody else changed the file in between, that record is settled as `superseded` and the next
  write starts a new one. They are hidden and follow renames like a
  note's. The built-in
  Assistant signs its comments and suggestions with the name in force: `Assistant`, or the
  name of the companion a plugin brings (Crew: `Pia`, which every file written before
  2026-12-24 holds). `Assistant`, `Pia` and the name in force are read as one author, also mixed in one file;
  a review it is asked for is new threads (`vault_comment_add`,
  anchored at the passage it quotes, `selected_text` and the span as
  the editor's *Add comment* writes them). The note
  itself is never touched. Renaming, moving, copying or deleting the note
  does the same to the sidecar and updates `document`, for a diagram or any
  other file too. A comment file that lies under the new name already (its
  file is gone) is set aside as `<file>.review-orphan.yaml` (`-2` and on),
  never merged. The Files panel, the section index, search and the vault
  tools' listings skip a comment file as long as its file lies beside it; one
  whose file is gone shows, so its threads are found; a Git
  vault commits it like any file. Only the co-located form is read (no
  `.mrsf.yaml` `sidecar_root`).
- **The assistant's chat sidecar** `.<note>.chat.json` is a dot-file beside
  the note and travels with it the same way.
- **Not in the vault**: the local note history (ADR-0060) lives under the
  app's userData, never in the vault; app config and API keys likewise.
  In a Git vault the app runs the installed `git` and adds no files of its own.

## Concept notes — nothing is required of the note

A **concept** is an ordinary note in a folder where a workspace lets one live — its
main folder or one of its repositories, never a *Read only* folder.
No frontmatter field, no folder, no heading convention is required of it, and Drey adds
nothing to it except the owner's own `kind: concept` mark (above) — the built version
lives in the tickets store (`_meta/concepts/`), never in the note. Its **sections** are its level-2 and level-3 headings (ATX,
outside fences and frontmatter); the text outside every section is one
unnamed preamble. A concept note with no headings has only the preamble.

## Ticket repositories (separate store, own format)

Drey's tickets live in a **dricket store** beside the meta vault
(ADR-0090: the one backend — Drey creates one on the first
start when none is configured). The store's stage is the ticket's life
(`inbox prioritized active running done`; `prioritized` is the queue the owner
reads as *Queued*, and the Work list folds the stages and holds into *Needs you*,
*Running*, *Queued*, *Inbox* and *Done*) and who holds it follows from
the ticket's chain and cursor (ADR-0098, ADR-0126: a ticket's chain is its one
profile). The meta
vault keeps the board's configuration and the crew — Pia and the profiles
(`tickets/_meta/`); that format has its own complete specification,
which comes with Crew; only the YAML conventions above
(quoted dates, LF) carry over — ticket records are not notes, and none
of the note frontmatter fields apply.

Pia's companion state is one of those tickets-store files, not a
note: `tickets/_meta/personas/pia/companion-state.json` (the standing memory
card, the journal facts, the catch-up stamp), JSON, written by the engine and
git-ignored. Its format is specified with Crew.

## Structural folders

- `daily/` — default root of the daily notes (`daily/<year>/<month>/…`;
  the root is configurable via `daily.dir`, the grammar lives in
  `shared/daily.ts`). Visible and tag-indexed like any user folder.
- `templates/` — the templates folder (`templates.dir`, a field in
  Settings → Workspace): Markdown templates inserted at the caret by the slash
  menu's *Template…* row and `Mod+T`; `{{date}}` `{{time}}` `{{datetime}}`
  `{{title}}` placeholders substituted at insertion (unknown tokens
  untouched), frontmatter stripped. `<templates>/daily.md` seeds new daily
  notes; `<templates>/entry.md` is the entry block (see *Entries* above).
  `<templates>` is the effective folder: the active workspace's
  `templates:`, else the device's `templates.dir` (the daily
  template follows it c — before, it was always
  `templates/daily.md`).
  Excluded from the tag index and tag search.
- The prompts folder (`templates.promptsDir`, a field in Settings → Workspace;
  default `templates/prompts/`): the owner's skills and the Assistant's prompt files, of the notes folder and of the
  open workspace's main folder. A prompt file is any `.md` that is no skill and lies in no skill's folder:
  `# Titel`, `> Beschreibung`, then the prompt body (no placeholder
  substitution). `/` at the start of the Assistant's composer lists them; a pick puts
  the body in the composer, sent only when the owner sends. It may sit inside the templates
  folder or anywhere else; it is never listed as templates and, wherever
  it lives, excluded from the tag and task indexes.
- `<prompts folder>/<slug>/SKILL.md`, exactly one folder deep, is a **skill** (ADR-0181). Frontmatter: `description:` says
  for which requests it is used (one line; with the name at most 200 characters go to a model), `name:` is the slug. The
  skill is called by the first `# ` heading, else `name:`, else its folder. The text below the frontmatter is what a
  model gets. Every other key, `allowed-tools` included, is kept and never read. The text files beside it (UTF-8, up to
  1 MB, no hidden name, no link) go into use with it and reach agents only (ADR-0235; `electron/skills/skill-folder.ts`). The file is the draft: what is in use is a copy in Drey's own data on this computer (`skills/` in its data
  folder), which no vault holds. Read by `shared/skills/skill-text.ts`, written by `shared/skills/new-skill.ts`.
- Neither folder is created up front: a folder appears when its first
  file is written (`daily.md` on the first daily note, `entry.md` from
  Settings → Daily notes, or by the user).
- `.drafts/` — untitled scratch buffers are committed here on exit as
  `.drafts/unnamed-N.md`. A dot-folder, hidden from tree and indexes.
  Only "Save as…" moves a draft out (deleting the original).
  **Machine state, never committed**: `.drafts/` and the atomic-write
  temp files `.<name>.<8 hex>.tmp` are named once in
  `shared/structural-folders.ts`; the Git plugin's stage-all, folder stage and
  stash leave them out and its changes list does not show them untracked.
  Drey writes no `.gitignore` into a vault for it.
  Never served to a paired device: the Notes API skips every
  dot-folder, the vault's chats folder and every folder named `tickets`.
- `.drey/blender.md` — the **Blender project file** of the `blender-bridge`
  plugin (a plugin's file in Drey's hidden folder). Markdown with a flat YAML
  head: `blend`, `scene`, `scripts` (a glob), `persist` (`scripts` | `live`),
  `props` (one entry per scene property: `{ type: bool|int|float|enum, label,
  description, values: […] }`), `proof` (`{ camera, res: WxH, out }`), and the
  optional `blender` (a program path), `host`, `port` and `link` (a list of
  git-ignored folders every worktree needs, read by `blender-crew` for the
  repos.md keys). The text under the
  head is project context for the model and Crew's workers. Written only by
  *Settings → Blender → Create from the open scene*, never over an existing
  file; read by the plugin's own parser (`plugins/blender-bridge/shared/project-head.ts`)
  and, for the crew setup, by `plugins/blender-crew/shared/project-head.ts`. `proof` and `link` may be written
  inline or as an indented block. A text in double quotes takes JSON's escapes, one in single
  quotes `''` for a quote. `specs/blender-project-cases.json` holds the forms both parsers are tested with.
- `.drey/prompts/<id>.md` — a **prompt layer** (ADR-0131), in a workspace's
  main folder (the workspace layer) and in the *New workspaces in* folder (the owner's
  personal layer; beside them that folder's `.drey/` holds the memory for all workspaces, below). One file per
  overridable prompt id: `owner-writing.md`, `plain-writing.md` and `senior-architect.md` today. Plain Markdown, read on every call,
  its text never written by Drey (*Open* in Settings creates an empty file). Without a frontmatter (or with one that does not read) the whole
  file is an **addition**: its text follows the shipped default after a blank line; the
  personal layer comes first, then the workspace's. An optional frontmatter of two keys:
  `mode: replace` puts the file's text in the default's place, and
  `drey-prompt-version: <n>` names the default's version it replaced. A replacement that
  names an older version than the shipped one (none counts as 0) gives a notice with the
  difference in Settings, and a line in the log. An empty file
  adds nothing. Parsed by `packages/workspace/src/prompts/layer-file.ts`.
- `.drey/pia/`: what Pia remembers **about the owner** (ADR-0208), for all workspaces, in the *New workspaces in* folder.
  Read and written by `OwnerMemory` in `packages/workspace/src/memory/stores/`.
  - `memory.md`: one list line per thing, `- <YYYY-MM-DD> · <ticket or a long dash> · <who>/<how> · <text>`, at most 300
    characters of text and 200 lines. `you/conversation` stands for his own words from a chat; `- <date> · you · <text>` is
    what he wrote on the Memory page; `pia/assistant` is what he confirmed on a card. ` [pinned]` at the end keeps a line in place
    when room is made. A line of another form counts as his and is kept as it is.
  - `memory-removed.md`: the lines that left, oldest first, each `- <date> <why> · <the old line>`; the newest 200
    stay. `deleted`: he let it go; `edited`: another line took its place; `dropped`: he took it back; `full`: it made room.
    A row of another form stays where it stands.
  - `private/`: what a chat learned after it read something *Private*, in the same form: `memory.md` about him, and
    `projects/<workspace id>/` with the files of `.drey/memory/`. Only a model that may read *Private* gets it.
- `.drey/memory/` — the **workspace memory** (ADR-0127), in the main
  folder only; read and written through
  `packages/workspace/src/memory/`: the format, and `ProjectMemory`, through which Drey and
  Crew's engine write, one after the other under one lock (`projectMemoryLock`). It is not in `.drey/.gitignore`, so a main
  folder that is a repository tracks it and it travels with the workspace;
  there **every write is one commit** of `.drey/memory/` alone (ADR-0127's commit rule: a stored, edited or deleted insight, the dream's
  whole change; `git commit -- .drey/memory`, so what the owner staged stays
  staged; a use count rides the next commit; a refused commit leaves the
  files written);
  hidden from tree, note search, tags and Pia's note context like every
  dot-folder.
  - `<id>.md` — **one insight per file**. The id is `<YYYY-MM-DD>-<slug of the
    title>` (lowercase letters, digits, dashes, at most 80 characters; `-2`,
    `-3` … when a live or an archived insight has it). Markdown with YAML frontmatter; the body is the
    insight's text (at most 2,000 characters). Keys, written in this order:
    - `title` (required) — one line, at most 200 characters: the rule itself, which the
      index and a prompt show. A file without frontmatter reads as an owner's insight titled by
      its first line.
    - `roles` (optional) — a list of `architect`, `planner`, `builder`, `reviewer` and
      `tester`: for whom the insight is. Any other name is dropped. Absent = architect, planner and builder;
      an empty list = nobody. `reviewer` and `tester` judge the work of others, so they
      count only where the owner ticked them on the Memory page. The file alone does not prove
      that, so a reader leaves the two out unless `memory-roles.json` in the home of Drey Service proves it.
      It holds a digest of the line as he left it. His own change in the settings renews the digest, any other change makes it void.
    - `source` — `run` (a worker's session), `pia` (also a merge the owner confirmed), `owner` or `dream` (an
      insight a dream wrote in place of others); absent or unknown =
      `owner`.
    - `ticket` — the ticket the session worked (`T-0042`); absent for Pia's
      chat and the owner.
    - `run` — the run id of a worker's session.
    - `created` — `YYYY-MM-DD`, the day it was stored.
    - `updated` — `YYYY-MM-DD` of the owner's last edit on the Memory page.
    - `used`, `useful` — how often it was used (a session's `memory_read`)
      and rated useful (a session's `memory_useful`); written as `0` for a
      new insight.
    - `last-used` — `YYYY-MM-DD` of the last use or rating; absent = never.
    - `merged-from` — on an insight a dream wrote: the ids it replaced.
    - `replaces` (optional): on an insight that corrects one a session's work
      disproved (`memory_save` with `replaces`): the id of the refuted one, now
      in `archive/`.
    - `corrects` (optional): the id of an entry this one says is wrong and that only the owner
      may take out. Both stand until he decides, and no tidying touches either; then the key goes.
    - `brought-back` (optional): `YYYY-MM-DD`, the day the owner took it out of `archive/`. From then on it leaves
      only on his word.
    - **Every other key is kept as read** and written back after the known
      ones, so a later version's fields (the dream's merge marks)
      survive an edit by this one — no migration (older files read
      unchanged).
  - `index.md` — **generated**, rewritten after every change, never edited by
    hand: `# Workspace memory`, a blank line, then one line per insight —
    `- <id>: <title> (<ticket, else the source>, <created>)` — in the **order
    by use**: insights younger than 7 days first, newest first; then
    by `useful`, `used`, the last use (else `created`), all descending —
    until the **cap of 50 lines or 6,000 characters**. What does not fit stays
    on disk and on the page until the dream archives it. Every worker's brief
    and every turn of Pia gets this index.
  - `dreams.md` — **the dream's log**, written by Drey, never an
    insight: YAML frontmatter `dreams:`, a list newest first, at most 30, each
    `date` (`YYYY-MM-DD`), `ticket` (the dream job), `merged` (insights folded
    into a merged one), `resolved` (contradictions resolved), `archived`
    (archived as unused, over the cap or by the dream's judgement), `live`
    (insights left), optional `note` (e.g. `the report held no plan`); a line
    of prose under it. The Memory page shows the first entry.
  - `archive/`: **where the dream moves insights, and a correction the one it
    refutes**; nothing is deleted, and a file there is never overwritten (a second insight of the same
    id gets `-2`, `-3` …). The same file, read by nobody, with three keys added after the
    known ones: `archived` (`YYYY-MM-DD`), `archived-why` (`merged` |
    `resolved` | `unused` | `over-cap` | `dream` | `refuted` | `deleted`) and, for a merge, a
    resolved contradiction or a refuted insight, `merged-into` (the new insight's id). `unused` stands
    only on older files: nothing leaves because of its age (ADR-0208). **Over
    the cap** = the lowest-ranked beyond 50 live insights, never one of the owner's own (`source: owner`). **Deleted** = the owner deleted it on the Memory page.
- `.drey/agents-memory/` — the **memory for all workspaces** (ADR-0166), in the
  *New workspaces in* folder: the same files as `.drey/memory/`, with `index.md` and `archive/`. Only the owner
  writes there, on the Memory page; there is no dream, no use count and no commit.
- `.drey/tickets/` — the workspace's own **ticket store**, a
  dricket store on the lifecycle stages (its own git repository), made by the
  tickets engine on the board's first read while the workspace is active; and
  `.drey/.gitignore`, written by Crew while the workspace is made and by the engine before it makes
  or adopts the store, naming `tickets/`, so a main
  folder that is itself a repository never tracks the store. A main folder that
  already is a git working tree (an existing repository taken as the main
  folder) gets `/.drey/tickets/` in its `.git/info/exclude` instead —
  local, nothing new committed. Only in the main
  folder; hidden from tree and indexes like every dot-folder. Right
  after `dk init` the engine writes `.drey/tickets/README.md` (what the folder
  is, that Drey manages it, what is safe to touch) and names `/README.md` in the
  store's own `.git/info/exclude`, so dk's clean-checkout check (`dk sync`) and
  a remote store's `git clean` never see it; an existing README is never
  rewritten, an adopted store gets none.
- **The crew home** (ADR-0116) is no folder of any vault or
  workspace: on a device that works in workspaces and has no tickets vault, the
  tickets plugin makes it at `<New workspaces in>/.crew` — a git repository whose
  first commit is its `README.md` — and the engine's *Initialize board* fills it
  like a fresh tickets vault (`tickets/_meta/…`, the default crew), with no
  `store:` in its `pipeline.md`. An existing tickets vault is the crew home where
  it is; `~/.drey-engine/crew-home.json` names it.
- `.drey/workspace.md` — the **workspace definition** (ADR-0116, req-494;
  portable), in the workspace's main folder **or in one of its
  Git folders** (so whoever has the repository can open the workspace):
  Markdown with YAML frontmatter, read and written through
  `packages/workspace` (the core writes, the crew reads). A dot-folder,
  hidden from tree and indexes. Keys:
  - `id` (required) — lowercase letters, digits, dashes; minted from the
    name once and never changed; a ticket's `project:` names it.
  - `name` (required) — what the switcher, Files and the board show.
  - `icon` — one emoji; absent = the coloured initial.
  - `color` — `#rrggbb`; absent = the default.
  - `folders` — map *name → `{ url?, branch?, path?, readonly? }`*;
    one entry per folder besides the main one, no kind. The name is what a
    ticket's `repo:` uses when the folder is a Git repository. The `url` is what
    makes two checkouts the same repository and what a missing folder is cloned
    from; `path` is an optional layout hint relative to the main folder;
    `readonly: true` is the folder's *Read only* switch (nothing is written into
    it; the crew does not build in it). **Whether a folder is a Git repository is
    never stored** — Drey sees it on disk (a working tree, or a `url` to clone).
  - `repositories` and `references` — the keys of older files,
    still **read**: `repositories` as writable folders, `references` as folders
    with `readonly: true` (a name two keys hold keeps its first entry). The
    writer never writes them: the next save of a definition writes `folders`.
  - `docs`: `main:<folder>`, where the crew writes documents (ADR-0104).
    The folder is relative to the main folder; `tickets/`, the chats folder,
    a dot-folder, a drive letter or `..` in it make it no document folder,
    with a line in Settings' problems. `<repository>:<folder>` is still read
    and kept, but nothing is written there; that is a line in the problems
    too.
  - `chats` — the chats folder inside the main folder,
    where the assistant writes chat notes; absent = `chats`. Read and
    written through `readChatsDir` (`packages/workspace/src/chats-folder.ts`):
    trimmed, `\` read as `/`, repeated and outer slashes dropped, spaces
    inside names kept. Refused, with a line in Settings' problems and
    `chats` used instead: a drive letter, a UNC path, `.` or `..`, a
    dot-folder, a name ending in a space or a dot, a character Windows
    forbids, a folder named `tickets`. The writer leaves the key out when it
    is `chats`.
  - `daily`, `templates`, `prompts` — the daily notes' root, the templates
    folder and the prompts folder inside the main folder. Each is
    optional: absent, this device's setting applies (the app config's
    `daily.dir`, `templates.dir`, `templates.promptsDir`), so an existing
    setup reads what it read before; the first edit on Settings → Workspace
    writes the key, an empty field removes it. Read through
    `readMainFolderPath` (`packages/workspace/src/note-folders.ts`) with the
    same rules and refusals as `chats`; a refused value is a problem line and
    the device's setting applies. Main lays the active workspace's keys over
    the app config (`electron/note-folder-overlay.ts`), so every reader of
    `daily.dir` / `templates.dir` / `templates.promptsDir` follows the
    workspace without knowing it.
  - `deny` — a list of patterns: what no model and no program reads in
    this workspace's folders: the note tools of the Assistant, Pia, a crew
    worker and a program on Drey's vault server, the repository tools and
    the crew. **Added to** the built-in list
    (secrets, keys, credential files, `.git`, `node_modules`, credential
    folders; `packages/workspace/src/deny/built-in-deny.ts`, written in the
    same syntax). `.gitignore`-like, case-insensitive, `\` read as `/`:
    `*` any run inside one name, `?` one character, `**` any number of
    folders, `{a,b}` one of the listed literal alternatives (not nested, no
    wildcard inside). Without a `/` inside, a pattern matches a file or
    folder name at any depth (a matching folder with everything in it; a
    trailing `/` changes nothing); with one, or a leading `/`, it matches
    from the root of the folder it is read in (the vault, the repository) and
    everything below; a link is judged by where it leads. A folder in several
    workspaces, also as a folder inside or around another's, keeps every
    one's list, for the note tools and the code tools alike. A `deny` or a
    `folders` that cannot be read whole
    closes the workspace to every reader, and stays in the file as written
    until it is corrected: a save of anything else in Drey writes it back
    unchanged. A workspace **only
    adds**: there is no `!` re-include and no other shape — a map, a switch
    or a number under `deny` is refused whole. An entry that does not read
    as a pattern (empty, `!…`, absolute, `.`/`..`, `[…]`, a broken or nested
    `{…}`, more than 200 characters, more than 4 wildcards, more than 256
    spelled names, a control character) is left out with a line in
    Settings' problems; at most 100 patterns are used. The built-in list
    holds whatever the key says. One pattern written as text is read as a
    one-entry list; an empty list is left out by the writer. Parsed by
    `DenyList` (`packages/workspace/src/deny/`), the one list every reader
    of repository files asks; Settings → Workspace → *Repository tools*
    edits it, one pattern per line.
  - The **body** is the purpose: a few sentences for the crew's brief and
    the assistant.

  **The file holds no absolute path**: the writer keeps only
  relative layout hints; an absolute path is read (tolerant) but never
  written. Where each source is on a device — the main folder, a clone, an
  added or located folder — and where the definition is kept live in
  `<userData>/workspace-config.json` version 2 (`newWorkspacesIn`, and per
  workspace `mainFolder`, `definitionIn`, `paths`, and `earlier`: where a
  source lay before another folder was used in its place); version 1 is not read.
  Two keys are optional (ADR-0149): `notesWorkspaceId` names the workspace whose
  main folder is the notes folder, and `notesOnly: true` on a workspace says that
  it is nothing else and no project. A file without them is read as before.
  A source without a path of its own on this device resolves to its hint,
  else to `<main folder>/<name>` (where a clone lands). A repository whose
  hint is `.` is the main folder itself (an existing Git repository
  used as the workspace folder is the crew's repository too). A repository's
  `branch:` is its integration branch — ticket branches are cut from it and
  the sign-off merges into it. Drey writes it when the repository
  joins: the branch its HEAD names (a clone's: the remote's default, or the
  unborn `init.defaultBranch` of an empty remote), `main` for a repository
  Drey makes, or the branch picked in New workspace…; Settings → Workspace
  changes it. A definition without the key still works: the catalog reads the
  branch from HEAD on this device. A malformed file
  still opens the workspace with its main folder; Settings → Workspace lists
  what failed.

  ```markdown
  ---
  id: drey
  name: Drey
  icon: "🦉"
  color: "#8ecbef"
  folders:
    drey:
      url: https://github.com/example/notes.git
      branch: main
    Specs archive:
      readonly: true
  docs: drey:docs/concepts
  chats: 6 - Ressources/AI Chats
  templates: 6 - Ressources/Templates
  deny:
    - "*.sql"
    - fixtures/customers/
  pia:
    sources:
      main: open
    folders:
      main/journal: none
  ---
  A local note app and its Crew.
  ```

  **`pia:`: what a model may read** (the Assistant, a companion, crew runs; the key keeps its old name).
  A map of three: `default`, the state of a folder no rule names (absent =
  `ask`, the owner's decision); `sources`, a state per source of the
  workspace by its name — `main` is the main folder; `folders`, a state per
  folder inside a source, by `<source>/<folder>` with `/` between the
  folders. A state is `open` (the Settings card's *Allow*), `ask` (the former *On request*, ADR-0141: still read, read as `open`), `none`
  (*Deny*) or `private` (*Private*: `open` for a
  connection whose flag *May read private folders* is on, closed — never
  asked for, never granted — for any other). `local`, an older word,
  is still read as `private`; the writer writes `private`.
  Tolerant and closed: a default that is not one of the four reads as `ask`, a rule that does not read is
  left out with a problem line, and any other shape (a list, a switch, a
  text) leaves every folder at the default. A problem line of `pia:` marks the
  workspace `piaUnreadable`, and the read point then closes all of it to every
  reader, crew runs included (ADR-0141): a rule left out never falls to an open
  folder. The writer puts `pia:` after `deny:`
  and leaves it out when the right is the initial one (`ask`, no rules);
  parser and writer round-trip. The rule that counts for a path is the one on
  the deepest folder of it, then the source's, then the default — keys are
  compared without regard to case, and a path that leaves its source is
  closed (`piaAccessOf`, `packages/workspace/src/pia-access.ts`). Settings →
  Workspace sets it on the card *Assistant access* (with a companion, its name; the lists *Allow*, *Private*,
  *Deny*); the read point reads it (ADR-0130, ADR-0141).
  A rule lies on the folder, not on its name: a rename, move or copy made in
  Drey carries the rules of the folder and of everything in it, in every
  workspace that holds it (`electron/workspace/access-marks.ts`). The rule for
  the new name is in the file before the folder has it; the old one goes after,
  so a crash leaves both. A folder inside a source that joins as a source of
  its own takes its rules along, and gives them back when it is removed. A rule
  whose folder is not there (renamed outside Drey) stays in force for its path,
  and the card says that the folder was not found. The file is read again when
  it changed on disk, before the next reader is judged. While it is out of reach
  (missing, empty, its header unreadable, the main folder away), the workspace is
  closed with every folder it had: the device config keeps its folders, `pia:` and
  `deny:` as read last (no address, no description) and where the sources lay (`lastRead`, `electron/workspace/last-read.ts`), for this
  only. It is never used while the file can be read and never written back. A closed folder that takes a name with a looser rule of an
  earlier folder keeps its own state. No vault tool writes, moves or deletes `.drey/workspace.md`
  or a folder that holds it. While the device config itself cannot be read,
  Drey sends Drey Service neither lists nor vaults, and reads the file again until it can. A vault id no
  workspace names is closed once there are workspaces. Drey Service gets the file's path with the lists
  (`definitionFile` in `workspaces.registered`) and compares the two before every start and every read of a worker. A
  workspace whose file differs or cannot be read is closed whole, also where another workspace holds the same folder;
  the others go on. A session picked up again (resume, reopen, a restart with a note) is judged by the lists of that
  moment, not by those of its first start.

  **`foreign:`: folders with text from others** (ADR-0152). A list of keys, `<source>` or `<source>/<folder>`, with the
  source names of `pia:` (`main` is the main folder). It covers everything below a folder, closes nothing and is
  independent of `pia:`. After a conversation has read from one, each change of the vault is asked. The marks of every
  workspace count. An entry that names no folder inside a source, or a value that is neither a list nor one key, is a problem line; it marks
  the workspace `foreignUnreadable`: every folder of it counts as marked, and Settings changes nothing until the file is
  fixed. The marks follow their folder and are remembered in `lastRead` like the rules of `pia:`. The writer leaves the
  key out when no folder is marked. Settings → Workspace sets it on the card *Text from others*, and the folder menu in
  Files (`packages/workspace/src/foreign-marks.ts`).

  **`language:` — the project language.** `en` or `de` (the English
  name, `English` / `German`, in any case, reads too); absent = English (owner). It governs the ticket text taken over as a
  specification and the documents and notes written for the project; never
  identifiers; comments, commit messages and UI strings follow the repository's
  own instructions, and the project language only where those say nothing. A
  value it does not know is one problem line and English holds.
  The writer puts it after `pia:` as the file or Settings set it (choosing
  English removes the key); parser and writer
  round-trip, and `workspaces.registered` carries it to the engine
  (`packages/workspace/src/language.ts`).

  **Keys this version does not know** are kept: the parser collects each as
  its source text — the key, its value and what follows up to the next key
  (`WorkspaceDefinition.other`, `kept-keys.ts`) — and the writer puts them back
  after its own, as written (`010` stays `010`, an empty value stays empty,
  quotes and comments stay), so a newer Drey's key survives a save by this one. **Limit:** a
  Drey before this change drops every key it does not read, `language:`
  included, when it saves the workspace from Settings. The owner's **conversation
  language** is not a key of this file: it is an app setting of the device
  (`conversation.language`). A later per-workspace override of it would be one
  more optional key here, read by `conversationLanguageOf`; a file without it
  keeps the setting, so it needs no migration — not built.
