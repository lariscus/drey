import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { UnreadableFile } from '../unreadable-files';
import { PluginConfigStore, type ConfigIo } from './plugin-config-store';

/**
 * The plugin config store's contract, against a scripted IO seam: the
 * CI failure of 2026-10-17 (drawio "PNG on request" e2e) came from the
 * old read-modify-write racing itself — a read that started while a
 * write was pending re-cached the stale disk state over the newer
 * value, and the setting was gone. Rounds are serialized per plugin id
 * now, and a set publishes to the cache before it touches the disk.
 */

interface PendingRead {
  readonly path: string;
  resolve: (text: string) => void;
}

/** IO fake whose reads stay pending until the test releases them. */
function deferredIo(files: Map<string, string>): {
  io: ConfigIo;
  pendingReads: PendingRead[];
  writes: string[];
  releaseAll(): void;
} {
  const pendingReads: PendingRead[] = [];
  const writes: string[] = [];
  const io: ConfigIo = {
    readFile: async (file) => {
      const existing = files.get(file);
      if (existing !== undefined) {
        return existing;
      }
      return new Promise<string>((resolve) => {
        pendingReads.push({ path: file, resolve: (text) => {
          files.set(file, text);
          resolve(text);
        } });
      });
    },
    writeFile: async (file, text) => {
      writes.push(file);
      files.set(file, text);
    },
    mkdir: async () => undefined,
    rename: async (from, to) => {
      const text = files.get(from);
      if (text !== undefined) {
        files.set(to, text);
        files.delete(from);
      }
    },
    copy: async (from, to) => void files.set(to, files.get(from) ?? ''),
  };
  return { io, pendingReads, writes, releaseAll: () => {
    for (const pending of [...pendingReads].reverse()) {
      pending.resolve(files.get(pending.path) ?? '{}');
    }
    pendingReads.length = 0;
  } };
}

const configOf = (values: Record<string, unknown>): string => JSON.stringify(values, null, 2);

/** Lets every pending microtask (a round's start, its readFile call) settle. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('PluginConfigStore', () => {
  it('a read racing a cold-store set still sees the set value afterwards', async () => {
    const files = new Map<string, string>();
    const { io, pendingReads, releaseAll } = deferredIo(files);
    const store = new PluginConfigStore('/root', io);

    // The get goes out first (cold cache, its disk read pending), the
    // set lands while it waits. The queue serializes them; the set's
    // newer value must survive the racing read.
    const getP = store.get<string>('drawio', 'newDiagramFormat');
    await settle(); // let the get's round claim the queue and start its read
    const setP = store.set('drawio', 'newDiagramFormat', 'png');
    await settle();
    expect(pendingReads.length).toBe(1); // only the get's read is in flight
    releaseAll();

    await Promise.all([setP, getP]);
    await expect(store.get<string>('drawio', 'newDiagramFormat')).resolves.toBe('png');
  });

  it('a set is write-through: the next get never re-reads the disk', async () => {
    const files = new Map<string, string>();
    const { io, releaseAll } = deferredIo(files);
    const store = new PluginConfigStore('/root', io);

    const setP = store.set('drawio', 'format', 'png');
    await settle();
    releaseAll(); // the set's initial cold read
    await setP;

    await expect(store.get<string>('drawio', 'format')).resolves.toBe('png');
    // The tmp file was renamed away — only the config file itself remains.
    expect([...files.keys()].filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('two sets to one plugin serialize; both keys land on disk', async () => {
    const files = new Map<string, string>();
    const { io, releaseAll } = deferredIo(files);
    const store = new PluginConfigStore('/root', io);

    const first = store.set('tickets', 'vaultId', 'v1');
    const second = store.set('tickets', 'gitPath', 'git');
    await settle();
    releaseAll();
    await Promise.all([first, second]);

    const stored = JSON.parse(files.get(path.join('/root', 'tickets', 'config.json')) ?? '{}') as Record<string, unknown>;
    expect(stored['vaultId']).toBe('v1');
    expect(stored['gitPath']).toBe('git');
  });

  it('two Dreys on the same data keep each other\'s keys', async () => {
    const file = path.join('/root', 'terminal', 'config.json');
    const { io } = deferredIo(new Map([[file, '{}']]));
    const [one, two] = [new PluginConfigStore('/root', io), new PluginConfigStore('/root', io)];
    await two.get('terminal', 'font');
    await one.set('terminal', 'shell', 'pwsh');
    await two.set('terminal', 'font', 'mono');
    expect(JSON.parse(await io.readFile(file))).toEqual({ shell: 'pwsh', font: 'mono' });
  });

  it('a corrupt config never blocks the plugin; the next set heals it', async () => {
    const files = new Map<string, string>([[path.join('/root', 'old', 'config.json'), '{not json']]);
    const { io, releaseAll } = deferredIo(files);
    const store = new PluginConfigStore('/root', io);

    await expect(store.get<string>('old', 'anything')).resolves.toBeUndefined();
    const setP = store.set('old', 'repaired', true);
    await settle(); // the set looks at the file again
    releaseAll();
    await setP;
    const stored = JSON.parse(files.get(path.join('/root', 'old', 'config.json')) ?? '{}') as Record<string, unknown>;
    expect(stored['repaired']).toBe(true);
  });
});

describe('PluginConfigStore with a file it cannot use', () => {
  const file = path.join('/root', 'tickets', 'config.json');

  function rig(text: string) {
    const files = new Map<string, string>([[file, text]]);
    const { io } = deferredIo(files);
    const held = { read: false, move: false, copy: false };
    const guard = (on: boolean): void => {
      if (on) {
        throw Object.assign(new Error('access denied'), { code: 'EIO' });
      }
    };
    const told: UnreadableFile[] = [];
    const store = new PluginConfigStore(
      '/root',
      {
        ...io,
        readFile: async (name) => (guard(held.read), io.readFile(name)),
        rename: async (from, to) => (guard(held.move && from === file), io.rename(from, to)),
        copy: async (from, to) => (guard(held.copy), io.copy(from, to)),
      },
      (problem) => told.push(problem),
    );
    const copies = (): string[] => [...files.keys()].filter((name) => name.startsWith(`${file}.`));
    return { files, held, told, store, copies };
  }

  it('keeps a damaged file as a copy before a save writes a new one, and tells the owner', async () => {
    const { files, told, store, copies } = rig('{"vaultId":"v1", cut');
    await store.set('tickets', 'gitPath', 'git');
    expect(JSON.parse(files.get(file)!)).toEqual({ gitPath: 'git' });
    expect(copies().map((name) => files.get(name))).toEqual(['{"vaultId":"v1", cut']);
    expect(told).toMatchObject([{ filePath: file, backupPath: copies()[0], leftInPlace: false }]);
  });

  it('refuses to save over a damaged file it can neither move nor copy', async () => {
    const { files, held, store } = rig('{cut');
    Object.assign(held, { move: true, copy: true });
    await expect(store.set('tickets', 'gitPath', 'git')).rejects.toThrow('access denied');
    expect(files.get(file)).toBe('{cut');
  });

  it('never saves over a file it cannot read, and reads it once it can', async () => {
    const { files, held, told, store } = rig(configOf({ vaultId: 'v1' }));
    held.read = true;
    await expect(store.get('tickets', 'vaultId')).resolves.toBeUndefined();
    await expect(store.set('tickets', 'gitPath', 'git')).rejects.toThrow('cannot be read right now');
    expect(files.get(file)).toBe(configOf({ vaultId: 'v1' }));
    expect(told[0]).toMatchObject({ filePath: file, backupPath: null, leftInPlace: true });

    held.read = false;
    await expect(store.get('tickets', 'vaultId')).resolves.toBe('v1');
  });

  it('refuses to save over a value the plugin asked for and never got, until it has read it', async () => {
    const { files, held, store } = rig(configOf({ list: ['a', 'b'] }));
    held.read = true;
    const list = (await store.get<string[]>('tickets', 'list')) ?? [];
    held.read = false;
    await expect(store.set('tickets', 'list', [...list, 'c'])).rejects.toThrow('read it again');
    await expect(store.set('tickets', 'list', [...list, 'c', 'd'])).rejects.toThrow('read it again');
    expect(files.get(file)).toBe(configOf({ list: ['a', 'b'] }));

    const again = (await store.get<string[]>('tickets', 'list')) ?? [];
    await store.set('tickets', 'list', [...again, 'c']);
    expect(JSON.parse(files.get(file)!)).toEqual({ list: ['a', 'b', 'c'] });
  });

  it('saves a key the file does not hold, and every later value: the empty answer was right', async () => {
    const { files, held, store } = rig(configOf({ other: 1 }));
    held.read = true;
    await store.get('tickets', 'list');
    held.read = false;
    await store.set('tickets', 'list', ['a']);
    await store.set('tickets', 'list', ['a', 'b']);
    expect(JSON.parse(files.get(file)!)).toEqual({ other: 1, list: ['a', 'b'] });
  });

  it('a read of the window does not free the main side, which still holds the empty answer', async () => {
    const { files, held, store } = rig(configOf({ list: ['a'] }));
    held.read = true;
    await store.get('tickets', 'list');
    held.read = false;
    await expect(store.get('tickets', 'list', 'window 1')).resolves.toEqual(['a']);
    await expect(store.set('tickets', 'list', [])).rejects.toThrow('read it again');
    await store.set('tickets', 'list', ['a', 'b'], 'window 1');
    expect(JSON.parse(files.get(file)!)).toEqual({ list: ['a', 'b'] });
  });

  it('copies the file before the first save after a read that failed: another key may rest on the empty answer', async () => {
    const { files, held, store, copies } = rig(configOf({ list: ['a', 'b'] }));
    held.read = true;
    await store.get<string[]>('tickets', 'list');
    held.read = false;
    await store.set('tickets', 'count', 0);
    await store.set('tickets', 'other', 1);
    expect(copies().map((name) => files.get(name))).toEqual([configOf({ list: ['a', 'b'] })]);
  });

  it('a file held for a moment never reaches the plugin', async () => {
    const { io } = deferredIo(new Map([[file, configOf({ list: ['a'] })]]));
    let holds = 2;
    const readFile = async (name: string): Promise<string> => {
      if (holds-- > 0) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      }
      return io.readFile(name);
    };
    const told: UnreadableFile[] = [];
    const store = new PluginConfigStore('/root', { ...io, readFile }, (problem) => told.push(problem));
    await expect(store.get('tickets', 'list')).resolves.toEqual(['a']);
    expect(told).toEqual([]);
  });
});
