/**
 * What a plugin of Drey's own runs in Drey Service: each file directly in `plugins/<id>/service/` becomes one CommonJS
 * file of the same name in the plugin's output, with everything it uses but native packages. One file each, because the
 * service runs from a copy of this folder while an update replaces Drey (`electron/service/service-runtime.ts`).
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';

/** Loaded from real files, never from inside a bundle. The copy takes along those `native.json` names. */
const NATIVE_PACKAGES = ['node-pty'];

export async function buildPluginService(repoRoot, pluginDir, pluginOut) {
  const source = path.join(pluginDir, 'service');
  if (!existsSync(source)) {
    return;
  }
  const out = path.join(pluginOut, 'service');
  const { metafile } = await build({
    metafile: true,
    absWorkingDir: repoRoot,
    // Names a package by where it is installed: a worktree borrows its `node_modules`, and the file would name the lender.
    preserveSymlinks: true,
    entryPoints: readdirSync(source).filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts')).map((file) => path.join(source, file)),
    outdir: out,
    bundle: true,
    external: NATIVE_PACKAGES,
    platform: 'node',
    format: 'cjs',
    target: 'es2022',
    legalComments: 'none',
    logLevel: 'warning',
  });
  const imported = new Set(Object.values(metafile.outputs).flatMap(({ imports }) => imports.map((one) => one.path)));
  writeFileSync(path.join(out, 'native.json'), JSON.stringify(NATIVE_PACKAGES.filter((name) => imported.has(name))));
}
