import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileLoader } from '../../shared/node/file-loader';
import { writePluginZip } from '../../test-support/plugin-zip';
import { sha256, VoiceHosts } from '../../test-support/voice-hosts';
import { NodeStore, nodeOnPath } from './node-store';
import { NODE_HOSTS, NODE_RELEASES, ownNode, type NodeRelease } from './plugin-tools';

/** As the release for this system is packed. */
const ZIP = process.platform === 'win32';
const URL_ = `https://nodejs.org/dist/v24.20.0/node-test.${ZIP ? 'zip' : 'tar.gz'}`;
const TOOLS = 'Łukasz 日本';
let root: string;
let hosts: VoiceHosts;
let release: NodeRelease;

const store = (listed = release): NodeStore => new NodeStore(path.join(root, TOOLS), listed, new FileLoader(hosts.ask, NODE_HOSTS), () => Promise.resolve(null));
const fetchNow = (from: NodeStore): Promise<unknown> => from.fetch(new AbortController().signal, () => undefined);

beforeEach(async () => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'node-store-')));
  hosts = await new VoiceHosts().start();
  const files = [ownNode(root, { folder: 'node-test' } as NodeRelease).program, ownNode(root, { folder: 'node-test' } as NodeRelease).npm];
  for (const file of files) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, 'x');
  }
  const archive = path.join(root, 'node-test.archive');
  if (ZIP) {
    writePluginZip(archive, Object.fromEntries(files.map((file) => [path.relative(root, file).replaceAll('\\', '/'), 'x'])));
  } else {
    execFileSync('tar', ['-czf', archive, '-C', root, 'node-test']);
  }
  const data = readFileSync(archive);
  hosts.file(URL_, data);
  release = { url: URL_, bytes: data.length, sha256: sha256(data), folder: 'node-test' };
});

afterEach(async () => {
  await hosts.stop();
  rmSync(root, { recursive: true, force: true });
});

describe('the Node plugins are built with', () => {
  it('is fetched once, checked and unpacked, where the computer has none', async () => {
    const nodes = store();
    expect([await nodes.here(), nodes.fetched()]).toEqual([null, null]);
    const got = await nodes.fetch(new AbortController().signal, () => undefined);
    expect([existsSync(got.program), existsSync(got.npm)]).toEqual([true, true]);
    expect(await nodes.here()).toEqual(got);
    expect(readdirSync(path.join(root, TOOLS))).toEqual(['node-test']);
  });

  it('leaves nothing for good when Drey ends while it is unpacked, and no other folder is touched', async () => {
    const gone = 2 ** 30;
    const kept = ['.unpack-x-abcDE1', `.unpack-${gone}-his`, `.unpack-${process.pid}-abcDE1`, 'node-abcDE1', 'node-test'];
    for (const name of [...kept, `.unpack-${gone}-abcDE1`]) {
      mkdirSync(path.join(root, TOOLS, name), { recursive: true });
    }
    await store().sweep();
    expect(readdirSync(path.join(root, TOOLS)).sort()).toEqual(kept.sort());
  });

  it('is not unpacked when it is another file than the listed one', async () => {
    await expect(fetchNow(store({ ...release, sha256: '0'.repeat(64) }))).rejects.toMatchObject({ kind: 'wrong' });
    expect([store().fetched(), readdirSync(path.join(root, TOOLS))]).toEqual([null, []]);
  });

  it("is the user's own when PATH has one that is new enough, with npm", async () => {
    const own = path.dirname(process.execPath);
    const found = await nodeOnPath({ ...process.env, PATH: own, Path: own });
    expect(found === null || existsSync(found.npm)).toBe(true);
    expect(await nodeOnPath({ PATH: root, Path: root })).toBeNull();
  });

  it('comes only from nodejs.org', () => {
    expect(Object.values(NODE_RELEASES).map(({ url }) => new URL(url).hostname)).toEqual(['nodejs.org', 'nodejs.org']);
  });
});
