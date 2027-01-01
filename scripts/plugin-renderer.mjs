/**
 * The renderer side of one plugin (ADR-0044): `renderer/index.ts` as one ES module under the own-sources rule, and
 * the files the bundler does not write (stylesheets). `build-plugins.mjs` puts it into the build tree,
 * `crew-package.mjs` into Crew's package.
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { onlyOwnSources } from './own-sources-rule.mjs';

/** Copies the `.css` files under `src` to the same relative paths under `dest` (sources there are bundled, not copied). */
function copyNestedCss(src, dest) {
  for (const file of readdirSync(src)) {
    const from = path.join(src, file);
    if (statSync(from).isDirectory()) {
      copyNestedCss(from, path.join(dest, file));
    } else if (file.endsWith('.css')) {
      mkdirSync(dest, { recursive: true });
      const to = path.join(dest, file);
      // A previous build could copy the D-75 nested css layout as directories;
      // a stale directory at a sheet's path comes down, so the file can land.
      if (statSync(to, { throwIfNoEntry: false })?.isDirectory()) {
        rmSync(to, { recursive: true, force: true });
      }
      cpSync(from, to);
    }
  }
}

/** Static assets the bundler does not emit (stylesheets): copied explicitly. */
export function copyStaticFiles(rendererSrc, dest) {
  for (const file of readdirSync(rendererSrc)) {
    // A sub-folder holds sources esbuild already bundled into index.js (E13-6: ticket-document/; E13-8: board/, team/)
    // and, since req-95b, a stylesheet beside them (`autopilot/autopilot.css`): nested CSS is copied at its path (D-24).
    if (statSync(path.join(rendererSrc, file)).isDirectory()) {
      copyNestedCss(path.join(rendererSrc, file), path.join(dest, file));
    } else if (!file.endsWith('.ts') && !file.endsWith('.js')) {
      mkdirSync(dest, { recursive: true });
      cpSync(path.join(rendererSrc, file), path.join(dest, file));
    }
  }
}

/**
 * Builds each file directly in `<pluginDir>/page/` into one classic script of the same name: a program that is neither
 * of the plugin's two halves, such as one a plugin's main side runs inside a foreign web page (ADR-0158), or one the
 * window loads into its thread for sound (ADR-0182).
 */
export async function buildPluginPage(repoRoot, pluginDir, pluginOut) {
  const pageSrc = path.join(pluginDir, 'page');
  if (!existsSync(pageSrc)) {
    return;
  }
  await build({
    absWorkingDir: repoRoot,
    entryPoints: readdirSync(pageSrc).filter((file) => file.endsWith('.ts') && !file.endsWith('.spec.ts')).map((file) => path.join(pageSrc, file)),
    outdir: path.join(pluginOut, 'page'),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    legalComments: 'none',
    logLevel: 'warning',
    plugins: [onlyOwnSources(repoRoot, pluginDir)],
  });
}

/** Builds `<pluginDir>/renderer/` into `<pluginOut>/renderer/`; a plugin without a renderer gets nothing. */
export async function buildPluginRenderer(repoRoot, pluginDir, pluginOut) {
  const rendererSrc = path.join(pluginDir, 'renderer');
  if (!existsSync(rendererSrc)) {
    return;
  }
  const entry = path.join(rendererSrc, 'index.ts');
  if (existsSync(entry)) {
    await build({
      // The paths in the bundle's comments count from here, not from the folder the build was started in.
      absWorkingDir: repoRoot,
      entryPoints: [entry],
      outfile: path.join(pluginOut, 'renderer', 'index.js'),
      bundle: true,
      platform: 'browser',
      format: 'esm',
      target: 'es2022',
      sourcemap: true,
      logLevel: 'warning',
      plugins: [onlyOwnSources(repoRoot, pluginDir)],
    });
  }
  copyStaticFiles(rendererSrc, path.join(pluginOut, 'renderer'));
}

/** The files for the window that the manifest names and the output lacks: a stylesheet, the manual, a licence (D-24). */
export function missingFiles(pluginDir, pluginOut) {
  const { css = [], manual = [], licenses = [] } = JSON.parse(readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  return [...css, ...[manual].flat(), ...licenses].filter((file) => !existsSync(path.join(pluginOut, ...file.split('/'))));
}
