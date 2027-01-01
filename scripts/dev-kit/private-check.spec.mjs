import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { privateProblems, problemsOf } from './private-check.mjs';
import { tarOf } from './tar-write.mjs';

describe('what must not leave with a kit', () => {
  let kit;
  beforeEach(() => {
    kit = mkdtempSync(path.join(tmpdir(), 'kit-check-'));
  });
  afterEach(() => rmSync(kit, { recursive: true, force: true }));
  const put = (name, data) => {
    mkdirSync(path.dirname(path.join(kit, name)), { recursive: true });
    writeFileSync(path.join(kit, name), data);
    return name;
  };

  it('names a folder of the machine in every spelling a file can hold it in', () => {
    const files = [put('app/dist/a.js', 'x = "C:\\\\Work\\\\drey\\\\a"'), put('app/dist/b.js', 'file:///c:/work/drey/b'), put('app/dist/c.css', 'C:\\work\\drey'), put('app/dist/d.js', 'C:/other')];
    expect(privateProblems(kit, files, ['C:\\work\\drey']).map((line) => line.split(' ')[0])).toEqual(['app/dist/a.js', 'app/dist/b.js', 'app/dist/c.css']);
  });

  it('takes a folder named root for no home of a container, and still names the checkout in it', () => {
    const files = [put('app/dist/a.js', 'import "./src/root/index"'), put('app/dist/b.js', 'file:///root/drey/b')];
    expect(privateProblems(kit, files, ['/root', '/root/drey']).map((line) => line.split(' ')[0])).toEqual(['app/dist/b.js']);
  });

  it.each(['specs/roadmap.md', 'docs/agents/tickets.md', 'scripts/land-block.mjs', 'app/dist-electron/plugins/tickets/main/index.js', 'app/dist-electron/packages/tickets-engine/src/a.js', 'app/dist/mission-control/index.html', 'example/CLAUDE.md', 'app/dist-electron/electron/a.spec.js', 'app/.env'])(
    'refuses %s by its name',
    (name) => expect(problemsOf(name, Buffer.alloc(0), [])).toEqual([`${name} does not belong into a kit`]),
  );

  it("lets the example's and the starter's word to agents in, and no other", () => {
    expect(problemsOf('example/AGENTS.md', Buffer.alloc(0), [])).toEqual([]);
    expect(problemsOf('starter/AGENTS.md', Buffer.alloc(0), [])).toEqual([]);
    expect(problemsOf('example/plugin/AGENTS.md', Buffer.alloc(0), [])).toHaveLength(1);
  });

  it.each(['kit-readme.md', 'other.txt'])('refuses %s at the top: only what is meant for it goes in', (name) => expect(problemsOf(name, Buffer.alloc(0), [])).toHaveLength(1));

  it('looks into the packages', () => {
    const files = [
      { name: 'package/dist/a.js', data: Buffer.from('C:/work/drey') },
      { name: 'package/dist/plugins/tickets/b.js', data: Buffer.alloc(0) },
      { name: 'package/package.json', data: Buffer.from('{}') },
    ];
    const archive = put('packages/drey-kernel-1.0.0.tgz', gzipSync(tarOf(files)));
    expect(privateProblems(kit, [archive], ['C:/work/drey'])).toEqual([
      'packages/drey-kernel-1.0.0.tgz: package/dist/a.js names a folder of this machine: c:\\work\\drey'.replace('c:\\work\\drey', 'c:/work/drey'),
      'packages/drey-kernel-1.0.0.tgz: package/dist/plugins/tickets/b.js does not belong into a kit',
    ]);
  });
});
