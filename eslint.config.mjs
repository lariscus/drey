// @ts-check
import { readdirSync } from 'node:fs';
import tseslint from 'typescript-eslint';
import { barrelRule } from './scripts/eslint-barrel-rule.mjs';
import { inlineImportsPlugin, withInlineImports } from './scripts/eslint-import-rule.mjs';
import { PLUGIN_IMPORTS, RENDERER_IMPORTS } from './scripts/eslint-plugin-rules.mjs';

/**
 * This config is intentionally narrow. It is not a style pass over the
 * codebase -- it enforces four things:
 *
 * 1. The feature-module barrels (ADR-0016): code outside a module must
 *    import through the module's `index.ts`, never reach into a file inside
 *    it. A module is any folder of the base with an `index.ts`; the rule
 *    finds them itself (`scripts/eslint-barrel-rule.mjs`). The feature
 *    plugins under `plugins/` follow ADR-0044 instead.
 * 2. The plugin authoring rules (ADR-0044): plugins never import
 *    `@codemirror/*` or `@angular/*` at runtime (extensions compose from
 *    the host's CM module instances -- a plugin's own copies break facets
 *    silently -- and plugin UI is plain DOM, not Angular), and a plugin's
 *    renderer entry has no Node access.
 * 3. No promise is dropped by accident (`no-floating-promises`,
 *    `no-misused-promises`): most of the app is async IPC, and a call
 *    nobody awaits loses its error. A promise that is meant to run on its
 *    own is marked `void`, with its failure handled where it matters.
 *    These two rules need type information, so every linted file must
 *    belong to one of the tsconfig projects listed below.
 * 4. The dependency rules between the four parts (docs/architecture/README.md,
 *    INV-SYS-04): `shared/` imports from none of the others,
 *    renderer and main never import each other, the base imports no
 *    plugin, and a plugin imports only its own folder and `shared/`.
 *    They run under `@typescript-eslint/no-restricted-imports`. Type-only
 *    imports count too -- the contract between the parts is `shared/` --, and
 *    so do `import('…')`, `require` and mocks (`scripts/eslint-import-rule.mjs`).
 */

/** A relative import that reaches into one of the repo's top-level parts. */
const layer = (dir, message) => ({ group: [`**/${dir}/**`], message });

const NO_RENDERER = {
  // `**/src/**` alone would also match `packages/*/src/**` — the engine's
  // sources live under its own package and are reached from the plugin by
  // design (ADR-0088). The negation keeps the layer rule root-only.
  group: ['**/src/**', '!**/packages/**'],
  message: 'Only the renderer imports `src/`. What both sides need belongs in `shared/`.',
};
const NO_MAIN = layer(
  'electron',
  'Only the main process imports `electron/`. What both sides need belongs in `shared/` (`shared/ipc-api.ts` is the contract).',
);
const NO_PLUGINS = layer(
  'plugins',
  'The base never imports a plugin -- it reaches plugin behaviour through a registry the plugin filled (ADR-0044).',
);
const NO_APPS = layer(
  'apps',
  '`apps/` is the served client surface -- nothing imports it; it consumes the engine API, never the other way round.',
);
/** A package runs without Drey around it: in a plain Node process, in Drey Service, in the specs. */
const NO_ELECTRON_MODULE = {
  group: ['electron', 'original-fs'],
  message: 'A package runs without Electron: what it needs of the app is handed in by the host.',
};
const NO_LIBS = {
  group: ['**/libs/**', '@mission-ui/**', '@angular-text/**', '@markdown-surface/**', '@cards/**', '@board-surface/**'],
  message: '`libs/` holds what a window draws. A package has no window; what both need belongs in `shared/`.',
};

const ENGINE_LAYERS = [NO_RENDERER, NO_MAIN, NO_ELECTRON_MODULE, NO_LIBS, NO_PLUGINS, NO_APPS];
const NODE_BUILTINS = {
  group: ['node:*', 'fs', 'fs/*', 'path', 'os', 'child_process', 'http', 'https', 'net', 'util', 'crypto', 'stream'],
  message: 'This part of the Crew runner reaches the machine through a port in fleet/ports (ADR-0096), never a Node module.',
};
/**
 * `packages/companion` (req-541, ADR-0118): Pia's companion core is host-neutral -- besides the engine's
 * layer rules it imports no tickets engine and no Node module (the host hands in its files). A module
 * under `src/modules/<name>/` imports only the four core interfaces (`src/core`, which re-exports the
 * tool loop and the context assembler from `shared/llm`) and its own folder.
 */
const COMPANION = 'packages/companion/src';
const NO_ENGINE = {
  group: ['**/tickets-engine', '**/tickets-engine/**', '@drey/tickets-engine', '@drey/tickets-engine/**'],
  message: 'The companion core is host-neutral (ADR-0118): the tickets side reaches Pia only through engine records and cards the host maps.',
};
const COMPANION_NO_NODE = {
  group: NODE_BUILTINS.group,
  message: 'The companion core reaches the disk through the CompanionFiles port its host hands in (ADR-0118), never a Node module.',
};
const COMPANION_MODULE_ONLY = {
  regex: String.raw`^\.\./(?!\.\./core(/index)?$)`,
  message: 'A companion module imports only the four core interfaces (../../core) and its own folder (ADR-0118).',
};
const PLUGIN_IDS = readdirSync(new URL('./plugins', import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

/** From inside `plugins/<id>/`, every way up and over into a sibling plugin. */
const otherPluginPatterns = (id) =>
  PLUGIN_IDS.filter((other) => other !== id).map((other) => ({
    group: ['..', '../..', '../../..', '../../../..'].map((up) => `${up}/${other}/**`),
    message: `A plugin never imports another plugin (\`${other}\`) -- share through \`shared/\` or a base registry (ADR-0044).`,
  }));

/**
 * Modules other code still reaches into, not held to the barrel rule. `shared/plugin-api` stays: it has two public
 * files by design, `index.ts` for the main process and `renderer.ts` for the window. The list only shrinks.
 */
const OPEN_MODULES = ['shared/plugin-api'];

/** Entries beside a module's barrel: they carry `yaml`, which window code must not get through it, or lead to the reader of code. */
const SECOND_ENTRIES = ['shared/architecture-change/built', 'shared/architecture-levels/rules-file', 'shared/conversation/vault-store'];

/**
 * The i18n runtime is host-owned (ADR-0091): a plugin reads the catalog
 * through `api.i18n` / `ctx.i18n`, never by bundling `shared/i18n` (it
 * carries the ICU library; the plugin build would fail on the package
 * import anyway, this names the rule). Types may still be imported.
 */
const NO_I18N_RUNTIME = {
  group: ['**/shared/i18n', '**/shared/i18n/**'],
  allowTypeImports: true,
  message:
    'A plugin reads the catalog through `api.i18n` (renderer) / `ctx.i18n` (main) -- the host owns the one ICU runtime (ADR-0091); `import type` is fine.',
};

export default tseslint.config(
  {
    ignores: ['dist/**', 'dist-electron/**', 'dist-plugins/**', 'dist-packages/**', 'dist-dev-kit/**', 'dist-tools/**', 'scripts/packages/sample/**', 'scripts/dev-kit/sample/**', '.angular/**', '.check-cache/**', '.tools/**', 'node_modules/**', 'plugins/*/vendor/**'],
  },
  {
    // Only a few rules are enabled, so don't flag inline disables that
    // target rules this config doesn't run.
    linterOptions: { reportUnusedDisableDirectives: 'off' },
  },
  {
    // Register the plugin so rule names in existing inline disable
    // directives resolve.
    files: ['**/*.ts'],
    plugins: { '@typescript-eslint': withInlineImports(tseslint.plugin) },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: [
          'electron/tsconfig.json',
          'electron/tsconfig.spec.json',
          'tsconfig.app.json',
          'tsconfig.spec.json',
          'apps/service-window/tsconfig.app.json',
          'apps/service-window/tsconfig.spec.json',
          'apps/quick-capture/tsconfig.app.json',
          'apps/picture-desk/tsconfig.app.json',
          'libs/markdown-surface/tsconfig.json',
          'libs/cards/tsconfig.json',
          'libs/board-surface/tsconfig.json',
          'plugins/tsconfig.main.json',
          'plugins/tsconfig.renderer.json',
          'packages/drey-service/tsconfig.json',
          'packages/workspace/tsconfig.json',
          'packages/web-tools/tsconfig.json',
          'packages/companion/tsconfig.json',
          'packages/code-facts/tsconfig.json',
          'packages/architecture-check/tsconfig.json',
          'tsconfig.e2e.json',
        ],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
    },
  },
  {
    files: ['electron/**/*.ts', 'shared/**/*.ts', 'src/**/*.ts'],
    plugins: { drey: { rules: { 'module-barrel': barrelRule } } },
    rules: {
      'drey/module-barrel': ['error', { root: import.meta.dirname, parts: ['electron', 'shared', 'src/app'], open: OPEN_MODULES, entries: SECOND_ENTRIES }],
    },
  },
  {
    // The dependency rules between the four parts (docs/architecture/README.md, INV-SYS-04).
    files: ['shared/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { patterns: [NO_RENDERER, NO_MAIN, NO_PLUGINS] },
      ],
    },
  },
  {
    // The tickets engine (ADR-0088): a pure package -- its own folder, other
    // packages and the repo's shared/, never Drey (src/, electron/, libs/), never a
    // module of Electron, a plugin or an app. Until E2 the shipping compile runs inside the plugin
    // main tsc program (single rootDir = repo root); the boundary is what
    // keeps the later process split honest.
    files: ['packages/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: ENGINE_LAYERS }],
      // The backend OOP rule (docs/agents/tickets.md "Backend OOP rule",
      // ADR-0096, owner 2026-11-08): short files, short functions, no god
      // objects. Counted without blank lines and comments. Today's
      // offenders are the baseline below, which may only shrink.
      'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      'max-params': ['error', 4],
      complexity: ['error', 12],
      'max-classes-per-file': ['error', 1],
    },
  },
  {
    // Specs: a describe block is one long function by nature; only the
    // file limit applies, at 400. The ticket store contract is a spec suite
    // written once and run against both stores (req-992).
    files: ['packages/**/*.spec.ts', 'packages/**/*.fake.ts', 'packages/tickets-engine/src/store/store-contract.contract.ts'],
    rules: {
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': 'off',
      'max-params': 'off',
      complexity: 'off',
      'max-classes-per-file': 'off',
    },
  },
  {
    files: [`${COMPANION}/**/*.ts`],
    ignores: [`${COMPANION}/**/*.spec.ts`, `${COMPANION}/**/*.fake.ts`],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [...ENGINE_LAYERS, NO_ENGINE, COMPANION_NO_NODE] }],
    },
  },
  {
    files: [`${COMPANION}/modules/**/*.ts`],
    ignores: [`${COMPANION}/**/*.spec.ts`, `${COMPANION}/**/*.fake.ts`],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [...ENGINE_LAYERS, NO_ENGINE, COMPANION_NO_NODE, COMPANION_MODULE_ONLY] }],
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [NO_MAIN, NO_PLUGINS] }],
    },
  },
  {
    files: ['electron/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        { patterns: [NO_RENDERER, NO_PLUGINS] },
      ],
    },
  },
  {
    // The Markdown surface lib (E12-6, milestone 133): CodeMirror + the
    // dialect, shared by Drey's editor and Mission Control. It knows no
    // Angular, no Electron and no host -- its own folder and shared/ only.
    files: ['libs/markdown-surface/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@angular/*', '@angular'],
              message: 'The Markdown surface lib is framework-free: the Angular wrappers live in src/ and libs/mission-ui.',
            },
            NO_RENDERER,
            NO_MAIN,
            NO_PLUGINS,
            NO_APPS,
          ],
        },
      ],
    },
  },
  {
    // The cards lib (req-895): the one question card (and, with req-896, the plan card) as plain DOM, shared by
    // Drey's plugins (through `api.ui`) and Mission Control. Like the Markdown surface it knows no Angular, no
    // Electron and no host -- its own folder and shared/ only; the catalog comes in from the host.
    files: ['libs/cards/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@angular/*', '@angular'],
              message: 'The cards lib is framework-free: Mission Control wraps it, plugins reach it through `api.ui`.',
            },
            NO_RENDERER,
            NO_MAIN,
            NO_PLUGINS,
            NO_APPS,
            { ...NO_I18N_RUNTIME, message: 'The cards lib reads the catalog through the `t` its host hands in; `import type` is fine.' },
          ],
        },
      ],
    },
  },
  {
    // The board lib (req-891, ADR-0134): the lanes, folds, filters, sorts and drag every board shares, drawn by the
    // renderer for plugins (`api.ui.createBoard`) and mounted by Mission Control. Framework-free like the Markdown
    // surface: its own folder and shared/ only; the catalog comes in from the host.
    files: ['libs/board-surface/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@angular/*', '@angular'],
              message: 'The board lib is framework-free: the host hands it to plugins through api.ui.createBoard.',
            },
            NO_RENDERER,
            NO_MAIN,
            NO_PLUGINS,
            NO_APPS,
            { ...NO_I18N_RUNTIME, message: 'The board lib reads the catalog through the `t` its host hands in; `import type` is fine.' },
          ],
        },
      ],
    },
  },
  {
    // The Angular text helpers both the service window and Mission Control use: Drey's, on `shared/` alone.
    files: ['libs/angular-text/**/*.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': ['error', { patterns: [NO_RENDERER, NO_MAIN, NO_PLUGINS, NO_APPS] }],
    },
  },
  // Plugin authoring rules (ADR-0044 rules 1 + 2) plus the plugin's side of
  // the dependency rules: its own folder and `shared/`, nothing else.
  ...PLUGIN_IDS.map((id) => ({
    files: [`plugins/${id}/**/*.ts`],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            ...PLUGIN_IMPORTS,
            NO_RENDERER,
            {
              ...NO_MAIN,
              message:
                'A plugin works through its `MainPluginContext` and `shared/`, never a file under `electron/` (ADR-0044).',
            },
            NO_APPS,
            NO_I18N_RUNTIME,
            ...otherPluginPatterns(id),
          ],
        },
      ],
    },
  })),
  {
    files: ['plugins/*/renderer/**/*.ts'],
    plugins: { 'inline-imports': inlineImportsPlugin(tseslint.plugin) },
    rules: { 'no-restricted-imports': ['error', { patterns: [...RENDERER_IMPORTS] }], 'inline-imports/no-restricted': ['error', { patterns: [...RENDERER_IMPORTS] }] },
  },
);
