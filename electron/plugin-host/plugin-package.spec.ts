import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writePluginZip } from '../../test-support/plugin-zip';
import { hostVersions } from './plugin-requirements';
import { entriesOf, readPackage } from './plugin-package';

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'plugin-package-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const GOOD = { 'plugin.json': JSON.stringify({ id: 'mine', name: 'Mine', version: '1.0.0', apiVersion: 1, main: 'main/index.js' }), 'main/index.js': '' };
const read = (more: Record<string, string>): string => {
  const archive = readFileSync(writePluginZip(path.join(root, 'a.zip'), { ...GOOD, ...more }));
  const found = readPackage(archive, 'a.zip', { versions: hostVersions('1.0.0'), isBuiltin: () => false });
  return 'problem' in found ? `${found.problem.reason}: ${found.problem.message}` : 'taken';
};

/** A zip with `count` files that are all one packed block of `size` zeros. */
function bomb(size: number, count: number): Buffer {
  const packed = deflateRawSync(Buffer.alloc(size));
  const local = Buffer.alloc(30);
  const central = Array.from({ length: count }, (_, at) => {
    const entry = Buffer.alloc(47, 0);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt16LE(1, 28);
    entry.write(String.fromCharCode(97 + at), 46);
    return entry;
  });
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(local.length + packed.length, 16);
  return Buffer.concat([local, packed, ...central, end]);
}

describe('a package from anywhere', () => {
  it('is taken when it is an ordinary one', () => expect(read({ 'renderer/icons.v2/a b.js': '' })).toBe('taken'));

  it.each(['../a.js', 'main/../../a.js', '/a.js', 'C:/a.js', 'main/index.js:hidden', 'plugin.json.', 'plugin.json ', 'main/nul', 'main/COM1.js', 'main/a\nb.js'])('is refused for a file named %j', (name) => expect(read({ [name]: '' })).toMatch(/^unsafe-entry: /));

  it.each(['PLUGIN.JSON', 'main\\index.js', 'Main/Index.js'])('is refused when %s comes a second time: one would be judged and the other installed', (name) => expect(read({ [name]: '{}' })).toBe(`unsafe-entry: The package contains "${name.replace('\\', '/')}" twice.`));

  it('is unpacked only as far as there is room, however small it is packed', () => {
    const archive = bomb(1_000_000, 5);
    expect(archive.length).toBeLessThan(5_000);
    expect(entriesOf(archive, 5_000_000)).toHaveLength(5);
    expect([entriesOf(archive, 4_999_999), entriesOf(archive, 3_000_000), entriesOf(archive, 10)]).toEqual([null, null, null]);
  });
});
