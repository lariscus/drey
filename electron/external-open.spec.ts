import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  ExternalFileGate,
  extractOpenPaths,
  locateInVaults,
  type ExternalFileRoutes,
} from './external-open';
import { OUTSIDE_VAULTS_HISTORY_ID } from './external-save';
import type { DocumentRouteSaveResult } from '../shared/plugin-api';
import { externalDocKey, isExternalOpenPath } from '../shared/external-open';
import { OpenRequest } from '../shared/ipc-api';

/**
 * `electron/external-open.ts` (ADR-0054): the argv filter, the vault
 * classification and the read gate. Real temp files -- the code stats and
 * realpaths them, and a fake fs would test the fake.
 */

describe('external open (main side)', () => {
  let dir: string;

  const write = (relative: string, content = '# hi\n'): string => {
    const abs = path.join(dir, relative);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return abs;
  };

  beforeEach(() => {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-ext-')));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('isExternalOpenPath / externalDocKey', () => {
    it('accepts the registered extensions case-insensitively, nothing else', () => {
      for (const name of ['a.md', 'a.MARKDOWN', 'a.mdx', 'a.TXT']) {
        expect(isExternalOpenPath(name)).toBe(true);
      }
      for (const name of ['a.pdf', 'a.png', 'a', 'md', 'a.md.exe']) {
        expect(isExternalOpenPath(name)).toBe(false);
      }
    });

    it('keys an external doc under the external:// prefix with forward slashes', () => {
      expect(externalDocKey('C:\\notes\\a.md')).toBe('external://C:/notes/a.md');
    });
  });

  describe('extractOpenPaths', () => {
    it('packaged: skips the exe, keeps existing md/txt files, drops switches', () => {
      const a = write('a.md');
      const b = write('b.txt');
      const argv = ['drey.exe', '--some-flag', a, b, path.join(dir, 'missing.md'), write('c.pdf')];
      expect(extractOpenPaths(argv, { isPackaged: true, cwd: dir })).toEqual([a, b]);
    });

    it('dev: also skips the app path (`electron .`)', () => {
      const a = write('a.md');
      expect(extractOpenPaths(['electron.exe', '.', a], { isPackaged: false, cwd: dir })).toEqual([a]);
    });

    it('resolves relative arguments against the given cwd and de-duplicates', () => {
      const a = write('sub/a.md');
      const argv = ['drey.exe', path.join('sub', 'a.md'), a];
      expect(extractOpenPaths(argv, { isPackaged: true, cwd: dir })).toEqual([a]);
    });

    it('ignores a directory that merely looks like a Markdown file', () => {
      fs.mkdirSync(path.join(dir, 'folder.md'));
      expect(extractOpenPaths(['drey.exe', path.join(dir, 'folder.md')], { isPackaged: true, cwd: dir })).toEqual([]);
    });
  });

  describe('locateInVaults', () => {
    it('finds the containing vault and returns a forward-slash relative path', () => {
      const vaultRoot = path.join(dir, 'vault');
      const file = write('vault/notes/a.md');
      expect(locateInVaults([{ id: 'v1', path: vaultRoot }], file)).toEqual({ vaultId: 'v1', path: 'notes/a.md' });
    });

    it('returns null for a file outside every vault, and for the vault root itself', () => {
      const vaultRoot = path.join(dir, 'vault');
      fs.mkdirSync(vaultRoot);
      const outside = write('elsewhere/a.md');
      expect(locateInVaults([{ id: 'v1', path: vaultRoot }], outside)).toBeNull();
      expect(locateInVaults([{ id: 'v1', path: vaultRoot }], vaultRoot)).toBeNull();
    });

    it('does not treat a sibling with a shared name prefix as inside', () => {
      fs.mkdirSync(path.join(dir, 'vault'));
      const sibling = write('vault-two/a.md');
      expect(locateInVaults([{ id: 'v1', path: path.join(dir, 'vault') }], sibling)).toBeNull();
    });

    it('picks the deepest vault when vaults nest', () => {
      const file = write('outer/inner/a.md');
      const vaults = [
        { id: 'outer', path: path.join(dir, 'outer') },
        { id: 'inner', path: path.join(dir, 'outer', 'inner') },
      ];
      expect(locateInVaults(vaults, file)).toEqual({ vaultId: 'inner', path: 'a.md' });
    });
  });

  describe('ExternalFileGate', () => {
    let pushed: OpenRequest[][];
    let vaultRoot: string;
    let gate: ExternalFileGate;

    beforeEach(() => {
      pushed = [];
      vaultRoot = path.join(dir, 'vault');
      fs.mkdirSync(vaultRoot);
      gate = new ExternalFileGate(
        () => [{ id: 'v1', path: vaultRoot }],
        (requests) => pushed.push(requests),
        64,
      );
    });

    it('queues until the renderer pulls, then classifies vault vs external', () => {
      const inside = write('vault/a.md');
      const outside = write('out/b.md');
      gate.enqueue([inside, outside]);
      expect(pushed).toEqual([]); // not ready: nothing may be pushed at cold start

      expect(gate.takePending()).toEqual([
        { kind: 'vault', vaultId: 'v1', path: 'a.md' },
        { kind: 'external', path: outside },
      ]);
      expect(gate.takePending()).toEqual([]); // drained
    });

    it('pushes straight away once the renderer has pulled', () => {
      gate.takePending();
      const outside = write('out/b.md');
      gate.enqueue([outside]);
      expect(pushed).toEqual([[{ kind: 'external', path: outside }]]);
    });

    it('collapses the same file queued twice', () => {
      const outside = write('out/b.md');
      gate.enqueue([outside, outside]);
      expect(gate.takePending()).toHaveLength(1);
    });

    it('reads only files main collected from the OS', async () => {
      const outside = write('out/b.md', 'hello');
      const stranger = write('out/secret.md', 'nope');
      gate.enqueue([outside]);
      gate.takePending();

      await expect(gate.read(outside)).resolves.toMatchObject({ content: 'hello' });
      await expect(gate.read(stranger)).rejects.toThrow(/not opened from the operating system/);
    });

    it('never reads a vault file or a non-registered extension through the gate', async () => {
      const inside = write('vault/a.md');
      const wrongExt = write('out/c.exe', 'MZ');
      gate.enqueue([inside, wrongExt]);
      gate.takePending();
      await expect(gate.read(inside)).rejects.toThrow();
      await expect(gate.read(wrongExt)).rejects.toThrow();
    });

    it('refuses a file over the size cap', async () => {
      const big = write('out/big.md', 'x'.repeat(200));
      gate.enqueue([big]);
      gate.takePending();
      await expect(gate.read(big)).rejects.toThrow(/larger than/);
    });

    it('writes back only to a path main collected itself', async () => {
      const outside = write('out/b.md', 'old');
      const stranger = write('out/other.md', 'keep');
      gate.enqueue([outside]);
      gate.takePending();

      const result = await gate.save({ path: outside, body: 'new content' });
      expect(fs.readFileSync(outside, 'utf-8')).toBe('new content');
      expect(result).toEqual({ content: 'new content', modifiedMs: fs.statSync(outside).mtimeMs });

      await expect(gate.save({ path: stranger, body: 'tampered' })).rejects.toThrow(/not opened from the operating system/);
      expect(fs.readFileSync(stranger, 'utf-8')).toBe('keep');
    });

    it('saves a file outside every vault in place: Drey as a file editor', async () => {
      const listed = write('out/listed.md', 'shown\r\n');
      gate.admitKept(listed);
      await expect(gate.read(listed)).resolves.toMatchObject({ content: 'shown\r\n' });
      await gate.save({ path: listed, body: 'edited\nsecond\n', eol: '\r\n' });
      expect(fs.readFileSync(listed, 'utf-8')).toBe('edited\r\nsecond\r\n');
    });

    it('never adds anything to the text: no frontmatter, no updated stamp', async () => {
      const listed = write('out/plain.md', 'a');
      gate.admitKept(listed);
      await gate.save({ path: listed, body: '---\nupdated: 2020-01-01\n---\nbody\n' });
      expect(fs.readFileSync(listed, 'utf-8')).toBe('---\nupdated: 2020-01-01\n---\nbody\n');
    });

    it('answers a changed file with a conflict and writes nothing; force overwrites', async () => {
      const listed = write('out/c.md', 'base');
      gate.admitKept(listed);
      const base = fs.statSync(listed).mtimeMs;
      fs.writeFileSync(listed, 'theirs\r\n');
      fs.utimesSync(listed, new Date(), new Date(base + 10_000));

      const conflicted = await gate.save({ path: listed, body: 'mine', baseModifiedMs: base });
      expect(conflicted.conflict).toEqual({ content: 'theirs\n', modifiedMs: fs.statSync(listed).mtimeMs });
      expect(fs.readFileSync(listed, 'utf-8')).toBe('theirs\r\n');

      const forced = await gate.save({ path: listed, body: 'merged', baseModifiedMs: base, force: true });
      expect(forced.conflict).toBeUndefined();
      expect(fs.readFileSync(listed, 'utf-8')).toBe('merged');
    });

    it('keeps the replaced text as a local version: throttled for a save, every time for a forced one', async () => {
      const captured: Array<{ vaultId: string; content: string; origin: string; throttled?: boolean }> = [];
      gate.useHistory({
        capture: async ({ vaultId, content, origin }, options) => {
          captured.push({ vaultId, content, origin, throttled: options?.throttled });
          return true;
        },
      });
      const listed = write('out/h.md', 'first');
      gate.admitKept(listed);
      await gate.save({ path: listed, body: 'second' });
      await gate.save({ path: listed, body: 'second' });
      await gate.save({ path: listed, body: 'third', force: true });
      expect(captured).toEqual([
        { vaultId: OUTSIDE_VAULTS_HISTORY_ID, content: 'first', origin: 'save', throttled: true },
        { vaultId: OUTSIDE_VAULTS_HISTORY_ID, content: 'second', origin: 'conflict', throttled: false },
      ]);
    });

    it('never writes into a registered vault: a Read only folder says so, another vault says where to save', async () => {
      const readOnlyRoot = path.join(dir, 'refs');
      fs.mkdirSync(readOnlyRoot);
      const ref = write('refs/r.md', 'ref');
      const inVault = write('vault/sub/n.md', 'note');
      const guarded = new ExternalFileGate(
        () => [
          { id: 'v1', path: vaultRoot, name: 'Notes', kind: 'main' },
          { id: 'r1', path: readOnlyRoot, name: 'Refs', kind: 'reference' },
        ],
        () => undefined,
        64,
      );
      guarded.admitKept(ref);
      guarded.admitKept(inVault);
      await expect(guarded.save({ path: ref, body: 'x' })).rejects.toThrow('Refs is read only.');
      await expect(guarded.save({ path: inVault, body: 'x' })).rejects.toThrow(/part of the folder Notes/);
      expect(fs.readFileSync(ref, 'utf-8')).toBe('ref');
      expect(fs.readFileSync(inVault, 'utf-8')).toBe('note');
    });

    it('a Read only folder of a workspace that is not open stays so; another folder of it is saved in place', async () => {
      const ref = write('refs/r.md', 'ref');
      const writable = write('refs/own/n.md', 'note');
      const guarded = new ExternalFileGate(() => [{ id: 'v1', path: vaultRoot, name: 'Notes', kind: 'main' }], () => undefined, 64);
      guarded.useOtherVaults(() => [
        { id: 'r1', path: path.join(dir, 'refs'), name: 'Refs', kind: 'reference' },
        { id: 'w1', path: path.join(dir, 'refs', 'own'), name: 'Own', kind: 'folder' },
      ]);
      guarded.enqueue([ref, writable]);
      expect(guarded.takePending().map((request) => request.kind)).toEqual(['external', 'external']);
      await expect(guarded.save({ path: ref, body: 'x' })).rejects.toThrow('Refs is read only.');
      await expect(guarded.save({ path: writable, body: 'x' })).resolves.toMatchObject({ content: 'x' });
      expect(fs.readFileSync(ref, 'utf-8')).toBe('ref');
    });

    it('never writes a non-registered extension through the gate', async () => {
      const wrongExt = write('out/c.exe', 'MZ');
      gate.enqueue([wrongExt]);
      gate.takePending();
      gate.admitKept(wrongExt);
      await expect(gate.save({ path: wrongExt, body: 'x' })).rejects.toThrow();
      expect(fs.readFileSync(wrongExt, 'utf-8')).toBe('MZ');
    });

    it('refuses to write over the size cap, and does not re-create a vanished file', async () => {
      const outside = write('out/b.md', 'old');
      gate.enqueue([outside]);
      gate.takePending();

      await expect(gate.save({ path: outside, body: 'x'.repeat(200) })).rejects.toThrow(/larger than/);
      expect(fs.readFileSync(outside, 'utf-8')).toBe('old');

      fs.rmSync(outside);
      await expect(gate.save({ path: outside, body: 'back' })).rejects.toThrow(/no longer exists/);
      expect(fs.existsSync(outside)).toBe(false);
    });

    describe('a file a plugin document route owns (req-725)', () => {
      const routed = (owned: string, saveFile: (request: { path: string; body: string; force: boolean }) => Promise<DocumentRouteSaveResult>): ExternalFileRoutes => ({
        fileRouteFor: (absolutePath) => (path.resolve(absolutePath) === path.resolve(owned) ? { route: { saveFile }, label: 'Tickets' } : null),
        fileTitleOf: (absolutePath, content) => (path.resolve(absolutePath) === path.resolve(owned) ? `T-0017 · ${content.trim()}` : null),
        readOnlyFileOf: () => false,
        readOnlyRootOf: () => null,
      });

      it('reads it without an OS hand-over, titled by the route', async () => {
        const ticket = write('store/tickets/t/0000/t-17/ticket.md', 'Pin tabs\n');
        gate.useDocumentRoutes(routed(ticket, async () => ({ content: '', modifiedMs: 0 })));
        await expect(gate.read(ticket)).resolves.toMatchObject({ content: 'Pin tabs\n', title: 'T-0017 · Pin tabs', routed: true });
        await expect(gate.read(write('store/README.md', 'x'))).rejects.toThrow(/cannot be read/);
      });

      it('hands the save to the route in LF lines and writes nothing itself', async () => {
        const ticket = write('store/tickets/t/0000/t-17/ticket.md', 'old\n');
        const saveFile = vi.fn(async (request: { path: string; body: string; force: boolean }) => ({ content: `${request.body}rev 2\n`, modifiedMs: 77 }));
        gate.useDocumentRoutes(routed(ticket, saveFile));
        const result = await gate.save({ path: ticket, body: 'new\n', eol: '\r\n', baseModifiedMs: 5 });
        expect(saveFile).toHaveBeenCalledWith({ path: path.resolve(ticket), body: 'new\n', force: false });
        expect(result).toEqual({ content: 'new\nrev 2\n', modifiedMs: 77 });
        expect(fs.readFileSync(ticket, 'utf-8')).toBe('old\n');
      });

      it('passes the route conflict back, and force after it was settled', async () => {
        const ticket = write('store/tickets/t/0000/t-17/ticket.md', 'old\n');
        const saveFile = vi.fn(async (request: { path: string; body: string; force: boolean }) =>
          request.force ? { content: request.body, modifiedMs: 9 } : { conflict: { content: 'stored\n', modifiedMs: 8 } },
        );
        gate.useDocumentRoutes(routed(ticket, saveFile));
        expect(await gate.save({ path: ticket, body: 'mine\n', baseModifiedMs: 5 })).toEqual({ content: 'mine\n', modifiedMs: 5, conflict: { content: 'stored\n', modifiedMs: 8 } });
        expect(await gate.save({ path: ticket, body: 'merged\n', baseModifiedMs: 5, force: true })).toEqual({ content: 'merged\n', modifiedMs: 9 });
      });

      it('routes a file the OS handed over too: the route is its only writer', async () => {
        const ticket = write('store/tickets/t/0000/t-17/ticket.md', 'old\n');
        gate.enqueue([ticket]);
        gate.takePending();
        const saveFile = vi.fn(async () => ({ content: 'routed\n', modifiedMs: 3 }));
        gate.useDocumentRoutes(routed(ticket, saveFile));
        await gate.save({ path: ticket, body: 'new\n' });
        expect(saveFile).toHaveBeenCalledTimes(1);
        expect(fs.readFileSync(ticket, 'utf-8')).toBe('old\n');
      });
    });
  });
});
