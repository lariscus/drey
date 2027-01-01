#!/usr/bin/env node
/**
 * Hardening check for a PACKED build (ADR-0044). Run after
 * `npm run pack:dir` (Linux: `npm run pack:dir:linux`):
 *
 *   node scripts/verify-pack.mjs [--exe release/win-unpacked/drey.exe | release/linux-unpacked/drey]
 *
 * Verifies, against the real packaged app:
 *  1. app.asar carries every shipped built-in plugin tree (manifest + main +
 *     renderer entry + at least the browser plugin's stylesheet) and does
 *     NOT carry the sample plugin (dev/e2e-only, excluded from packaging);
 *  2. the packed exe boots from a throwaway profile with every built-in
 *     enabled: all plugins report `active`, `builtin: true` and a
 *     `plugin://` renderer url;
 *  3. plugin:// serves renderer modules out of the asar -- proven by the
 *     assistant plugin's renderer having executed (its panel is mounted);
 *  4. a `plugin:invoke` roundtrip reaches a plugin main inside the asar
 *     (the tags plugin's `tag-list`, the tasks plugin's `list`);
 *  5. startup timings: window DOM ready + the plugin DOM marker;
 *  6. the reader of code lies unpacked with its whole TypeScript;
 *  7. the program that reads a PDF lies unpacked and reads one, and PDF.js is no package of the app;
 *  8. node-pty (ADR-0122) sits unpacked, trimmed to the platform's binaries, and
 *     the terminal plugin runs a real shell through its PTY host.
 *
 * Exits 0 when every check passes, 1 otherwise.
 */

import { _electron as electron } from '@playwright/test';
import { angularLicences } from './bundled-licenses.mjs';
import { packAppConfig, packEnv } from './verify-pack-setup.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(import.meta.dirname, '..');
const onWindows = process.platform === 'win32';
const DEFAULT_EXE = onWindows ? ['win-unpacked', 'drey.exe'] : ['linux-unpacked', 'drey'];

const argExe = process.argv.indexOf('--exe');
const exePath = path.resolve(
  argExe > -1 ? process.argv[argExe + 1] : path.join(repoRoot, 'release', ...DEFAULT_EXE),
);

/** A PDF of one page that says "packed", without the list of places a reader can do without. */
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Resources<</Font<</F1<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>/Contents 4 0 R>>endobj
4 0 obj<</Length 36>>stream
BT /F1 12 Tf 20 100 Td (packed) Tj ET
endstream endobj
trailer<</Root 1 0 R/Size 5>>
%%EOF`;

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) {
    failures += 1;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` -- ${detail}` : ''}`);
}

if (!fs.existsSync(exePath)) {
  console.error(`packed exe not found: ${exePath}`);
  console.error('run `npm run pack:dir` first');
  process.exit(1);
}

// -- 1. asar contents -------------------------------------------------------

const asarLib = require('@electron/asar');
const asarPath = path.join(path.dirname(exePath), 'resources', 'app.asar');
const BUILTIN_IDS = ['assistant', 'browser', 'drawio', 'tags', 'tasks', 'templates', 'terminal'];
// Built but never shipped: the executable authoring reference stays out of
// the package (electron-builder.yml files negation).
const NOT_SHIPPED_IDS = ['sample'];
const SHIPPED_TOPS = new Set(['dist', 'dist-electron', 'node_modules', 'package.json']);
// Main side only so far: the terminal's panel is req-601b.
const MAIN_ONLY_IDS = ['terminal'];

// Whatever a page bundles must stand in the list the About page shows (licenses.json).
const shownLicences = new Set(JSON.parse(fs.readFileSync(path.join(repoRoot, 'src', 'assets', 'licenses.json'), 'utf8')).packages.map(({ name }) => name));
for (const page of ['drey', 'service-window']) {
  const unnamed = angularLicences(repoRoot, path.join(repoRoot, 'dist', page, '3rdpartylicenses.txt')).filter(({ name }) => !shownLicences.has(name));
  check(`licences: every package bundled into ${page} is listed`, unnamed.length === 0, unnamed.map(({ name }) => name).join(', '));
}

if (fs.existsSync(asarPath)) {
  const listed = /** @type {string[]} */ (asarLib.listPackage(asarPath)).map((p) =>
    p.replaceAll('\\', '/').replace(/^\//, ''),
  );
  // The diagrams plugin's draw.io web app (ADR-0064): every file type, not
  // only the .js / .json / .css the general globs carry.
  check(
    'asar: draw.io web app (html + stencil xml + licence)',
    listed.includes('dist-electron/plugins/drawio/webapp/index.html') &&
      listed.some((p) => p.startsWith('dist-electron/plugins/drawio/webapp/') && p.endsWith('.xml')) &&
      listed.includes('dist-electron/plugins/drawio/webapp/LICENSE'),
  );
  for (const id of BUILTIN_IDS) {
    const manifestRel = `dist-electron/plugins/${id}/plugin.json`;
    const hasManifest = listed.includes(manifestRel);
    check(`asar: plugin ${id} manifest`, hasManifest);
    check('asar: plugin ' + id + ' English catalog', listed.includes('dist-electron/plugins/' + id + '/strings.en.json'));
    // `main` is optional -- the templates plugin is renderer-only.
    // (extractFile wants native separators, listPackage emits `/`-separated.)
    const manifest = hasManifest
      ? JSON.parse(
          asarLib.extractFile(asarPath, manifestRel.split('/').join(path.sep)).toString('utf8'),
        )
      : {};
    if (manifest.main) {
      check(
        `asar: plugin ${id} main entry`,
        listed.includes(`dist-electron/plugins/${id}/${manifest.main}`),
        manifest.main,
      );
    }
    if (manifest.renderer) {
      check(
        `asar: plugin ${id} renderer entry`,
        listed.includes(`dist-electron/plugins/${id}/${manifest.renderer}`),
        manifest.renderer,
      );
    }
  }
  check('asar: browser renderer css', listed.includes('dist-electron/plugins/browser/renderer/browser.css'));
  // The Assistant's tabs (ADR-0177): what drives a page is there, what a test may switch on is not.
  check('asar: playwright-core', ['lib/coreBundle.js', 'lib/utilsBundle.js', 'LICENSE', 'NOTICE'].every((file) => listed.includes(`node_modules/playwright-core/${file}`)));
  check('asar: playwright-core without its viewer and tools', !listed.some((p) => /^node_modules\/playwright-core\/(lib\/(vite|tools)|bin|types)\//.test(p)));
  check('asar: no sites of a test', !listed.includes('dist-electron/electron/web-tabs/test-sites.js'));
  check('asar: no plugin list of a test', !listed.includes('dist-electron/electron/offered-plugins/test-list.js'));
  // The in-app user manual (Help menu): markdown + at least one screenshot
  // in the packaged renderer output.
  check(
    'asar: in-app manual (manual.md + images)',
    listed.includes('dist/drey/browser/manual/manual.md') &&
      listed.some((p) => p.startsWith('dist/drey/browser/manual/img/') && p.endsWith('.png')),
  );
  // The two pages the package serves from disk: the app's renderer and the service window.
  for (const page of ['drey', 'service-window']) {
    check(`asar: page dist/${page}/browser/index.html`, listed.includes(`dist/${page}/browser/index.html`));
  }
  check('asar: the quick capture slip', ['index.html', 'page.js', 'page.css'].every((file) => listed.includes(`dist-electron/quick-capture/${file}`)));
  check('asar: the picture desk', ['index.html', 'page.js', 'pdf.js', 'pdf.worker.js', 'wasm/jbig2.wasm', 'wasm/openjpeg.wasm', 'wasm/qcms_bg.wasm', 'cmaps/UniJIS-UCS2-H.bcmap', 'cmaps/Adobe-Japan1-UCS2.bcmap', 'fonts/FoxitSymbol.pfb', 'fonts/FoxitDingbats.pfb'].every((file) => listed.includes(`dist-electron/picture-desk/${file}`)));
  // Sources, caches and test output beside the app: a file list that lost its meaning took them all.
  const strays = [...new Set(listed.map((p) => p.split('/')[0]))].filter((top) => top !== '' && !SHIPPED_TOPS.has(top));
  check('asar: nothing of the project beside the built app', strays.length === 0, strays.slice(0, 8).join(', '));
  check('asar: no source maps of the app', !listed.some((p) => p.startsWith('dist-electron/') && p.endsWith('.map')));
  for (const id of NOT_SHIPPED_IDS) {
    check(
      `asar: plugin ${id} excluded`,
      !listed.some((p) => p.startsWith(`dist-electron/plugins/${id}/`)),
    );
  }
} else {
  check(`asar present at ${asarPath}`, false);
}

// -- 1a. The dev kit New plugin… starts with.
{
  const { version } = JSON.parse(asarLib.extractFile(asarPath, 'package.json').toString('utf8'));
  const name = `drey-dev-kit-${version}-${process.platform}-${process.arch}.tgz`;
  check('resources: the dev kit of this version', fs.existsSync(path.join(path.dirname(exePath), 'resources', 'dev-kit', name)), name);
}

// -- 1b. The reader of code with the TypeScript it reads with, `.d.ts` files and licences included.
{
  const reader = path.join(path.dirname(exePath), 'resources', 'app.asar.unpacked', 'dist-electron', 'code-facts');
  const built = fs.readdirSync(path.join(repoRoot, 'dist-electron', 'code-facts'), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  const missing = built.map((entry) => path.relative(path.join(repoRoot, 'dist-electron', 'code-facts'), path.join(entry.parentPath, entry.name))).filter((file) => !fs.existsSync(path.join(reader, file)));
  check('unpacked: the reader of code and its TypeScript', built.length > 0 && missing.length === 0, missing.slice(0, 3).join(', '));
  const foreign = ['go/go-facts.wasm', 'go/LICENSE.TXT', 'csharp/framework.zip', 'csharp/_framework/dotnet.js', 'csharp/LICENSE.TXT', 'csharp/THIRD-PARTY-NOTICES.TXT'].filter((file) => !fs.existsSync(path.join(reader, file)));
  check('unpacked: the readers of Go and C#', foreign.length === 0, foreign.length === 0 ? '' : `${foreign.join(', ')}; npm run build:code-readers, then build again`);
}

// -- 1c. The programs that read a PDF and a Word or Excel file: each runs with nothing else of the package, and PDF.js is in its one, not beside it.
const runReader = (rel, window, input) => {
  const program = path.join(path.dirname(exePath), 'resources', 'app.asar.unpacked', 'dist-electron', 'electron', ...rel);
  const rights = ['--permission', `--allow-fs-read=${path.dirname(program)}`, '--disallow-code-generation-from-strings'];
  return spawnSync(exePath, [...rights, program, JSON.stringify({ window, megabytes: 1024 })], { input, env: { ELECTRON_RUN_AS_NODE: '1', SystemRoot: process.env['SystemRoot'] }, encoding: 'utf8', timeout: 60_000 });
};
{
  const read = runReader(['pdf-text', 'pdf-program.js'], { from: 1, pages: 1, chars: 100 }, PDF);
  check('unpacked: the program that reads a PDF', read.stdout.includes('"lines":["packed"]'), read.stdout.slice(0, 200) || read.stderr.slice(0, 200));
  const office = runReader(['office-read', 'office-program.js'], { chars: 100 }, 'no zip');
  check('unpacked: the program that reads Word and Excel files', office.stdout.includes('"fault":"damaged"'), office.stdout.slice(0, 200) || office.stderr.slice(0, 200));
  const parts = path.join(path.dirname(exePath), 'resources', 'app.asar.unpacked', 'node_modules');
  check('neither PDF.js nor its canvas is a package of the app', ['pdfjs-dist', '@napi-rs'].every((name) => !fs.existsSync(path.join(parts, name))));
}

// -- 1a. node-pty, the first native module (ADR-0122): unpacked next to the
// asar, only this platform's binaries (Windows x64 ConPTY, or the pty.node
// compiled on Linux), without debug symbols or winpty.
{
  const ptyRoot = path.join(path.dirname(exePath), 'resources', 'app.asar.unpacked', 'node_modules', 'node-pty');
  const binaries = onWindows
    ? ['conpty.node', 'pty.node', 'conpty_console_list.node', 'conpty/conpty.dll', 'conpty/OpenConsole.exe'].map((rel) => `prebuilds/win32-x64/${rel}`)
    : ['build/Release/pty.node'];
  for (const rel of binaries) {
    check(`unpacked: node-pty ${rel}`, fs.existsSync(path.join(ptyRoot, ...rel.split('/'))));
  }
  check('unpacked: node-pty lib/worker/conoutSocketWorker.js', fs.existsSync(path.join(ptyRoot, 'lib', 'worker', 'conoutSocketWorker.js')));
  const leftovers = [];
  const walk = (dir) => {
    for (const entry of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.pdb$|^winpty|\.test\.js$/i.test(entry.name)) {
        leftovers.push(path.relative(ptyRoot, full));
      }
    }
  };
  walk(ptyRoot);
  const otherPlatforms = ['darwin-arm64', 'darwin-x64', 'win32-arm64', ...(onWindows ? [] : ['win32-x64'])].filter((p) => fs.existsSync(path.join(ptyRoot, 'prebuilds', p)));
  const sources = ['deps', 'src', 'third_party', onWindows ? 'build' : 'build/Makefile'].filter((p) => fs.existsSync(path.join(ptyRoot, p)));
  check(
    'unpacked: node-pty carries no pdb, winpty, tests, sources or other platforms',
    leftovers.length === 0 && otherPlatforms.length === 0 && sources.length === 0,
    [...leftovers.slice(0, 3), ...otherPlatforms, ...sources].join(', '),
  );
}

// -- 2-5. boot the packed exe ----------------------------------------------

const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-pack-'));
const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-pack-vault-'));
fs.writeFileSync(path.join(vaultDir, 'note.md'), '# note\n\nhello from the pack check\n');
fs.writeFileSync(
  path.join(userDataDir, 'vault-config.json'),
  JSON.stringify({ version: 2, vaults: [{ id: 'v-main', name: 'pack', path: vaultDir }], activeVaultId: 'v-main' }, null, 2),
);
// Every built-in enabled -- the startup-time question is "with all built-ins".
fs.writeFileSync(
  path.join(userDataDir, 'app-config.json'),
  JSON.stringify(packAppConfig(), null, 2),
);

const env = packEnv(process.env, userDataDir);
fs.mkdirSync(env['HOME']);

const t0 = Date.now();
let app;
try {
  app = await electron.launch({ executablePath: exePath, args: [`--user-data-dir=${userDataDir}`], env });
} catch (error) {
  check('packed exe launches', false, String(error));
  reportAndExit();
}
check('packed exe launches', true);

// The MAIN window, by URL: the splash (milestone 62) is created first, so
// `firstWindow()` can hand back a page that has no `dreyApi`. A scan loop,
// not a single `window` event -- the event fires at creation, before the
// URL has settled on its target.
const page = await findMainWindow(60_000);
if (page === null) {
  check('main window (app://) appears', false);
  await reportAndExit();
}
await page.waitForLoadState('domcontentloaded');
const tDom = Date.now() - t0;

try {
  // -- 2. discovery + gating inside the asar
  const plugins = /** @type {Array<{id: string; status: string; builtin: boolean; rendererUrl?: string}>} */ (
    await page.evaluate(() => window.dreyApi.listPlugins())
  );
  for (const id of BUILTIN_IDS) {
    const p = plugins.find((entry) => entry.id === id);
    check(
      `boot: ${id} active + builtin + plugin:// url`,
      p !== undefined &&
        p.status === 'active' &&
        p.builtin === true &&
        (MAIN_ONLY_IDS.includes(id) || (p.rendererUrl ?? '').startsWith('plugin://')),
      p === undefined ? 'missing' : `status=${p.status} builtin=${String(p.builtin)}`,
    );
  }

  // The draw.io web app is served out of the asar with an HTML type.
  const editorPage = await page.evaluate(async () => {
    const response = await fetch('plugin://drawio/webapp/index.html');
    return { ok: response.ok, type: response.headers.get('content-type') ?? '' };
  });
  check(
    'boot: plugin://drawio/webapp/index.html served as HTML',
    editorPage.ok && editorPage.type.startsWith('text/html'),
    JSON.stringify(editorPage),
  );

  // -- 3. the renderer modules executed over plugin:// (the assistant
  //       plugin's panel body shows once its dock button is pressed)
  const button = page.locator('app-dock[side="right"] app-dock-strip button[data-widget="assistant"]');
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click();
  }
  const marker = page.locator('.assistant-panel').first();
  await marker.waitFor({ state: 'visible', timeout: 10_000 });
  const tMarker = Date.now() - t0;
  check('plugin:// renderer executed (assistant panel mounted)', true);

  // -- 4. plugin:invoke roundtrips into asar-loaded mains
  await checkInvoke('tags', 'tag-list', null);
  await checkInvoke('tasks', 'list', null);

  console.log(`timing: window DOM ready ${tDom} ms; plugins fully up (menu marker) ${tMarker} ms`);
} catch (error) {
  check('boot checks completed', false, String(error));
}

// The shell drops the caret or the quotes, so the typed line itself never holds the marker.
const ECHO = onWindows
  ? { profileId: 'cmd', typed: 'echo drey-pack-term^inal-ok' }
  : { profileId: 'login-shell', typed: "echo drey-pack-term''inal-ok" };

// Its own round: a failure above must not hide whether the terminal works.
try {
  // -- 4b. a real shell through the PTY host utilityProcess: node-pty loads
  //        from app.asar.unpacked, the output comes back as a data event.
  const shell = await page.evaluate(async ({ cwd, profileId, typed }) => {
    const marker = 'drey-pack-terminal-ok';
    let output = '';
    let exitCode = null;
    let sessionId = '';
    const done = new Promise((resolve) => {
      const off = window.dreyApi.onPluginEvent((event) => {
        if (event.pluginId !== 'terminal' || event.data?.sessionId !== sessionId) {
          return;
        }
        if (event.event === 'data') {
          output += event.data.chunk;
          void window.dreyApi.invokePlugin('terminal', 'ack', { sessionId, bytes: event.data.chunk.length });
        } else if (event.event === 'exit') {
          exitCode = event.data.exitCode;
          off();
          resolve(undefined);
        }
      });
      setTimeout(resolve, 20_000);
    });
    try {
      const started = await window.dreyApi.invokePlugin('terminal', 'spawn', { profileId, cwd, cols: 80, rows: 24 });
      if (started.failed !== undefined) {
        return { ok: false, ...started };
      }
      sessionId = started.sessionId;
      await window.dreyApi.invokePlugin('terminal', 'write', { sessionId, data: `${typed}\r` });
      // Wait for the echo, then end the shell.
      for (let i = 0; i < 100 && !output.includes(`${marker}\r\n`); i += 1) {
        await new Promise((r) => setTimeout(r, 100));
      }
      await window.dreyApi.invokePlugin('terminal', 'write', { sessionId, data: 'exit\r' });
      await done;
      return { ok: output.includes(marker) && exitCode === 0, pid: started.pid, exitCode };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  }, { cwd: vaultDir, ...ECHO });
  check('terminal: a shell runs in the PTY host and echoes back', shell.ok, JSON.stringify(shell));
} catch (error) {
  check('terminal checks completed', false, String(error));
}

await reportAndExit();

async function findMainWindow(ms) {
  const deadline = Date.now() + ms;
  for (;;) {
    const hit = app.windows().find((candidate) => candidate.url().startsWith('app://'));
    if (hit !== undefined) {
      return hit;
    }
    if (Date.now() >= deadline) {
      return null;
    }
    await app.waitForEvent('window', { timeout: 2_000 }).catch(() => undefined);
  }
}

async function checkInvoke(pluginId, method, payload) {
  try {
    await page.evaluate(([pid, m, p]) => window.dreyApi.invokePlugin(pid, m, p), [pluginId, method, payload]);
    check(`plugin:invoke ${pluginId}.${method} resolves`, true);
  } catch (error) {
    check(`plugin:invoke ${pluginId}.${method} resolves`, false, String(error).split('\n')[0]);
  }
}

async function reportAndExit() {
  await app?.close().catch(() => undefined);
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.rmSync(vaultDir, { recursive: true, force: true });
  console.log(failures === 0 ? '\nPACK VERIFY: all checks passed' : `\nPACK VERIFY: ${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}
