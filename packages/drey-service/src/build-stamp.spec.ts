import { promises as fsp } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildStamp, formatStamp, isOlderBuild, isStaleService, parseStamp, requireClosure } from './build-stamp';

describe('isOlderBuild', () => {
  const older = '2026-10-18T10:00:00.000Z';
  const newer = '2026-10-18T12:00:00.000Z';

  it('retires a service whose build is older than this one', () => {
    expect(isOlderBuild(older, newer)).toBe(true);
  });

  it('keeps a newer service, two checkouts must not retire each other', () => {
    expect(isOlderBuild(newer, older)).toBe(false);
  });

  it('keeps an equal stamp (same build, no churn)', () => {
    expect(isOlderBuild(newer, newer)).toBe(false);
  });

  it('keeps the service when either stamp is unparsable', () => {
    expect(isOlderBuild('not-a-date', newer)).toBe(false);
    expect(isOlderBuild(older, 'not-a-date')).toBe(false);
  });

  it('reads the date half of a hashed stamp', () => {
    expect(isOlderBuild(formatStamp(older, 'aaaa'), formatStamp(newer, 'bbbb'))).toBe(true);
  });
});

describe('isStaleService', () => {
  const older = '2026-10-18T10:00:00.000Z';
  const newer = '2026-10-18T12:00:00.000Z';

  it('keeps every service when this build has no stamp to compare', () => {
    expect(isStaleService(older, null)).toBe(false);
  });

  it('a service whose damaged lock names no build is stale, not an error', () => {
    expect(isStaleService(undefined, newer)).toBe(true);
    expect(isStaleService(null, newer)).toBe(true);
    expect(isStaleService(undefined, null)).toBe(false);
  });

  it('keeps a service on the same code, however much newer the rebuilt files are (req-51)', () => {
    expect(isStaleService(formatStamp(older, 'aaaa'), formatStamp(newer, 'aaaa'))).toBe(false);
  });

  it('retires an older service on other code, keeps a newer one', () => {
    expect(isStaleService(formatStamp(older, 'aaaa'), formatStamp(newer, 'bbbb'))).toBe(true);
    expect(isStaleService(formatStamp(newer, 'aaaa'), formatStamp(older, 'bbbb'))).toBe(false);
  });

  it('compares a stamp without a hash by date', () => {
    expect(parseStamp(older)).toEqual({ builtAt: older, hash: null });
    expect(isStaleService(older, formatStamp(newer, 'aaaa'))).toBe(true);
  });
});

describe('buildStamp', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'drey-stamp-'));
    await fsp.mkdir(path.join(dir, 'main', 'fleet'), { recursive: true });
    await fsp.mkdir(path.join(dir, 'shared'), { recursive: true });
    await fsp.writeFile(
      path.join(dir, 'main', 'fleet', 'runner.js'),
      'const a = require("./runs");\nconst fs = require("node:fs");\nconst y = require("yaml");\n',
    );
    await fsp.writeFile(path.join(dir, 'main', 'fleet', 'runs.js'), 'const t = require("../ticket-files");\n');
    await fsp.writeFile(path.join(dir, 'main', 'ticket-files.js'), 'const s = require("../shared");\n');
    await fsp.writeFile(path.join(dir, 'shared', 'index.js'), 'exports.x = 1;\n');
    await fsp.writeFile(path.join(dir, 'main', 'unrelated.js'), 'exports.y = 2;\n');
  });

  afterEach(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });

  const entry = (): string => path.join(dir, 'main', 'fleet', 'runner.js');

  it('follows relative requires only, into siblings and folder indexes', async () => {
    const files = (await requireClosure(entry())).map((f) => path.relative(dir, f).split(path.sep).join('/'));
    expect(files.sort()).toEqual(['main/fleet/runner.js', 'main/fleet/runs.js', 'main/ticket-files.js', 'shared/index.js']);
  });

  it('a rebuild that rewrites the files unchanged keeps the hash', async () => {
    const before = parseStamp(await buildStamp([{ entry: entry() }]));
    const later = new Date(Date.now() + 60_000);
    for (const file of await requireClosure(entry())) {
      await fsp.writeFile(file, await fsp.readFile(file));
      await fsp.utimes(file, later, later);
    }
    const after = parseStamp(await buildStamp([{ entry: entry() }]));
    expect(after.hash).toBe(before.hash);
    expect(Date.parse(after.builtAt)).toBeGreaterThan(Date.parse(before.builtAt));
  });

  it('a change anywhere in the closure changes the hash; one outside it does not', async () => {
    const before = parseStamp(await buildStamp([{ entry: entry() }])).hash;
    await fsp.writeFile(path.join(dir, 'main', 'unrelated.js'), 'exports.y = 3;\n');
    expect(parseStamp(await buildStamp([{ entry: entry() }])).hash).toBe(before);
    await fsp.writeFile(path.join(dir, 'shared', 'index.js'), 'exports.x = 2;\n');
    expect(parseStamp(await buildStamp([{ entry: entry() }])).hash).not.toBe(before);
  });

  it("a changed text in a part's shipped folder is a new build; the same texts are not", async () => {
    const prompts = path.join(dir, 'prompts');
    await fsp.mkdir(path.join(prompts, 'crew'), { recursive: true });
    await fsp.writeFile(path.join(prompts, 'crew', 'chat.md'), 'one\n');
    const code = [{ entry: entry(), folders: [prompts, path.join(dir, 'not-there')] }];
    const before = parseStamp(await buildStamp(code)).hash;
    expect(before).not.toBe(parseStamp(await buildStamp([{ entry: entry() }])).hash);
    expect(parseStamp(await buildStamp(code)).hash).toBe(before);
    await fsp.writeFile(path.join(prompts, 'crew', 'chat.md'), 'two\n');
    expect(parseStamp(await buildStamp(code)).hash).not.toBe(before);
  });

  it("counts whatever ships beside a plugin's entry, but neither its window side nor its settings", async () => {
    const plugin = path.join(dir, 'plugin');
    const files = ['plugin.json', 'part.js', 'check.js', 'page/index.html', 'renderer/index.js', 'config.json'];
    for (const file of files) {
      await fsp.mkdir(path.dirname(path.join(plugin, file)), { recursive: true });
      await fsp.writeFile(path.join(plugin, file), file === 'plugin.json' ? '{"renderer":"renderer/index.js"}' : '1');
    }
    const hash = async (): Promise<string | null> => parseStamp(await buildStamp([{ entry: path.join(plugin, 'part.js'), ofPlugin: true }])).hash;
    let before = await hash();
    const counted: string[] = [];
    for (const file of files.slice(1)) {
      await fsp.writeFile(path.join(plugin, file), '2');
      const after = await hash();
      counted.push(...(after === before ? [] : [file]));
      before = after;
    }
    expect(counted).toEqual(['part.js', 'check.js', 'page/index.html']);
  });

  it('is the same wherever the files lie, whichever way the paths are written', async () => {
    // `aaa` sorts before the entry's folder by its name, and after it by the relative one (`../../../aaa`).
    const lay = async (root: string): Promise<{ entry: string; folder: string }> => {
      const at = { entry: path.join(root, 'eng', 'src', 'service', 'm.js'), folder: path.join(root, 'eng', 'prompts') };
      for (const [file, text] of [[path.join(root, 'aaa', 'x.js'), '1'], [at.entry, 'require("../../../aaa/x")'], [path.join(at.folder, 'p.md'), 'p']] as const) {
        await fsp.mkdir(path.dirname(file), { recursive: true });
        await fsp.writeFile(file, text);
      }
      return at;
    };
    const hashOf = async (code: string, folder: string): Promise<string | null> => parseStamp(await buildStamp([{ entry: code, folders: [folder] }])).hash;
    const real = await lay(path.join(dir, 'one'));
    const hash = await hashOf(real.entry, real.folder);
    await fsp.symlink(path.join(dir, 'one'), path.join(dir, 'link'), 'junction');
    const linked = path.join(dir, 'link', 'eng');
    expect(await hashOf(path.join(linked, 'src', 'service', 'm.js'), real.folder)).toBe(hash);
    expect(await hashOf(real.entry, path.join(linked, 'prompts'))).toBe(hash);
    if (process.platform === 'win32') {
      const other = (file: string): string => (file[0] === file[0]!.toUpperCase() ? file[0]!.toLowerCase() : file[0]!.toUpperCase()) + file.slice(1);
      expect(await hashOf(other(real.entry), real.folder)).toBe(hash);
    }
    const elsewhere = await lay(path.join(dir, 'zz', 'deeper'));
    expect(await hashOf(elsewhere.entry, elsewhere.folder)).toBe(hash);
  });

  it('covers the entry of every part, and counts an entry named twice once', async () => {
    const other = path.join(dir, 'part.js');
    await fsp.writeFile(other, 'exports.servicePart = 1;\n');
    const both = parseStamp(await buildStamp([{ entry: entry() }, { entry: other }])).hash;
    expect(parseStamp(await buildStamp([{ entry: entry() }, { entry: other }, { entry: entry() }])).hash).toBe(both);
    await fsp.writeFile(other, 'exports.servicePart = 2;\n');
    expect(parseStamp(await buildStamp([{ entry: entry() }, { entry: other }])).hash).not.toBe(both);
  });
});
