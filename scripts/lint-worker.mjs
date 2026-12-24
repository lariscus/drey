/**
 * One part of `npm run lint` (`lint.mjs`): lints the files it is sent and sends the results back. Each file is read in
 * the one project that names it, so this process builds only the type programs of its own part.
 */
import { ESLint } from 'eslint';

// Before the parser loads: it builds each program once instead of watching it.
process.env.TSESTREE_SINGLE_RUN = 'true';

process.once('message', async ({ root, groups }) => {
  const named = groups.filter(({ project }) => project !== null);
  const overrideConfig = named.map(({ project, files }) => ({ files, languageOptions: { parserOptions: { project: [project] } } }));
  const eslint = new ESLint({ cwd: root, overrideConfig });
  const results = await eslint.lintFiles(groups.flatMap(({ files }) => files));
  // The source of every file would go through the channel for nothing.
  process.send(results.map(({ source: _source, usedDeprecatedRules: _deprecated, ...rest }) => rest), () => process.disconnect());
});
