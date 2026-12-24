import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** The disk side of the cache; `null` keeps it in memory only (tests, a read-only profile). */
export interface PlantUmlCacheStore {
  read(key: string): Promise<string | null>;
  write(key: string, svg: string): Promise<void>;
}

/**
 * Rendered diagrams by content key (req-654c): a Java start costs a second or
 * more, so a diagram drawn once is never drawn again for the same source and
 * jar. A small in-memory LRU in front of one SVG file per key on disk, so a
 * restart does not re-render every note's diagrams either.
 */
export class PlantUmlCache {
  private readonly memory = new Map<string, string>();

  constructor(
    private readonly store: PlantUmlCacheStore | null,
    private readonly memoryLimit = 200,
  ) {}

  async get(key: string): Promise<string | null> {
    const hit = this.memory.get(key);
    if (hit !== undefined) {
      this.memory.delete(key);
      this.memory.set(key, hit);
      return hit;
    }
    const stored = (await this.store?.read(key).catch(() => null)) ?? null;
    if (stored !== null) {
      this.remember(key, stored);
    }
    return stored;
  }

  async set(key: string, svg: string): Promise<void> {
    this.remember(key, svg);
    // A cache that cannot write is still a cache for this session.
    await this.store?.write(key, svg).catch(() => undefined);
  }

  private remember(key: string, svg: string): void {
    this.memory.delete(key);
    this.memory.set(key, svg);
    while (this.memory.size > this.memoryLimit) {
      const oldest = this.memory.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.memory.delete(oldest);
    }
  }
}

/**
 * One `<key>.svg` per diagram in `dir`. Past `fileLimit` files the oldest
 * are removed after a write, so the folder stays bounded.
 */
export class PlantUmlDiskStore implements PlantUmlCacheStore {
  private writes = 0;

  constructor(
    private readonly dir: string,
    private readonly fileLimit = 500,
  ) {}

  async read(key: string): Promise<string | null> {
    try {
      return await fs.readFile(this.file(key), 'utf8');
    } catch {
      return null;
    }
  }

  async write(key: string, svg: string): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(key), svg, 'utf8');
    this.writes++;
    if (this.writes % 25 === 1) {
      await this.prune();
    }
  }

  private file(key: string): string {
    return path.join(this.dir, `${key.replace(/[^0-9a-f]/gi, '')}.svg`);
  }

  private async prune(): Promise<void> {
    const names = (await fs.readdir(this.dir)).filter((n) => n.endsWith('.svg'));
    if (names.length <= this.fileLimit) {
      return;
    }
    const dated = await Promise.all(
      names.map(async (name) => ({ name, mtime: (await fs.stat(path.join(this.dir, name))).mtimeMs })),
    );
    dated.sort((a, b) => a.mtime - b.mtime);
    for (const { name } of dated.slice(0, dated.length - this.fileLimit)) {
      await fs.rm(path.join(this.dir, name), { force: true });
    }
  }
}
