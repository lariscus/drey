import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Stand-ins for the Electron APIs the manager touches; reset per test. */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

/** The names another program holds: no rename and no removal of them goes through. */
const heldFiles = vi.hoisted(() => new Set<string>());
vi.mock('./safe-file', async (original) => {
  const real = await original<typeof import('./safe-file')>();
  const inUse = (): Promise<never> => Promise.reject(Object.assign(new Error('in use'), { code: 'EBUSY' }));
  return {
    ...real,
    renameWithRetry: (from: string, to: string) => (heldFiles.has(path.basename(from)) ? inUse() : real.renameWithRetry(from, to)),
    retryWhileHeld: <T>(op: () => Promise<T>) => (heldFiles.has('*') ? inUse() : real.retryWhileHeld(op)),
  };
});

import { NoteLocks } from '../packages/workspace/src/note-history/note-locks';
import { VaultManager } from './vault-manager';

let tmp = '';

const SIDECAR = (document: string): string =>
  ['mrsf_version: "1.0"', `document: ${document}`, 'comments:', '  - id: c1', '    author: Robert', "    timestamp: '2026-11-20T10:00:00Z'", '    text: Hm.', '    resolved: false', '    x_other_tool: kept', ''].join('\n');

function setup(): { manager: VaultManager; a: string; b: string } {
  const a = path.join(tmp, 'vault-a');
  const b = path.join(tmp, 'vault-b');
  fs.mkdirSync(a, { recursive: true });
  fs.mkdirSync(b, { recursive: true });
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({
      version: 2,
      vaults: [
        { id: 'va', name: 'A', path: a },
        { id: 'vb', name: 'B', path: b },
      ],
      activeVaultId: 'va',
    }),
  );
  return { manager: new VaultManager(), a, b };
}

function put(root: string, rel: string, content = ''): void {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const read = (root: string, rel: string): string => fs.readFileSync(path.join(root, rel), 'utf-8');
const exists = (root: string, rel: string): boolean => fs.existsSync(path.join(root, rel));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-review-'));
  electronMock.userData = path.join(tmp, 'user-data');
  fs.mkdirSync(electronMock.userData);
});

afterEach(() => {
  heldFiles.clear();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('VaultManager — review sidecars (ADR-0113)', () => {
  it('reads null without a sidecar, writes it atomically and removes it with null', async () => {
    const { manager, a } = setup();
    put(a, 'notes/plan.md', '# Plan\n');
    expect(await manager.readReviewSidecar('notes/plan.md', 'va')).toBeNull();
    await manager.changeReviewSidecar('notes/plan.md', () => SIDECAR('notes/plan.md'), 'va');
    expect(read(a, 'notes/plan.md.review.yaml')).toBe(SIDECAR('notes/plan.md'));
    expect(await manager.readReviewSidecar('notes/plan.md', 'va')).toBe(SIDECAR('notes/plan.md'));
    await manager.changeReviewSidecar('notes/plan.md', () => null, 'va');
    expect(exists(a, 'notes/plan.md.review.yaml')).toBe(false);
  });

  it('hides sidecars from the file tree and the Markdown listing', async () => {
    const { manager, a } = setup();
    put(a, 'plan.md');
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    put(a, 'other.yaml');
    expect((await manager.listFiles('va')).map((e) => e.name)).toEqual(['other.yaml', 'plan.md']);
    expect(await manager.listMarkdownFiles('va')).toEqual(['plan.md']);
  });

  it('carries the sidecar along on a rename and points its document field at the new name', async () => {
    const { manager, a } = setup();
    put(a, 'plan.md');
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    await manager.renameEntry('plan.md', 'projects/launch.md', 'va');
    expect(exists(a, 'plan.md.review.yaml')).toBe(false);
    const moved = read(a, 'projects/launch.md.review.yaml');
    expect(moved).toContain('document: projects/launch.md');
    expect(moved).toContain('x_other_tool: kept');
  });

  it('retargets the sidecars inside a renamed folder', async () => {
    const { manager, a } = setup();
    put(a, 'drafts/plan.md');
    put(a, 'drafts/plan.md.review.yaml', SIDECAR('drafts/plan.md'));
    await manager.renameEntry('drafts', 'final', 'va');
    expect(read(a, 'final/plan.md.review.yaml')).toContain('document: final/plan.md');
  });

  it('carries the sidecar across vaults and on a copy', async () => {
    const { manager, a, b } = setup();
    put(a, 'plan.md');
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    const copy = await manager.copyEntry('plan.md', '', 'va', 'va');
    expect(read(a, `${copy}.review.yaml`)).toContain(`document: ${copy}`);
    await manager.renameEntry('plan.md', 'plan.md', 'va', 'vb');
    expect(exists(a, 'plan.md.review.yaml')).toBe(false);
    expect(read(b, 'plan.md.review.yaml')).toContain('document: plan.md');
  });

  it('deletes the sidecar with its note', async () => {
    const { manager, a } = setup();
    put(a, 'plan.md');
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    await manager.deleteEntry('plan.md', 'va', { trash: false });
    expect(exists(a, 'plan.md.review.yaml')).toBe(false);
  });

  it.each(['flow.drawio', 'flow.drawio.svg', 'flow.puml'])('the comments of the diagram %s follow a rename, a copy, another vault and a delete', async (name) => {
    const { manager, a, b } = setup();
    put(a, name);
    put(a, `${name}.review.yaml`, SIDECAR(name));
    await manager.renameEntry(name, `img/${name}`, 'va');
    expect(read(a, `img/${name}.review.yaml`)).toContain(`document: img/${name}`);
    const copy = await manager.copyEntry(`img/${name}`, '', 'va', 'va');
    expect(read(a, `${copy}.review.yaml`)).toContain('id: c1');
    await manager.renameEntry(`img/${name}`, name, 'va', 'vb');
    expect(exists(a, `img/${name}.review.yaml`)).toBe(false);
    expect(exists(b, `${name}.review.yaml`)).toBe(true);
    await manager.deleteEntry(name, 'vb', { trash: false });
    expect(exists(b, `${name}.review.yaml`)).toBe(false);
  });

  it('comments that lie under the new name already are set aside where Files shows them, never mixed with those of the note that comes', async () => {
    const { manager, a } = setup();
    put(a, 'plan.md');
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    put(a, 'old.md.review.yaml', SIDECAR('old.md').replace('Hm.', 'Orphan.'));
    await manager.renameEntry('plan.md', 'old.md', 'va');
    expect(read(a, 'old.md.review.yaml')).toContain('Hm.');
    expect(read(a, 'old.md.review.yaml')).not.toContain('Orphan.');
    expect(read(a, 'old.md.review-orphan.yaml')).toContain('Orphan.');
    expect((await manager.listFiles('va')).map((entry) => entry.name).sort()).toEqual(['old.md', 'old.md.review-orphan.yaml']);
  });

  it('a new note under the name of an orphan comment file starts without its threads', async () => {
    const { manager, a } = setup();
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    await manager.createFile('plan.md', 'va');
    expect(exists(a, 'plan.md.review.yaml')).toBe(false);
    expect(read(a, 'plan.md.review-orphan.yaml')).toContain('Hm.');
  });

  it('comments that cannot follow a moved note stay whole, are told, and show in Files', async () => {
    const { manager, a } = setup();
    const left = vi.fn();
    manager.setCommentsLeft(left);
    // Held by another program, and no UTF-8 text: it can neither be moved nor read into the new place.
    heldFiles.add('plan.md.review.yaml');
    put(a, 'plan.md');
    fs.writeFileSync(path.join(a, 'plan.md.review.yaml'), Buffer.concat([Buffer.from(SIDECAR('plan.md')), Buffer.from('# '), Buffer.from([0xfc, 0x0a])]));
    expect((await manager.listFiles('va')).map((entry) => entry.name)).toEqual(['plan.md']);
    expect(await manager.renameEntry('plan.md', 'next.md', 'va')).toBe('next.md');
    expect(left).toHaveBeenCalledExactlyOnceWith({ kind: 'stayed', vaultId: 'va', path: 'next.md', commentFile: 'plan.md.review.yaml' });
    heldFiles.clear();
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    expect((await manager.listFiles('va')).map((entry) => entry.name).sort()).toEqual(['next.md', 'plan.md.review.yaml']);
    // His way back, as the message and the manual say it: the comment file gets the note's new name.
    await manager.renameEntry('plan.md.review.yaml', 'next.md.review.yaml', 'va');
    expect(await manager.readReviewSidecar('next.md', 'va')).toContain('Hm.');
    expect((await manager.listFiles('va')).map((entry) => entry.name)).toEqual(['next.md']);
  });

  it('a comment file another program holds goes along as text, and the copy it leaves is told', async () => {
    const { manager, a } = setup();
    const left = vi.fn();
    manager.setCommentsLeft(left);
    put(a, 'plan.md');
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    heldFiles.add('plan.md.review.yaml').add('*');
    await manager.renameEntry('plan.md', 'privat/plan.md', 'va');
    expect(read(a, 'privat/plan.md.review.yaml')).toContain('Hm.');
    expect(left).toHaveBeenCalledExactlyOnceWith({ kind: 'copy_left', vaultId: 'va', path: 'privat/plan.md', commentFile: 'plan.md.review.yaml' });
  });

  it('nothing moves while the note is being saved elsewhere, and a note made meanwhile under its old name gets no comment of it', async () => {
    const { a } = setup();
    const locks = new NoteLocks(path.join(tmp, 'locks'));
    const manager = new VaultManager(undefined, undefined, undefined, locks);
    put(a, 'plan.md', 'old');
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    let release = (): void => undefined;
    const saving = locks.forFile(path.join(a, 'plan.md'), () => new Promise<void>((resolve) => (release = resolve)));
    await vi.waitFor(() => expect(fs.readdirSync(path.join(tmp, 'locks'))).toHaveLength(1));
    const moving = manager.renameEntry('plan.md', 'next.md', 'va');
    release();
    await Promise.all([saving, moving, manager.writeFile('plan.md', 'new', 'va')]);
    expect(read(a, 'next.md.review.yaml')).toContain('Hm.');
    expect(exists(a, 'plan.md.review.yaml')).toBe(false);
  });

  it.each([
    ['a save without a base time', (m: VaultManager) => m.writeFile('plan.md', 'new', 'va')],
    ['a binary file', (m: VaultManager) => m.writeBinaryFile('plan.md', new Uint8Array([1]), 'va')],
    ['a new note', (m: VaultManager) => m.createFile('plan.md', 'va')],
  ])('%s that makes the file starts without the comments of an earlier one; held ones are told and stop nothing', async (_what, make) => {
    const { manager, a } = setup();
    const left = vi.fn();
    manager.setCommentsLeft(left);
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    await make(manager);
    expect(read(a, 'plan.md.review-orphan.yaml')).toContain('Hm.');
    expect([exists(a, 'plan.md'), exists(a, 'plan.md.review.yaml'), left.mock.calls]).toEqual([true, false, []]);
    fs.rmSync(path.join(a, 'plan.md'));
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    heldFiles.add('plan.md.review.yaml');
    await make(manager);
    expect(exists(a, 'plan.md')).toBe(true);
    expect(left).toHaveBeenCalledExactlyOnceWith({ kind: 'not_set_aside', vaultId: 'va', path: 'plan.md', commentFile: 'plan.md.review.yaml' });
  });

  it('the save of an open note whose file vanished keeps its comments', async () => {
    const { manager, a } = setup();
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    await manager.writeGuarded('plan.md', 'typed', 'va', { baseModifiedMs: 5 });
    expect(exists(a, 'plan.md.review.yaml')).toBe(true);
  });

  it('comments that cannot be deleted with their note are told', async () => {
    const { manager, a } = setup();
    const left = vi.fn();
    manager.setCommentsLeft(left);
    put(a, 'plan.md');
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    heldFiles.add('*');
    await manager.deleteEntry('plan.md', 'va', { trash: false });
    expect(exists(a, 'plan.md')).toBe(false);
    expect(left).toHaveBeenCalledExactlyOnceWith({ kind: 'not_removed', vaultId: 'va', path: 'plan.md', commentFile: 'plan.md.review.yaml' });
  });

  it('comments that cannot be copied along are told', async () => {
    const { manager, a } = setup();
    const left = vi.fn();
    manager.setCommentsLeft(left);
    put(a, 'plan.md');
    // Held: the target of the copy is a folder of that name.
    put(a, 'plan.md.review.yaml', SIDECAR('plan.md'));
    put(a, 'plan copy.md.review.yaml/x', 'x');
    heldFiles.add('plan copy.md.review.yaml');
    const copy = await manager.copyEntry('plan.md', '', 'va', 'va');
    expect(left).toHaveBeenCalledExactlyOnceWith({ kind: 'not_copied', vaultId: 'va', path: copy, commentFile: 'plan.md.review.yaml' });
  });

  it('leaves a sidecar of another MRSF major version untouched on a rename', async () => {
    const { manager, a } = setup();
    const foreign = SIDECAR('plan.md').replace('"1.0"', '"2.0"');
    put(a, 'plan.md');
    put(a, 'plan.md.review.yaml', foreign);
    await manager.renameEntry('plan.md', 'next.md', 'va');
    expect(read(a, 'next.md.review.yaml')).toBe(foreign);
  });
});
