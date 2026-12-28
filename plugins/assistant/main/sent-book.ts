/**
 * The messages that came from a page outside Drey (ADR-0215), by the key the page gave each: a page that lost the line
 * sends one again, maybe after Drey started anew, and it must not run twice. Kept over a restart.
 */
import type { MainPluginContext } from '../../../shared/plugin-api';

const KEY = 'sent';
/** A page tries the same message again within minutes; older ones only fill the file. */
const KEPT = 100;

/** Where the message stands: its chat, which turn it is there and the time over it; null: it was in no chat yet. */
export type SentPlace = { readonly chat: string; readonly at: string; readonly turn: number } | null;

type Row = readonly [key: string, chat: string | null, at: string | null, turn: number | null];

const isRow = (value: unknown): value is Row => Array.isArray(value) && typeof value[0] === 'string' && (value[1] === null || typeof value[1] === 'string') && (value[2] === null || typeof value[2] === 'string') && (value[3] === null || typeof value[3] === 'number');

export class SentBook {
  private read: Promise<Map<string, SentPlace>> | null = null;

  constructor(private readonly config: Pick<MainPluginContext['config'], 'get' | 'set'>) {}

  /** Undefined: Drey never took it. */
  async placeOf(key: string): Promise<SentPlace | undefined> {
    return (await this.rows()).get(key);
  }

  /** Rejects where the file did not take it. */
  async set(key: string, place: SentPlace): Promise<void> {
    const rows = await this.rows();
    rows.delete(key);
    rows.set(key, place);
    [...rows.keys()].slice(0, -KEPT).forEach((old) => rows.delete(old));
    await this.write(rows);
  }

  async drop(key: string): Promise<void> {
    const rows = await this.rows();
    rows.delete(key);
    await this.write(rows);
  }

  private write(rows: ReadonlyMap<string, SentPlace>): Promise<void> {
    return this.config.set(KEY, [...rows].map(([key, place]): Row => [key, place?.chat ?? null, place?.at ?? null, place?.turn ?? null]));
  }

  private rows(): Promise<Map<string, SentPlace>> {
    return (this.read ??= this.config.get<unknown>(KEY).then((kept) => new Map((Array.isArray(kept) ? kept.filter(isRow) : []).map(([key, chat, at, turn]) => [key, chat === null || at === null || turn === null ? null : { chat, at, turn }]))));
  }
}
