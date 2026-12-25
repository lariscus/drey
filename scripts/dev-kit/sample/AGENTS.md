# A plugin for Drey

Drey is an application for Markdown notes that is extended by plugins. This project is one plugin, made with Drey's
dev kit.

## Where to read

- `.drey-docs/AUTHORING.md` is the guide: its table says which section to read for what. `.drey-docs/TUTORIAL.md` goes
  from an empty folder to an installed plugin. `npm run use:drey` writes the folder; Git ignores it, so in a new clone or
  worktree run that command first, and `ls -a .drey-docs` lists it where a search leaves ignored files out.
- The types of everything a plugin may call are in `node_modules/@drey/plugin-sdk/`.
- `plugin/main/` runs in Drey's main process (Node), `plugin/renderer/` in its window (plain DOM), `plugin/shared/` in both.
- `docs/architecture/README.md` says which parts there are and what each decides, `docs/architecture/parts-of-code.yaml` names their
  folders. A change that makes a sentence there false changes the page too.

## Commands

| Command | What it does |
|---|---|
| `npm run typecheck`, `npm run lint` | check the types and the rules for imports |
| `npm test` | builds, then runs the specs beside the sources with a fake Drey |
| `npm run build` | writes `dist/<id>/` and refuses what Drey would refuse, with the rule and an allowed example |
| `npm run try` | opens a Drey with the plugin and the notes of `try/`, to look at it. For a person: it runs until the window is closed |
| `npm run e2e` | plays `e2e/` in a Drey of its own |
| `npm run package` | writes the `.zip` for *Install…* in Drey's settings and prints its path |

## Rules

- Texts on screen are English and stand in `plugin/strings.en.json`. A key is the plugin's id and words of small letters,
  joined by underscores: `weblinks.copy_all`, not `weblinks.copyAll`.
- Buttons take Drey's classes `btn` or `icon-btn`, an empty panel shows `api.ui.state`. `plugin/renderer/index.ts` has all three.
- The user's notes may lie in several folders: read "Which notes a plugin sees" in `.drey-docs/authoring/main.md` before you
  list or read notes.
