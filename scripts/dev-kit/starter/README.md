# {{name}}

A plugin for Drey. It loads and does nothing yet: `plugin/main/index.ts` runs in Drey's main process, `plugin/renderer/index.ts` in its window.

In this folder, with Node 24:

- `npm run try` opens a Drey of its own with the plugin and the notes of `try/`.
- `npm run check` checks types and rules, builds the plugin and runs its specs.
- `npm run package` writes `dist/{{id}}-<version>.zip`. Install it in Drey: *Settings*, *Panels and plugins*, *Install…*, then restart. For an update raise `version` in `plugin/plugin.json` first; settings and data stay.

The guide is `.drey-docs/AUTHORING.md`. After a fresh clone: `npm ci`, then `npm run use:drey`.
