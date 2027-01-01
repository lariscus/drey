/**
 * Builds the built-in plugins (ADR-0044). ONE output tree per plugin —
 * `dist-electron/plugins/<id>/` holds the manifest, the CJS main side and
 * the renderer bundle — because `plugin://` resolves every URL
 * root-relative against that one directory:
 *
 *   plugins/<id>/main/*.ts          -> dist-electron/plugins/<id>/main/*.js    (tsc, CJS)
 *   plugins/<id>/shared/*.ts        -> dist-electron/plugins/<id>/shared/*.js  (tsc, CJS, for main/)
 *   plugins/<id>/renderer/index.ts  -> dist-electron/plugins/<id>/renderer/index.js (esbuild, one ES module)
 *   plugins/<id>/page/*.ts          -> dist-electron/plugins/<id>/page/*.js    (esbuild, one script each, for a foreign page)
 *   plugins/<id>/service/*.ts       -> dist-electron/plugins/<id>/service/*.js (esbuild, one file each, for Drey Service)
 *   plugins/<id>/plugin.json        -> dist-electron/plugins/<id>/plugin.json
 *   plugins/<id>/renderer/**\/*.css  -> dist-electron/plugins/<id>/renderer/**\/*.css (every sheet plugin.json lists must land)
 *
 * The renderer is bundled (ADR-0044) so it can use the same
 * `shared/` modules as the base and the plugin's main side instead of
 * keeping copies of them: `plugin://` serves nothing outside the plugin's
 * own directory, so whatever the renderer imports has to end up inside its
 * one file. `tsc` stays the typecheck for it (`noEmit`).
 *
 * A bundler would also inline a package without complaint, and a second
 * copy of `@codemirror/*` breaks the editor silently (ADR-0044 rule 1).
 * `onlyOwnSources` (`own-sources-rule.mjs`) therefore fails the build on any runtime import that is
 * not a relative path into the plugin's own folder, the repo's `shared/`
 * or a folder the plugin's `build.json` names (`plugin-build-file.mjs`).
 * Type-only imports never get that far — esbuild drops them while parsing.
 *
 * The `sample` plugin is NOT part of the default output: it is
 * the executable authoring reference and e2e fixture, not a shipping
 * feature. The tsc configs keep compiling / typechecking it (it must stay
 * type-clean), but without `DREY_BUILD_SAMPLE_PLUGINS=1` this script
 * removes its output from `dist-electron/plugins/sample/` after the
 * compile — so no ordinary dev run or package ever discovers it.
 * `npm run e2e` sets the flag.
 *
 * The diagrams plugin's draw.io web app is in neither git nor npm (ADR-0064):
 * `fetch-drawio.mjs` downloads the pinned release into a shared per-version
 * cache outside every checkout. The build asks for it first and copies it from
 * the cache into `plugins/drawio/vendor/` when the checkout lacks the pinned
 * version (D-192). It NEVER downloads: with the cache empty it stops and names
 * `npm run fetch:drawio`; `DREY_BUILD_WITHOUT_DRAWIO=1` builds without the
 * editor on purpose and says so.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawioCacheDir, ensureWebapp, installFromCache, pinnedWebappVersion, webappCopyNeeded, webappPaths, WEBAPP_STAMP, WITHOUT_DRAWIO } from './fetch-drawio-lib.mjs';
import { pluginBuildFile } from './plugin-build-file.mjs';
import { buildPluginPage, buildPluginRenderer, missingFiles } from './plugin-renderer.mjs';
import { buildPluginService } from './plugin-service.mjs';
import { pluginStringsText } from './plugin-strings.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsc = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
const pluginsDir = path.join(repoRoot, 'plugins');
const mainOut = path.join(repoRoot, 'dist-electron');

// The sample plugin leaves the default scope — built (and thereby
// discoverable in `dist-electron/plugins/`) only on explicit opt-in.
const SAMPLE_ID = 'sample';
const includeSample = process.env['DREY_BUILD_SAMPLE_PLUGINS'] === '1';

// One file read while the web app's stamp names the pinned version; a copy from the shared cache when the checkout
// never had it or the pin moved on; no download ever (only `npm run fetch:drawio`); and never a quiet build without it
// (D-192) — DREY_BUILD_WITHOUT_DRAWIO=1 says so on purpose.
const drawio = webappPaths(repoRoot);
if (existsSync(drawio.pin)) {
  ensureWebapp({
    pinFile: drawio.pin,
    stampFile: drawio.stamp,
    without: process.env[WITHOUT_DRAWIO] === '1',
    cacheDir: drawioCacheDir(),
    install: () => installFromCache(drawioCacheDir(), pinnedWebappVersion(drawio.pin), drawio.target),
    log: (line) => console.log(`build-plugins: ${line}`),
    warn: (line) => console.warn(`build-plugins: ${line}`),
  });
}

/**
 * Copies a plugin's `vendor/*` to its output. The draw.io web app (58 MB, 2,800 files) is copied only when the built
 * copy's `.version` stamp differs from the source's, which is the pinned version (`webappCopyNeeded`); the stamp is
 * written last, so a copy that was cut short copies again at the next build.
 */
function copyVendor(vendorSrc, pluginOut) {
  for (const entry of readdirSync(vendorSrc)) {
    const from = path.join(vendorSrc, entry);
    const to = path.join(pluginOut, entry);
    const stamped = entry === 'webapp' && existsSync(path.join(from, WEBAPP_STAMP));
    if (!stamped) {
      cpSync(from, to, { recursive: true });
    } else if (webappCopyNeeded({ sourceStamp: path.join(from, WEBAPP_STAMP), builtStamp: path.join(to, WEBAPP_STAMP), builtDir: to })) {
      rmSync(path.join(to, WEBAPP_STAMP), { force: true });
      cpSync(from, to, { recursive: true, filter: (file) => path.basename(file) !== WEBAPP_STAMP });
      cpSync(path.join(from, WEBAPP_STAMP), path.join(to, WEBAPP_STAMP));
    }
  }
}

function run(config) {
  const result = spawnSync(process.execPath, [tsc, '-p', config], { stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`tsc failed for ${config}`);
  }
}

run(path.join(pluginsDir, 'tsconfig.main.json'));
// Typecheck only: the renderer's JavaScript comes from esbuild below.
run(path.join(pluginsDir, 'tsconfig.renderer.json'));

for (const entry of readdirSync(pluginsDir)) {
  if (entry === SAMPLE_ID && !includeSample) {
    continue;
  }
  const pluginDir = path.join(pluginsDir, entry);
  if (!statSync(pluginDir).isDirectory() || !existsSync(path.join(pluginDir, 'plugin.json'))) {
    continue;
  }
  const pluginOut = path.join(mainOut, 'plugins', entry);
  mkdirSync(pluginOut, { recursive: true });
  // Older builds (before the renderer was bundled) dropped module-type
  // markers here: {"type":"module"} at the plugin root, {"type":"commonjs"}
  // into main/. The build no longer writes them — and a surviving root
  // marker would make Node parse the now-CommonJS shared/ output as ESM
  // ("exports is not defined in ES module scope"). The build never cleans
  // dist-electron/, so remove the stale files explicitly.
  rmSync(path.join(pluginOut, 'package.json'), { force: true });
  rmSync(path.join(pluginOut, 'main', 'package.json'), { force: true });
  // The manifest is read by discovery from the rootDir.
  cpSync(path.join(pluginDir, 'plugin.json'), path.join(pluginOut, 'plugin.json'));
  // The plugin's catalog with the further ones its build file names (req-936); a key in two fails here.
  const strings = pluginStringsText(repoRoot, pluginDir);
  if (strings !== undefined) writeFileSync(path.join(pluginOut, 'strings.en.json'), strings);

  await buildPluginRenderer(repoRoot, pluginDir, pluginOut);
  await buildPluginPage(repoRoot, pluginDir, pluginOut);
  await buildPluginService(repoRoot, pluginDir, pluginOut);
  // Text files the plugin's main side reads at runtime: `plugins/<id>/prompts/*` lands beside the
  // compiled main as `<plugin>/prompts/`.
  const promptsSrc = path.join(pluginDir, 'prompts');
  if (existsSync(promptsSrc)) {
    cpSync(promptsSrc, path.join(pluginOut, 'prompts'), { recursive: true });
  }
  // Third-party runtime files a plugin serves as they are (the diagrams
  // plugin's draw.io web app, fetched by scripts/fetch-drawio.mjs into a shared cache and not
  // in git — copied from the cache by this build when the checkout lacked it): `plugins/<id>/vendor/*` lands at the plugin root, so
  // `vendor/webapp/` is `plugin://<id>/webapp/`.
  const vendorSrc = path.join(pluginDir, 'vendor');
  if (existsSync(vendorSrc)) {
    copyVendor(vendorSrc, pluginOut);
  }
  // Every file for the window that the manifest names must be in the output (D-24).
  for (const file of missingFiles(pluginDir, pluginOut)) {
    console.error(`build-plugins: ${entry}/plugin.json lists ${file}, but the build did not produce it`);
    process.exit(1);
  }
  // Folders a package of the plugin reads at runtime: the main tsc program above compiled the package to the same path
  // under dist-electron/ (rootDir = repo root), so its texts land beside it.
  for (const folder of pluginBuildFile(pluginDir).copy) {
    cpSync(path.join(repoRoot, folder), path.join(mainOut, folder), { recursive: true });
  }
}

// The main-side tsc config still emits sample (it stays type-checked);
// without the opt-in flag its loadable output is removed so discovery in
// `dist-electron/plugins/` never finds it.
if (!includeSample) {
  rmSync(path.join(mainOut, 'plugins', SAMPLE_ID), { recursive: true, force: true });
}
console.log(`plugins built.${includeSample ? ' (incl. sample)' : ''}`);
