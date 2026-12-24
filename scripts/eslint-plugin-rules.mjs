/**
 * What a plugin may not import wherever its sources lie (ADR-0044 rules 1 and 2): as patterns of `no-restricted-imports`,
 * for the plugins of this repository (`eslint.config.mjs`) and for others (`dev-kit/plugin-tools/eslint.mjs`).
 */

/** Both sides. `allowTypeImports`: a plugin may *type* against the host's CodeMirror, it just cannot load a copy. */
export const PLUGIN_IMPORTS = Object.freeze([
  {
    group: ['@codemirror/*', '@codemirror'],
    allowTypeImports: true,
    message:
      'Plugins must not load their own CodeMirror runtime copy -- extensions only compose from the host instances via `api.editor.cm` (ADR-0044 rule 1); `import type` is fine.',
  },
  {
    group: ['@angular/*', '@angular'],
    message: 'Plugin UI is plain DOM mounted into host-provided elements, not Angular components (ADR-0044 rule 2).',
  },
]);

/** The window side runs in the browser context: no Node, no Electron. (The main side may, that is the trusted-model split.) */
export const RENDERER_IMPORTS = Object.freeze([
  {
    group: ['electron', 'node:*', 'fs', 'path', 'os'],
    message: "A plugin's renderer runs in the browser context with no Node integration -- go through `api.backend` / `api.vault` (ADR-0044).",
  },
]);
