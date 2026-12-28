# {{name}}, a plugin for Drey

Drey is an application for Markdown notes that is extended by plugins. This project is one plugin, made with Drey's
dev kit. It loads and does nothing yet.

## Where to read

- `.drey-docs/AUTHORING.md` is the guide: its table says which section to read for what. `npm run use:drey` writes the
  folder; Git ignores it, so in a new clone or worktree run that command first, and `ls -a .drey-docs` lists it where a
  search leaves ignored files out.
- `.drey-kit/example/` is a small finished plugin (a panel with the web links of the open note, its specs and an e2e spec).
- The types of everything a plugin may call are in `node_modules/@drey/plugin-sdk/`.
- `plugin/main/` runs in Drey's main process (Node), `plugin/renderer/` in its window (plain DOM), `plugin/shared/` in both.
- `docs/architecture/README.md` says which parts there are and what each decides, `docs/architecture/parts-of-code.yaml` names their
  folders. A change that makes a sentence there false changes the page too.

## Commands

| Command | What it does |
|---|---|
| `npm run check` | type check, lint, build and specs: everything that has to pass |
| `npm run typecheck`, `npm run lint` | check the types and the rules for imports |
| `npm test` | builds, then runs the specs beside the sources with a fake Drey |
| `npm run build` | writes `dist/{{id}}/` and refuses what Drey would refuse, with the rule and an allowed example |
| `npm run try` | opens a Drey with the plugin and the notes of `try/`, to look at it. For a person: it runs until the window is closed |
| `npm run e2e` | plays `e2e/` in a Drey of its own |
| `npm run package` | writes the `.zip` for *Install…* in Drey's settings and prints its path |

## Rules

- A stylesheet lies under `plugin/renderer/` and is named in `plugin/plugin.json`: `"css": ["renderer/panel.css"]`.
- A panel stays open for days: read the date, the notes and what is private again when a note changes
  (`ctx.vault.onChanged`), when a new day begins and when the user comes back to the window.
- Keep what the user decided about a note while its file is missing: a folder can be away for a day and come back.
- Texts on screen are English and stand in `plugin/strings.en.json`. A key is the plugin's id, with `_` for `-`, and words of
  small letters, joined by underscores: `{{key}}.copy_all`, not `{{key}}.copyAll`.
- Buttons take Drey's classes `btn` or `icon-btn`, an empty panel shows `api.ui.state`. The example has all three.
- The user's notes may lie in several folders: read "Which notes a plugin sees" in `.drey-docs/authoring/main.md` before you
  list or read notes.
- A plugin that is installed again needs a higher `version` in `plugin/plugin.json`.
