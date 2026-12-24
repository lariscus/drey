/**
 * What the notifications of the icon's process leave behind for its next run, in one small file: which news were told,
 * and where a notification that still stands leads. Neither a title nor a text is in it: the names of the news are
 * kept as short hashes, and `open` is a word a part gave as a key.
 */
import { createHash } from 'node:crypto';
import { promises as fsp, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { atomicReplace } from '../../packages/workspace/src/atomic-note-write';
import { oneAtATime } from '../../shared/one-at-a-time';
import { isOpenWord, isServicePartId } from '../../shared/service-open';

/** Where a notification leads; without `open` to Drey as it is. */
export interface NoticeTarget {
  readonly part: string;
  readonly open?: string;
}

export interface NoticeRecord {
  /** By part, the hashed ids of what was told, those listed last at the end. A part that is not here was never looked at. */
  readonly told: Map<string, Set<string>>;
  /** By the id of the notification, the oldest first. */
  readonly standing: Map<string, NoticeTarget>;
}

export interface NoticeStore {
  read(): NoticeRecord;
  /** The record changed. */
  save(record: NoticeRecord): void;
}

/** What is kept at most: parts, news of a part, notifications. */
export const RECORD_LIMITS = { parts: 20, told: 300, standing: 50 } as const;

const HASH = /^[0-9a-f]{16}$/;

/** A short name for `words`: always the same, and nobody reads them out of the file. */
export const hashOf = (...words: readonly string[]): string => createHash('sha256').update(JSON.stringify(words)).digest('hex').slice(0, 16);

/** The first entries go until at most `max` are left. */
export function keepLast(entries: Map<string, unknown> | Set<string>, max: number): void {
  for (const key of [...entries.keys()].slice(0, Math.max(0, entries.size - max))) {
    entries.delete(key);
  }
}

const obj = (value: unknown): Readonly<Record<string, unknown>> => (typeof value === 'object' && value !== null ? (value as Readonly<Record<string, unknown>>) : {});
const isHash = (value: unknown): value is string => typeof value === 'string' && HASH.test(value);

/** Takes what is as written here; a broken file is one with nothing in it. */
export function parseRecord(text: string): NoticeRecord {
  let raw: Readonly<Record<string, unknown>>;
  try {
    raw = obj(JSON.parse(text));
  } catch {
    raw = {};
  }
  const told = new Map(Object.entries(obj(raw['told'])).flatMap(([part, ids]) => (isServicePartId(part) && Array.isArray(ids) ? [[part, new Set(ids.filter(isHash))] as const] : [])));
  const standing = new Map(
    Object.entries(obj(raw['standing'])).flatMap(([id, value]) => {
      const { part, open } = obj(value);
      return isHash(id) && isServicePartId(part) ? [[id, { part, ...(isOpenWord(open) ? { open } : {}) }] as const] : [];
    }),
  );
  keepLast(told, RECORD_LIMITS.parts);
  told.forEach((ids) => keepLast(ids, RECORD_LIMITS.told));
  keepLast(standing, RECORD_LIMITS.standing);
  return { told, standing };
}

export function recordText({ told, standing }: NoticeRecord): string {
  return JSON.stringify({ told: Object.fromEntries([...told].map(([part, ids]) => [part, [...ids]])), standing: Object.fromEntries(standing) });
}

export class NoticeFile implements NoticeStore {
  private latest: NoticeRecord | null = null;
  private saved: Promise<void> = Promise.resolve();
  private readonly write = oneAtATime(async () => {
    if (this.latest !== null) {
      await fsp.mkdir(path.dirname(this.file), { recursive: true });
      await atomicReplace(this.file, recordText(this.latest));
    }
  });

  constructor(private readonly file: string) {}

  read(): NoticeRecord {
    try {
      return parseRecord(readFileSync(this.file, 'utf8'));
    } catch {
      return parseRecord('');
    }
  }

  save(record: NoticeRecord): void {
    this.latest = record;
    // A write that fails costs a repeated notification after the next start at worst; the next change writes everything again.
    this.saved = this.write().catch(() => undefined);
  }

  /** Resolves once everything saved so far is written. */
  idle(): Promise<void> {
    return this.saved;
  }
}
