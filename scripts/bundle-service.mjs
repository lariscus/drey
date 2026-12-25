/**
 * Puts the shell of Drey Service into ONE file with everything it uses, packages included:
 *
 *   packages/drey-service/src/service-entry.ts -> dist-electron/packages/drey-service/src/service-entry.js
 *
 * One file, so the service can run from a folder of its own while an update replaces Drey (`electron/service/
 * service-runtime.ts`), and so its build stamp covers what it uses and nothing else: the installed service hands its
 * work over when this file changes. A comment, a type, a function it never calls and a path of the build machine
 * therefore leave no trace in it. The parts are no part of the file, the service loads them.
 */
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const SERVICE_ENTRY = 'packages/drey-service/src/service-entry';

/** Modules that do nothing when they are loaded: one that nothing is taken from is left out. */
const UNUSED_LEAVES = /^(\.|yaml$|@lezer\/)/;

const onlyWhatIsUsed = {
  name: 'only-what-is-used',
  setup(run) {
    run.onResolve({ filter: UNUSED_LEAVES }, async ({ path: wanted, pluginData, ...from }) => {
      if (pluginData === onlyWhatIsUsed || from.kind === 'entry-point' || /[\\/]node_modules[\\/]/.test(from.importer)) return undefined;
      const { importer, namespace, resolveDir, kind } = from;
      return { ...(await run.resolve(wanted, { importer, namespace, resolveDir, kind, pluginData: onlyWhatIsUsed })), sideEffects: false };
    });
  },
};

/** Builds the service of the checkout at `root` as `outfile`. */
export async function bundleService(root, outfile) {
  await build({
    absWorkingDir: root,
    // Names a package by where it is installed: a worktree borrows its `node_modules`, and the file would name the lender.
    preserveSymlinks: true,
    entryPoints: [`${SERVICE_ENTRY}.ts`],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2022',
    legalComments: 'none',
    minifyWhitespace: true,
    minifySyntax: true,
    plugins: [onlyWhatIsUsed],
    logLevel: 'warning',
  });
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await bundleService(repoRoot, path.join(repoRoot, 'dist-electron', `${SERVICE_ENTRY}.js`));
}
