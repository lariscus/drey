import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cacheHolds, cachedWebappPaths, drawioCacheDir, ensureWebapp, fetchPatiently, installFromCache, pinnedWebappVersion, webappCopyNeeded, webappIsMissing, webappPaths } from './fetch-drawio-lib.mjs';

/**
 * The draw.io web app of a checkout (D-192): a checkout that never fetched it, one that holds the pinned version, and
 * one whose pin moved on. The reads are a map, so the spec never touches a real checkout's gitignored folder.
 */

/** A checkout as its files by base name; a file it lacks throws, as `readFileSync` does. */
const checkoutOf =
  (files) =>
  (file) => {
    const text = files[path.basename(file)];
    if (text === undefined) {
      throw new Error(`ENOENT: no such file, open '${file}'`);
    }
    return text;
  };

const PIN = JSON.stringify({ version: '12.34.56', sha256: 'ab'.repeat(32) });
const ROOT = path.join('R', 'plugins', 'drawio');
const PIN_FILE = path.join(ROOT, 'drawio-version.json');
const STAMP_FILE = path.join(ROOT, 'vendor', 'webapp', '.version');

describe('the draw.io web app of a checkout', () => {
  it('lives under plugins/drawio: the pin, the unpacked app and its stamp', () => {
    expect(webappPaths('R')).toEqual({
      pin: PIN_FILE,
      target: path.join(ROOT, 'vendor', 'webapp'),
      stamp: STAMP_FILE,
    });
  });

  it('names the release its pin names', () => {
    expect(pinnedWebappVersion(PIN_FILE, checkoutOf({ 'drawio-version.json': PIN }))).toBe('12.34.56');
  });

  it('is missing in a checkout that never fetched it', () => {
    expect(webappIsMissing(PIN_FILE, STAMP_FILE, checkoutOf({ 'drawio-version.json': PIN }))).toBe(true);
  });

  it('is present while its stamp names the pinned version, whatever space surrounds it', () => {
    const fetched = checkoutOf({ 'drawio-version.json': PIN, '.version': '  12.34.56\r\n' });
    expect(webappIsMissing(PIN_FILE, STAMP_FILE, fetched)).toBe(false);
  });

  it('is missing again when the pin moves on', () => {
    const older = checkoutOf({ 'drawio-version.json': PIN, '.version': '12.34.55\n' });
    expect(webappIsMissing(PIN_FILE, STAMP_FILE, older)).toBe(true);
  });

  it("reads the repository's own pin, and it names a version", () => {
    const pin = JSON.parse(readFileSync(new URL('../plugins/drawio/drawio-version.json', import.meta.url), 'utf8'));
    expect(typeof pin.version).toBe('string');
    expect(pin.version).toMatch(/^\d+\.\d+\.\d+/);
  });
});

const CACHE = path.join('C', 'cache');

/** The build's question with a cache that can hold the release or not; what it said, copied and threw is kept. */
function ask({ files, without = false, cached = false }) {
  const said = { log: [], warn: [] };
  const installs = [];
  const answer = () =>
    ensureWebapp({
      pinFile: PIN_FILE,
      stampFile: STAMP_FILE,
      cacheDir: CACHE,
      without,
      read: (file) => {
        if (file.startsWith(CACHE)) {
          if (!cached) throw new Error(`ENOENT: ${file}`);
          return '12.34.56\n';
        }
        return checkoutOf(files)(file);
      },
      install: () => installs.push(true),
      log: (line) => said.log.push(line),
      warn: (line) => said.warn.push(line),
    });
  try {
    return { ...said, installs, outcome: answer() };
  } catch (error) {
    return { ...said, installs, error };
  }
}

describe('the shared cache', () => {
  it('sits under LOCALAPPDATA on Windows, one folder per version, and can be moved by DREY_DRAWIO_CACHE', () => {
    expect(drawioCacheDir({ env: { LOCALAPPDATA: 'L' }, platform: 'win32', home: 'H' })).toBe(path.join('L', 'Drey', 'drawio'));
    expect(drawioCacheDir({ env: {}, platform: 'win32', home: 'H' })).toBe(path.join('H', 'AppData', 'Local', 'Drey', 'drawio'));
    expect(drawioCacheDir({ env: {}, platform: 'linux', home: 'H' })).toBe(path.join('H', '.cache', 'drey', 'drawio'));
    expect(drawioCacheDir({ env: { DREY_DRAWIO_CACHE: 'X' }, platform: 'win32', home: 'H' })).toBe(path.resolve('X'));
    expect(cachedWebappPaths('C', '1.2.3').dir).toBe(path.join('C', '1.2.3'));
  });

  it('holds a release only while its stamp names it', () => {
    expect(cacheHolds('C', '1.2.3', () => '1.2.3\n')).toBe(true);
    expect(cacheHolds('C', '1.2.3', () => '1.2.2')).toBe(false);
    expect(cacheHolds('C', '1.2.3', () => { throw new Error('ENOENT'); })).toBe(false);
  });

  it('is copied into a checkout with the stamp last, replacing what was there', () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'drawio-cache-spec-'));
    try {
      const entry = cachedWebappPaths(path.join(tmp, 'cache'), '9.9.9').dir;
      mkdirSync(path.join(entry, 'js'), { recursive: true });
      writeFileSync(path.join(entry, 'index.html'), 'x');
      writeFileSync(path.join(entry, 'js', 'a.js'), 'y');
      writeFileSync(path.join(entry, '.version'), '9.9.9\n');
      const target = path.join(tmp, 'work', 'webapp');
      mkdirSync(target, { recursive: true });
      writeFileSync(path.join(target, 'stale.txt'), 'old');
      installFromCache(path.join(tmp, 'cache'), '9.9.9', target);
      expect(readFileSync(path.join(target, 'js', 'a.js'), 'utf8')).toBe('y');
      expect(readFileSync(path.join(target, '.version'), 'utf8').trim()).toBe('9.9.9');
      expect(existsSync(path.join(target, 'stale.txt'))).toBe(false);
      expect(existsSync(path.join(entry, 'index.html'))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('what the plugin build does about the web app', () => {
  it('reads one file and nothing else while the checkout holds the pinned version', () => {
    const held = ask({ files: { 'drawio-version.json': PIN, '.version': '12.34.56\n' } });
    expect(held).toMatchObject({ outcome: 'present', installs: [], log: [], warn: [] });
  });

  it('copies it from the shared cache when the checkout never had it, without any download', () => {
    const missing = ask({ files: { 'drawio-version.json': PIN }, cached: true });
    expect(missing.outcome).toBe('installed');
    expect(missing.installs).toHaveLength(1);
    expect(missing.log[0]).toContain('shared cache');
  });

  it('never downloads: with the cache empty it throws and names npm run fetch:drawio and the way to go without', () => {
    const failed = ask({ files: { 'drawio-version.json': PIN } });
    expect(failed.outcome).toBeUndefined();
    expect(failed.installs).toEqual([]);
    expect(failed.error?.message).toContain('npm run fetch:drawio');
    expect(failed.error?.message).toContain('DREY_BUILD_WITHOUT_DRAWIO=1');
  });

  it('goes without it only when told to and the cache lacks it, and says that', () => {
    const told = ask({ files: { 'drawio-version.json': PIN }, without: true });
    expect(told).toMatchObject({ outcome: 'skipped', installs: [], log: [] });
    expect(told.warn[0]).toContain('without its editor');
  });
});

describe('whether the build copies the web app into the plugin output', () => {
  const where = { sourceStamp: 'src/.version', builtStamp: 'out/.version', builtDir: 'out' };
  /** A build output as a map: the stamps it holds and whether the target folder exists. */
  const need = ({ source, built, dir = true }) => {
    const files = { 'src/.version': source, 'out/.version': built };
    const read = (file) => {
      if (files[file] === undefined) throw new Error(`ENOENT: ${file}`);
      return files[file];
    };
    return webappCopyNeeded(where, read, () => dir);
  };

  it('skips the copy while the built stamp names the version of the source', () => {
    expect(need({ source: '12.34.56\n', built: '12.34.56' })).toBe(false);
  });

  it('copies when the target folder is missing, even with a matching stamp', () => {
    expect(need({ source: '12.34.56', built: '12.34.56', dir: false })).toBe(true);
  });

  it('copies when the built copy has no stamp or another one', () => {
    expect(need({ source: '12.34.56' })).toBe(true);
    expect(need({ source: '12.34.56', built: '1.0.0' })).toBe(true);
  });

  it('copies when the source has no stamp or an empty one (nothing says what it holds)', () => {
    expect(need({ built: '12.34.56' })).toBe(true);
    expect(need({ source: '', built: '' })).toBe(true);
  });
});

describe('fetchPatiently', () => {
  const server = (...answers) => {
    const waited = [];
    const get = async () => {
      const status = answers.shift();
      if (status === 0) {
        throw new TypeError('fetch failed');
      }
      return { ok: status === 200, status };
    };
    return { waited, over: { get, pause: async (ms) => void waited.push(ms) } };
  };

  it('asks a server again that was briefly away', async () => {
    const { waited, over } = server(503, 0, 200);
    expect((await fetchPatiently('x:', over)).status).toBe(200);
    expect(waited).toHaveLength(2);
  });

  it('gives up after four tries, and at once on a refusal', async () => {
    await expect(fetchPatiently('x:', server(503, 503, 503, 503, 200).over)).rejects.toThrow('503');
    const refused = server(404, 200);
    await expect(fetchPatiently('x:', refused.over)).rejects.toThrow('404');
    expect(refused.waited).toEqual([]);
  });
});
