import { describe, expect, it, vi } from 'vitest';
import { CommentedFileGoneError, CommentFiles, type CommentDisk } from './comment-files';
import { MrsfSidecar } from './mrsf-sidecar';
import { applyOpsTo, openSidecar, sidecarText } from './sidecar-ops';
import type { SidecarOp } from './sidecar-op';

const comment = (id: string) => ({ id, author: 'Pia', timestamp: '2026-12-22T10:00:00Z', text: `By ${id}`, resolved: false });
const add = (id: string): readonly SidecarOp[] => [{ kind: 'add', comment: comment(id) }];
const sidecarOf = (name: string): string => {
  const sidecar = MrsfSidecar.create(name);
  sidecar.add(comment(name));
  return sidecar.toString();
};

function setup(seed: Record<string, string>) {
  const files = new Map(Object.entries(seed));
  const locked: string[] = [];
  const tails = new Map<string, Promise<unknown>>();
  const disk: CommentDisk = {
    exists: async (file) => files.has(file),
    read: async (file) => files.get(file) ?? Promise.reject(new Error('missing')),
    write: async (file, text) => void files.set(file, text),
    move: async (from, to) => {
      const text = files.get(from)!;
      files.delete(from);
      files.set(to, text);
    },
    copy: async (from, to) => void files.set(to, files.get(from)!),
    remove: async (file) => void files.delete(file),
  };
  const lock = {
    forFile: <T>(file: string, task: () => Promise<T>): Promise<T> => {
      locked.push(file);
      const next = (tails.get(file) ?? Promise.resolve()).then(task);
      tails.set(file, next.catch(() => undefined));
      return next;
    },
  };
  return { files, locked, disk, comments: new CommentFiles(disk, lock) };
}
const adding = (id: string) => (now: string | null): string | null => {
  const sidecar = openSidecar(now, 'a.md');
  applyOpsTo(sidecar, add(id));
  return sidecarText(sidecar, now);
};

describe('the comment files of a vault', () => {
  it('two writers at once both find what the other wrote', async () => {
    const { files, comments, locked } = setup({ 'a.md': '' });
    await Promise.all([comments.change('a.md', adding('one')), comments.change('a.md', adding('two'))]);
    expect(files.get('a.md.review.yaml')).toContain('By one');
    expect(files.get('a.md.review.yaml')).toContain('By two');
    expect(locked).toEqual(['a.md', 'a.md']);
  });

  it('makes no comment file for a file that went', async () => {
    const { files, comments } = setup({});
    await expect(comments.change('a.md', adding('one'))).rejects.toBeInstanceOf(CommentedFileGoneError);
    expect(files.size).toBe(0);
  });

  it('takes both locks in one order, whichever way the move goes', async () => {
    const { comments, locked } = setup({ 'a.md.review.yaml': sidecarOf('a.md') });
    await comments.carry({ from: 'a.md', to: 'b.md', toRel: 'b.md' });
    await comments.carry({ from: 'b.md', to: 'a.md', toRel: 'a.md' });
    expect(locked).toEqual(['a.md', 'b.md', 'a.md', 'b.md']);
  });

  it('counts on when an orphan was set aside before', async () => {
    const { files, comments } = setup({ 'a.md.review.yaml': sidecarOf('second'), 'a.md.review-orphan.yaml': sidecarOf('first') });
    const held = vi.fn();
    expect(await comments.creating('a.md', async () => files.set('a.md', '').size, held)).toBe(3);
    expect(held).not.toHaveBeenCalled();
    files.delete('a.md');
    expect([...files.keys()].sort()).toEqual(['a.md.review-orphan-2.yaml', 'a.md.review-orphan.yaml']);
  });

  it('a comment file that is held open goes along as text, and one that cannot be read stays whole', async () => {
    const { files, disk, comments } = setup({ 'a.md.review.yaml': sidecarOf('a.md') });
    disk.move = () => Promise.reject(new Error('held'));
    const remove = disk.remove;
    disk.remove = () => Promise.reject(new Error('held'));
    expect(await comments.carry({ from: 'a.md', to: 'b.md', toRel: 'b.md' })).toBe('copy_left');
    expect(files.get('b.md.review.yaml')).toContain('document: b.md');
    disk.remove = remove;
    disk.read = () => Promise.reject(new Error('held'));
    expect(await comments.carry({ from: 'a.md', to: 'c.md', toRel: 'c.md' })).toBe('stayed');
    expect(files.get('a.md.review.yaml')).toContain('By a.md');
    expect(files.has('c.md.review.yaml')).toBe(false);
  });

  it('a file made under the old name while the note moves away takes none of its comments', async () => {
    const { files, comments } = setup({ 'a.md': 'old', 'a.md.review.yaml': sidecarOf('a.md') });
    let moved = (): void => undefined;
    const move = async (): Promise<void> => {
      files.delete('a.md');
      files.set('b.md', 'old');
      await new Promise<void>((resolve) => (moved = resolve));
    };
    const moving = comments.carry({ from: 'a.md', to: 'b.md', toRel: 'b.md' }, move);
    const made = comments.creating('a.md', async () => void files.set('a.md', 'new'), () => undefined);
    await vi.waitFor(() => expect(files.has('b.md')).toBe(true));
    expect(files.has('a.md')).toBe(false);
    moved();
    expect(await moving).toBe('done');
    await made;
    expect([...files.keys()].sort()).toEqual(['a.md', 'b.md', 'b.md.review.yaml']);
  });

  it('a move that fails rejects, and the comments stay where they are', async () => {
    const { files, comments } = setup({ 'a.md': '', 'a.md.review.yaml': sidecarOf('a.md'), 'b.md.review.yaml': sidecarOf('b.md') });
    await expect(comments.carry({ from: 'a.md', to: 'b.md', toRel: 'b.md' }, () => Promise.reject(new Error('in use')))).rejects.toThrow('in use');
    expect([...files.keys()].sort()).toEqual(['a.md', 'a.md.review.yaml', 'b.md.review.yaml']);
  });

  it('a file is made even when the comments under its name are held, and that is told', async () => {
    const { files, disk, comments } = setup({ 'a.md.review.yaml': sidecarOf('old') });
    disk.move = () => Promise.reject(new Error('held'));
    const held = vi.fn();
    await comments.creating('a.md', async () => void files.set('a.md', ''), held);
    expect(held).toHaveBeenCalledOnce();
    expect([...files.keys()].sort()).toEqual(['a.md', 'a.md.review.yaml']);
  });

  it('the comments of a deleted file go under its lock; those that cannot are answered', async () => {
    const { files, disk, comments, locked } = setup({ 'a.md.review.yaml': sidecarOf('a.md') });
    const remove = disk.remove;
    disk.remove = () => Promise.reject(new Error('held'));
    expect(await comments.forget('a.md')).toBe(false);
    disk.remove = remove;
    expect(await comments.forget('a.md')).toBe(true);
    expect([files.size, locked]).toEqual([0, ['a.md', 'a.md']]);
    files.set('a.md', 'made anew').set('a.md.review.yaml', 'its own');
    await comments.forget('a.md');
    expect(files.size).toBe(2);
  });

  it('a case-only move that fails says so and removes nothing', async () => {
    const { files, disk, comments } = setup({ 'a.md.review.yaml': sidecarOf('a.md') });
    disk.move = () => Promise.reject(new Error('held'));
    expect(await comments.carry({ from: 'a.md', to: 'A.md', toRel: 'A.md' })).toBe('stayed');
    expect(files.get('a.md.review.yaml')).toContain('By a.md');
  });
});
