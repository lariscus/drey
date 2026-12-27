# Drey's dev kit

One fixed Drey for a plugin that lives in a repository of its own: the types and rules it is written against, the tools that build it, and the Drey it is tested in.

| In the kit | What it is |
|---|---|
| `kit.json` | the version of Drey and of the plugin SDK, the numbers of the stored formats, the commit, the platform, the Electron version, and the checksum of every file |
| `use-drey.mjs` | the command that links a kit into your project. Keep a copy of it in your repository |
| `packages/` | npm packages, see below |
| `app/` | a built Drey that runs unpacked, without Crew and without the draw.io editor |
| `docs/` | the guide for plugin authors: start with `TUTORIAL.md`, look things up in `AUTHORING.md` |
| `starter/` | a plugin that loads and does nothing, what `--new` begins with |
| `example/` | a small plugin (the web links of the open note) with an `AGENTS.md` for coding agents, a type check, lint, unit specs and one Playwright spec. Copy it to begin, as `docs/TUTORIAL.md` shows |

| Package | For |
|---|---|
| `@drey/plugin-sdk` | the types of `ctx` and `api` (`/renderer`), the manifest check |
| `@drey/kernel` | the rules and formats Drey and a plugin must apply alike: workspaces, note history, Markdown, tools for notes |
| `@drey/companion` | memory and consent of the companion |
| `@drey/ui` | the Markdown surface, the cards and the design tokens |
| `@drey/plugin-tools` | the build, the package, the TypeScript settings and the lint rules |
| `@drey/e2e` | Drey launched for a Playwright test, and helpers for its tabs, menus, docks, views, composer and terminal |

`@drey/kernel`, `@drey/companion` and `@drey/ui` have fakes under `/testing`. `fakeMainContext` (`@drey/kernel/testing`) and `fakePluginApi` (`@drey/ui/testing`) stand in for the host in a unit spec: you give the members your plugin uses, and a member you forgot is named in the error. Entries under `/internal/` belong to the packages themselves and change without notice.

Where the guide names a file in `shared/plugin-api/`, that is `@drey/plugin-sdk` here; the other folders it names are in Drey's repository.

## Take a Drey

A new plugin: *File → New plugin…* in Drey makes the project and its workspace. In a terminal, `node use-drey.mjs <kit> --new <folder> --id <id> --name <name>` writes the project; then `npm ci` and `npm run use:drey -- <kit> --take` in it.

In a repository you have, you need Node 24:

1. Copy `use-drey.mjs` to `tools/` and add the script `"use:drey": "node tools/use-drey.mjs"`.
2. Add `node_modules/` and `.drey-kit` to `.gitignore` (the example's has both).
3. `npm run use:drey -- <kit> --take`, where the kit is this folder or the `.tgz`.
4. Install what the command names, and run `npm run use:drey` once more. The command names every package of the example's `package.json` that is missing, at the version the kit was made with; in a copy of the example `npm install` fetches the same.

The third step writes `drey-version.json`. Commit it: this one line is the Drey your project is made for.

```json
{ "drey": "0.8.1+sha256.<checksum of kit.json>" }
```

The kit goes to `~/.drey-kits/`, where all projects of the machine share it (`DREY_KITS_DIR` puts it elsewhere). `.drey-kit` in your project links to it, and the packages are unpacked into `node_modules/@drey/`. The guide is copied into `.drey-docs/` of your project, so that an agent that may read only the project has it; Git ignores the folder. Folders in `~/.drey-kits/` that no project uses can be deleted.

- **On another machine**, or in CI: `npm ci`, then `npm run use:drey -- <kit>`. Any other kit than the one in `drey-version.json` is refused, and so is a damaged one.
- **In a new worktree** run `npm run use:drey` too: neither the packages nor the guide are in Git.
- **After every `npm install`** run `npm run use:drey`: npm removes packages it did not install itself.
- **A new version:** `npm run use:drey -- <new kit> --take`, copy the new `use-drey.mjs`, then run your type check and your specs. If the plugin needs something the older Drey lacks, raise `requires.sdk` in `plugin.json`.
- **Change Drey and the plugin together:** run `npm run build:dev-kit` in your checkout of Drey, then `npm run use:drey -- <checkout>/dist-dev-kit/drey-dev-kit-<version>-<platform> --take`. Do not commit the line of a kit built from uncommitted changes; the command says when it is one.

## Build, look, test

- `npm run try` in the example, `node node_modules/@drey/plugin-tools/try.mjs dist` elsewhere, starts the kit's Drey with the built plugin and with a home, settings and vault of this start only; they are deleted when the window is closed. The notes of `try/` are copied into the vault.
- `node node_modules/@drey/plugin-tools/build-plugin.mjs <plugin folder>` writes `dist/<id>/`, the folder Drey loads. It refuses what Drey's installer would refuse, with the rule and an allowed example. The main side is bundled with every package it uses. The window side may bundle its own files and what `@drey/*` gives it, nothing else.
- `npm run package` in the example, `node node_modules/@drey/plugin-tools/package-plugin.mjs <plugin folder>` elsewhere, builds the plugin and writes `dist/<id>-<version>.zip` for *Settings → Panels and plugins → Install…*.
- A Playwright spec takes `test` and `expect` from `@drey/e2e`. Every test gets a Drey of its own with a temporary home, vault and settings; `extraPluginDir` names the folder that holds your built plugin's folder. The other options are described in `DreyFixtures`.
- Extend the fixture for things of your own: `test.extend<Mine>({ ... })`, with `launchEnv` for environment variables.
- `playwright.config.ts` of the example ends what an interrupted run left behind. Keep these lines.
