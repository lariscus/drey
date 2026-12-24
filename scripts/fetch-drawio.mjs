/**
 * Fetches the draw.io web app the diagrams plugin embeds (ADR-0064).
 *
 * The editor is not an npm package and is far too large for git (about
 * 3000 files), so it is downloaded as the pinned release archive
 * (`draw.war`, an ordinary zip), checked against its SHA-256 and unpacked
 * into ONE shared per-version cache outside every checkout
 * (`fetch-drawio-lib.mjs` `drawioCacheDir`, e.g. `%LOCALAPPDATA%\\Drey\\drawio\\<version>`),
 * then copied into `plugins/drawio/vendor/webapp/` (gitignored), which
 * `build-plugins.mjs` copies next to the built plugin. `build-plugins.mjs`
 * copies from the cache by itself but never downloads (D-192 follow-up): this
 * script, run by hand or by `pack`, is the only step that reaches the network,
 * and only when the cache lacks the pinned version.
 *
 * Idempotent: a `vendor/webapp/.version` stamp matching the pin skips
 * everything; a cache holding the pin skips the download. The pin lives in `plugins/drawio/drawio-version.json` (also
 * read by the licence list): to update draw.io, change `version` and
 * `sha256` together (the release page lists the digest) and re-check the
 * embed protocol against `plugins/drawio/renderer/embed-session.ts`.
 *
 * The Apache 2.0 licence text is fetched alongside and ships as
 * `webapp/LICENSE`.
 *
 * Only what the offline embed mode loads is kept: server classes, the
 * service worker, cloud storage connectors, the stand-alone viewer builds
 * and the unminified development sources are left out.
 *
 * No dependencies: the zip reader is `zip-entries.mjs` (over node:zlib);
 * the paths, the pin and the stamp question are `fetch-drawio-lib.mjs`.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cacheHolds, cachedWebappPaths, drawioCacheDir, installFromCache, webappIsMissing, webappPaths } from './fetch-drawio-lib.mjs';
import { zipEntries } from './zip-entries.mjs';


/** Path prefixes (folders end in `/`) and exact names left out of the copy. */
const EXCLUDED_PREFIXES = [
  'META-INF/',
  'WEB-INF/',
  'connect/',
  'js/diagramly/',
  'js/grapheditor/',
  'js/dropbox/',
  'js/onedrive/',
  'mxgraph/src/',
];
const EXCLUDED_FILES = new Set([
  'service-worker.js',
  'js/integrate.min.js',
  'js/viewer.min.js',
  'js/viewer-static.min.js',
  'js/embed.dev.js',
  'mxgraph/mxClient.js',
  'dropbox.html',
  'github.html',
  'gitlab.html',
  'onedrive3.html',
  'teams.html',
  'monday-app-association.json',
]);

function isExcluded(name) {
  return (
    EXCLUDED_FILES.has(name) ||
    name.endsWith('.map') ||
    name.startsWith('workbox-') ||
    EXCLUDED_PREFIXES.some((prefix) => name.startsWith(prefix))
  );
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webapp = webappPaths(repoRoot);
const pin = JSON.parse(readFileSync(webapp.pin, 'utf8'));
const VERSION = pin.version;
const SHA256 = pin.sha256;
const URL = `https://github.com/jgraph/drawio/releases/download/v${VERSION}/draw.war`;
const LICENSE_URL = `https://raw.githubusercontent.com/jgraph/drawio/v${VERSION}/LICENSE`;
const cacheDir = drawioCacheDir();
const cached = cachedWebappPaths(cacheDir, VERSION);
// The download is unpacked beside its final place and renamed whole, so the cache never holds half a release.
const target = `${cached.dir}.partial-${process.pid}`;

if (!webappIsMissing(webapp.pin, webapp.stamp)) {
  console.log(`draw.io ${VERSION} already present.`);
  process.exit(0);
}
if (cacheHolds(cacheDir, VERSION)) {
  installFromCache(cacheDir, VERSION, webapp.target);
  console.log(`draw.io ${VERSION}: copied from the shared cache ${cached.dir} -> ${path.relative(repoRoot, webapp.target)} (no download)`);
  process.exit(0);
}

console.log(`Downloading draw.io ${VERSION} …`);
const response = await fetch(URL);
if (!response.ok) {
  throw new Error(`download failed: ${response.status} ${response.statusText} (${URL})`);
}
const archive = Buffer.from(await response.arrayBuffer());
const digest = createHash('sha256').update(archive).digest('hex');
if (digest !== SHA256) {
  throw new Error(`checksum mismatch for draw.war: expected ${SHA256}, got ${digest}`);
}

rmSync(target, { recursive: true, force: true });
let kept = 0;
let bytes = 0;
for (const entry of zipEntries(archive)) {
  if (isExcluded(entry.name)) {
    continue;
  }
  const file = path.join(target, entry.name);
  // A zip entry must never write outside the target folder.
  if (path.relative(target, file).startsWith('..')) {
    throw new Error(`refusing zip entry outside the target: ${entry.name}`);
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, entry.data);
  kept++;
  bytes += entry.data.length;
}
const license = await fetch(LICENSE_URL);
if (!license.ok) {
  throw new Error(`licence download failed: ${license.status} (${LICENSE_URL})`);
}
writeFileSync(path.join(target, 'LICENSE'), await license.text());
writeFileSync(path.join(target, '.version'), `${VERSION}\n`);
rmSync(cached.dir, { recursive: true, force: true });
renameSync(target, cached.dir);
installFromCache(cacheDir, VERSION, webapp.target);
console.log(`draw.io ${VERSION}: ${kept} files, ${(bytes / 1024 / 1024).toFixed(1)} MB -> ${cached.dir}, copied to ${path.relative(repoRoot, webapp.target)}`);
