import { MemoryRefused, type MemoryItem, type MemoryStore } from '../../packages/workspace/src/memory/stores/memory-store';
import type { MemoryPageLine, MemoryPagePart, MemoryPageRef, MemoryPageReply, MemorySettled, MemoryWaiting, MemoryWaitingRef } from '../../shared/ipc/memory';
import type { ProposedMemories } from '../../shared/plugin-api';
import type { MemoryPlace, MemoryPlaces } from './memory-places';

interface Read {
  readonly place: MemoryPlace;
  readonly lines: readonly MemoryPageLine[];
  readonly removed: readonly MemoryPageLine[];
  readonly problem?: string;
}

/** What the settings show and change of the memory: everything, also what no model may have. */
export class MemoryPage {
  constructor(
    private readonly places: MemoryPlaces,
    private readonly changed: () => void,
    /** What waits in a plugin. */
    private readonly proposed: () => ProposedMemories | undefined = () => undefined,
  ) {}

  async list(): Promise<readonly MemoryPagePart[]> {
    const project = this.places.project();
    const read = await Promise.all(this.places.of(project).map((place) => readOf(place, project?.id)));
    return (['owner', 'project'] as const).flatMap((about) => {
      const own = read.filter(({ place }) => place.about === about);
      const problem = own.find((one) => one.problem !== undefined)?.problem;
      return own.length === 0
        ? []
        : [{ about, name: about === 'owner' ? '' : (project?.name ?? ''), folder: own[0]!.place.folder, lines: own.flatMap(({ lines }) => lines), removed: own.flatMap(({ removed }) => removed), ...(problem === undefined ? {} : { problem }) }];
    });
  }

  change(ref: MemoryPageRef, words: { readonly title?: string; readonly text: string }): Promise<MemoryPageReply> {
    return this.done(ref, (store) => store.change(ref.id, words));
  }

  remove(ref: MemoryPageRef): Promise<MemoryPageReply> {
    return this.done(ref, (store) => store.remove(ref.id, 'deleted'));
  }

  restore(ref: MemoryPageRef): Promise<MemoryPageReply> {
    return this.done(ref, (store) => store.restore(ref.id));
  }

  /** What is not decided yet, the plugin's lines first. What cannot be read asks nothing: the page itself says why. */
  async waiting(): Promise<readonly MemoryWaiting[]> {
    const lines = (await this.proposed()?.list().catch(() => [])) ?? [];
    const project = this.places.project();
    const corrections = await Promise.all(this.places.of(project).map((place) => correctionsOf(place, project?.id).catch(() => [])));
    return [...lines.map(({ id, text, from, date }) => ({ kind: 'proposed' as const, id, private: false, title: text, text: '', from, date })), ...corrections.flat()];
  }

  async settle({ kind, id, private: hidden, project }: MemoryWaitingRef, keep: boolean): Promise<MemorySettled> {
    if (kind === 'proposed') {
      const reason = (await this.proposed()?.settle(id, keep)) ?? null;
      return reason === null ? { ok: true } : { ok: false, why: 'other', reason };
    }
    return this.done({ about: 'project', private: hidden, id, project }, async (store) => store.settle?.(id, keep ? 'replace' : 'drop'));
  }

  private async done(ref: MemoryPageRef, work: (store: MemoryStore) => Promise<unknown>): Promise<MemoryPageReply> {
    const place = this.places.of(this.places.project(ref.about === 'project' ? (ref.project ?? null) : null)).find((one) => one.about === ref.about && one.private === ref.private);
    if (place === undefined) {
      return { ok: false, why: 'gone' };
    }
    try {
      await work(place.store);
      this.changed();
      return { ok: true };
    } catch (error) {
      return { ok: false, why: error instanceof MemoryRefused ? error.why : 'unreadable' };
    }
  }
}

async function correctionsOf({ store, private: hidden }: MemoryPlace, project: string | undefined): Promise<readonly MemoryWaiting[]> {
  const found = (await store.corrections?.()) ?? [];
  const items = found.length === 0 ? [] : await store.list();
  return found.flatMap(({ entry, old }) =>
    items.filter(({ id }) => id === entry.id).map(({ id, title, text, date }) => ({ kind: 'correction' as const, id, private: hidden, project, title, text: text === title ? '' : text, replaces: old.title, date })),
  );
}

async function readOf(place: MemoryPlace, project: string | undefined): Promise<Read> {
  const shown = (items: readonly MemoryItem[]): readonly MemoryPageLine[] => items.map((item) => ({ ...item, private: place.private, ...(place.about === 'project' ? { project } : {}) }));
  try {
    const waiting = new Set(((await place.store.corrections?.()) ?? []).map(({ entry }) => entry.id)); // asked about, not among the lines yet
    return { place, lines: shown((await place.store.list()).filter(({ id }) => !waiting.has(id))), removed: shown(await place.store.removed()) };
  } catch (error) {
    return { place, lines: [], removed: [], problem: error instanceof Error ? error.message : String(error) };
  }
}
