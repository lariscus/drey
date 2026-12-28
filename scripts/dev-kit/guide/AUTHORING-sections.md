## Folder and build

```
plugin/
  plugin.json       manifest
  strings.en.json   your texts (optional)
  main/index.ts     main side, Node (optional)
  renderer/index.ts window side, plain DOM (optional), with its .css files
  shared/           types and pure code both sides use (optional)
  prompts/          prompt files for the main side (optional)
  vendor/           files to ship as they are (optional)
```

`npm run build` (`@drey/plugin-tools/build-plugin.mjs`) writes `dist/<id>/`, and that folder is what Drey loads:

- `main/index.ts` becomes one CommonJS file with everything it imports, `renderer/index.ts` one ES module.
- Every `.css` file under `renderer/` is copied to the same place. Name each one in the manifest, such as
  `"css": ["renderer/panel.css"]`, or `@import` it from a named one: Drey loads these, and the build checks it.
- What comes out is judged by the same code as Drey's installer. The build refuses a wrong manifest, a text key or message
  that is not allowed, a missing file and a version Drey does not have, each with the rule and an allowed example.
- `prompts/` is copied. The content of `vendor/` lands at the plugin's root, so `vendor/webapp/` is `plugin://<id>/webapp/`.

| To | Run |
|---|---|
| look at the plugin | `npm run try`: builds it and starts the kit's Drey with it and the notes of `try/`. Nothing is installed |
| install it in the Drey you work with | `npm run package`: builds it, writes `dist/<id>-<version>.zip` and prints the path. Then *Settings → Panels and plugins → Install…* and a restart |

A running Drey keeps the code it started with.

When you hand a build to somebody, say all the steps: `npm run package` in a terminal in the project's folder (in Drey that is the *Terminal* panel, a plugin that may first have to be switched on under *Panels and plugins*), then *Install…* on the same page, choose the `.zip`, restart.

## Renderer rules

**Plain DOM.** The host gives you an element, you fill it and return a function that cleans up. No Angular, no Node.

**What you may import at runtime:** your own folder and the `@drey/*` packages. The build bundles them into your one file
and refuses any other package, with the importing file named. Take CodeMirror from `api.editor.cm` and import only its
types: a second copy of a CodeMirror module breaks the editor silently.

**Styles.**

1. Prefix every class with your plugin id. Your stylesheet applies to the whole window.
2. Take colours, sizes, spacing and radii from Drey's tokens: `--text-*`, `--bg-*`, `--fs-*`, `--space-*`, `--radius-*`,
   `--accent*`, `--font-*`. Themes, type size and accent then follow the user's settings. A literal colour or font size does
   not.
3. Use the app's classes for controls: `.btn` for a button with a text, `.icon-btn` for an icon button, `.seg` for a
   segmented switch. A bare `<button>` looks like the browser's. [Buttons, rows and the empty
   state](authoring/ui.md#buttons-rows-and-the-empty-state) shows them, and so does the example.
4. Never `window.alert()` or `confirm()`: after them the keyboard focus is broken on Windows. See
   [Dialogs and menus](authoring/ui.md#dialogs-and-menus).

**Content security policy.** Your module runs inside the main window's page, so its policy applies to you:

- no inline `<script>`, no `eval` or `new Function`, no string passed to `setTimeout`;
- no `fetch`, `XMLHttpRequest` or `WebSocket` to the network. Do network work in the main side;
- scripts, styles, fonts, pictures and framed pages may come from your own folder (`plugin://<id>/`);
- inline styles are fine.

The e2e fixture fails a test on any violation in the console.

## Testing

- A spec sits beside its file and runs with `npm test` (Vitest, `plugin/**/*.spec.ts`), which builds the plugin first. One that needs a DOM opens with
  `// @vitest-environment jsdom`.
- Keep logic in functions without `api` or `ctx`; the wiring around them is then thin enough for a fake. The fake hosts are
  `fakeMainContext` (`@drey/kernel/testing`) and `fakePluginApi` (`@drey/ui/testing`): you give the members your plugin
  uses, and a member you forgot is named in the error. `holdSettings(true)` makes the settings a file another
  program holds.
- `npm run e2e` runs the Playwright specs of `e2e/` against the kit's Drey, each test with a home, vault and settings of its
  own (`test` and `expect` from `@drey/e2e`, `extraPluginDir` names the folder with your built plugin).
- For a build server or another tool that wants to know which tests passed: set `TEST_REPORT_DIR` to a folder, and
  `npm test` writes `vitest.json` and `npm run e2e` writes `playwright.json` into it, beside the console output. A
  `--reporter` on the command line replaces both, the JSON file included.
- Give an element that a test looks for a `data-*` attribute, not a styling class.
