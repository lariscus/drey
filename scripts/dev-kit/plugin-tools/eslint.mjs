/**
 * The rules for a plugin's sources, as blocks of a flat ESLint config:
 *
 *   import { pluginRules } from '@drey/plugin-tools/eslint';
 *   export default pluginRules('plugin');      // the folder that holds plugin.json
 */
import tseslint from 'typescript-eslint';
import { inlineImportsPlugin, withInlineImports } from '../../eslint-import-rule.mjs';
import { PLUGIN_IMPORTS, RENDERER_IMPORTS } from '../../eslint-plugin-rules.mjs';

const FROM_DREY = [
  {
    group: ['@drey/*/internal/*'],
    message: 'An internal entry is there for the other packages of Drey and changes without notice.',
  },
  {
    group: ['@drey/kernel/i18n', '@drey/kernel/i18n/*'],
    allowTypeImports: true,
    message: 'A plugin reads its texts through `api.i18n` (renderer) or `ctx.i18n` (main), the host owns the one runtime; `import type` is fine.',
  },
];
const ONLY_IN_SPECS = { group: ['@drey/*/testing', '@drey/e2e', '@drey/e2e/*'], message: 'Fakes and the e2e kit are for specs.' };

/** `folder` with forward slashes, seen from the config file. */
export function pluginRules(folder) {
  const at = (pattern) => `${folder}/${pattern}`;
  const refuse = (patterns) => ({ '@typescript-eslint/no-restricted-imports': ['error', { patterns }] });
  return [
    { files: [at('**/*.ts')], plugins: { '@typescript-eslint': withInlineImports(tseslint.plugin) }, languageOptions: { parser: tseslint.parser }, rules: refuse([...PLUGIN_IMPORTS, ...FROM_DREY, ONLY_IN_SPECS]) },
    { files: [at('**/*.spec.ts')], rules: refuse([...PLUGIN_IMPORTS, FROM_DREY[0]]) },
    {
      files: [at('renderer/**/*.ts')],
      plugins: { 'inline-imports': inlineImportsPlugin(tseslint.plugin) },
      rules: { 'no-restricted-imports': ['error', { patterns: [...RENDERER_IMPORTS] }], 'inline-imports/no-restricted': ['error', { patterns: [...RENDERER_IMPORTS] }] },
    },
  ];
}
