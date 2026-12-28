/**
 * The guides (SDK 1.243, ADR-0175): what the base and the plugins let a model read about themselves. The list is in
 * the order the prompt keeps: the base's guides as they were registered, then the plugins' by id, so that two starts
 * of Drey send the same text. A reading makes the text anew; one that throws, hangs or answers with no text is an
 * `Error:` line for the model and a line in the log for the user.
 */
import { GUIDE_ID, GUIDE_LIST_ID, whenLine } from '../../shared/guides';
import { cutWithBlocks } from '../../shared/llm';
import type { GuideEntry, PluginGuide } from '../../shared/plugin-api';
import { raceSignal } from '../../shared/vault-tools';

/** Longest text of one reading: about 3,000 tokens. */
export const GUIDE_TEXT_MAX_CHARS = 12_000;

/** A guide is put together from settings and an index in memory; one that takes longer hangs. */
export const GUIDE_LIMIT_MS = 5_000;

/** The owner of Drey's own guides, which stand first in the list. */
const BASE = null;

interface Entry {
  readonly owner: string | null;
  readonly guide: PluginGuide;
  /** The line of the list, checked when the guide was registered. */
  readonly when: string;
}

/** One reading: the call's arguments and what it reaches. */
export interface GuideReading {
  readonly argsJson: string;
  readonly vaultIds: readonly string[];
  readonly signal?: AbortSignal;
}

export class GuideRegistry {
  private readonly entries: Entry[] = [];

  constructor(
    private readonly log: (message: string) => void,
    private readonly limitMs: number = GUIDE_LIMIT_MS,
    /** Whether the profile of the running turn may use what a plugin adds. */
    private readonly mayUse: (pluginId: string) => boolean = () => true,
  ) {}

  /** A guide of Drey's own. */
  registerBase(guide: PluginGuide): void {
    this.add(BASE, guide);
  }

  /** `ctx.guides.register`; the returned function takes the guide off the list. */
  register(pluginId: string, guide: PluginGuide): () => void {
    return this.add(pluginId, guide);
  }

  /** The guides now, in the order of the prompt. */
  list(): readonly GuideEntry[] {
    const base = this.entries.filter(({ owner }) => owner === BASE);
    const plugins = this.entries.filter(({ owner }) => owner !== BASE && this.mayUse(owner)).sort((a, b) => (a.guide.id < b.guide.id ? -1 : 1));
    return [...base, ...plugins].map(({ guide, when }) => ({ id: guide.id, when }));
  }

  /** Runs one call of `guide_read`. Rejects only when the caller cancelled. */
  async read({ argsJson, vaultIds, signal }: GuideReading): Promise<string> {
    const asked = argumentsOf(argsJson);
    if (asked === null) {
      return `Error: guide_read takes a JSON object with the id of a guide. The guides:\n${this.all()}`;
    }
    if (asked.id === GUIDE_LIST_ID) {
      return `The guides:\n${this.all()}`;
    }
    const entry = this.entries.find(({ owner, guide }) => guide.id === asked.id && (owner === BASE || this.mayUse(owner)));
    if (entry === undefined) {
      return `Error: there is no guide "${asked.id.slice(0, 40)}". The guides:\n${this.all()}`;
    }
    return this.textOf(entry, { vaultIds, ...(asked.chapter === undefined ? {} : { chapter: asked.chapter }) }, signal);
  }

  private add(owner: string | null, guide: PluginGuide): () => void {
    const { id } = guide;
    const by = owner === BASE ? 'Drey' : `plugin "${owner}"`;
    if (typeof id !== 'string' || !GUIDE_ID.test(id) || id === GUIDE_LIST_ID) {
      this.log(`the guide "${String(id).slice(0, 40)}" of ${by} is not offered: its id has another form than a guide's`);
      return () => undefined;
    }
    const when = typeof guide.when === 'string' ? whenLine(guide.when) : '';
    if (when === '') {
      this.log(`the guide "${id}" of ${by} is not offered: it does not say when to read it`);
      return () => undefined;
    }
    if (this.entries.some((entry) => entry.guide.id === id)) {
      this.log(`the guide "${id}" of ${by} is not offered: there is one with that id already, and it stays`);
      return () => undefined;
    }
    const entry: Entry = { owner, guide, when };
    this.entries.push(entry);
    return () => {
      const at = this.entries.indexOf(entry);
      if (at >= 0) {
        this.entries.splice(at, 1);
      }
    };
  }

  private all(): string {
    return this.list().map(({ id, when }) => `- ${id}: ${when}`).join('\n');
  }

  private async textOf({ guide }: Entry, request: { readonly vaultIds: readonly string[]; readonly chapter?: string }, signal: AbortSignal | undefined): Promise<string> {
    const own = new AbortController();
    const timer = setTimeout(() => own.abort(), this.limitMs);
    const ends = signal === undefined ? own.signal : AbortSignal.any([signal, own.signal]);
    try {
      // In a promise of its own: a guide may throw before it returns one.
      const text: unknown = await raceSignal(new Promise((resolve) => resolve(guide.text({ ...request, signal: ends }))), ends);
      if (typeof text !== 'string' || text.trim() === '') {
        throw new Error('it has no text');
      }
      return capped(text);
    } catch (error) {
      if (signal?.aborted === true) {
        throw error;
      }
      const late = own.signal.aborted;
      this.log(`the guide "${guide.id}" could not be read: ${late ? `no text within ${this.limitMs} ms` : messageOf(error).slice(0, 500)}`);
      return `Error: the guide "${guide.id}" could not be read${late ? ' in time' : ''}. Go on without it, and tell the owner when the answer depends on it.`;
    } finally {
      clearTimeout(timer);
      own.abort();
    }
  }
}

/** The text as the model gets it: past {@link GUIDE_TEXT_MAX_CHARS} its head, a data block in it closed, and a line that says so. */
function capped(text: string): string {
  return text.length <= GUIDE_TEXT_MAX_CHARS ? text : `${cutWithBlocks(text, GUIDE_TEXT_MAX_CHARS)}\n[cut after ${GUIDE_TEXT_MAX_CHARS} of ${text.length} characters]`;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The arguments of one call; null: no JSON object with an id. A chapter written as a number counts. */
function argumentsOf(argsJson: string): { readonly id: string; readonly chapter?: string } | null {
  try {
    const { id, chapter } = JSON.parse(argsJson || '{}') as { id?: unknown; chapter?: unknown };
    if (typeof id !== 'string' || id.trim() === '') {
      return null;
    }
    const part = typeof chapter === 'string' || typeof chapter === 'number' ? String(chapter).trim() : '';
    return { id: id.trim().toLowerCase(), ...(part === '' ? {} : { chapter: part }) };
  } catch {
    return null;
  }
}
