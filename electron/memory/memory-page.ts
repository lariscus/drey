import { MemoryRefused, type MemoryItem, type MemoryStore } from '../../packages/workspace/src/memory/stores/memory-store';
import type { MemoryPageLine, MemoryPagePart, MemoryPageRef, MemoryPageReply } from '../../shared/ipc/memory';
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
  ) {}

  async list(): Promise<readonly MemoryPagePart[]> {
    const project = this.places.project();
    const read = await Promise.all(this.places.of(project).map(readOf));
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

  private async done(ref: MemoryPageRef, work: (store: MemoryStore) => Promise<MemoryItem>): Promise<MemoryPageReply> {
    const place = this.places.of(this.places.project()).find((one) => one.about === ref.about && one.private === ref.private);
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

async function readOf(place: MemoryPlace): Promise<Read> {
  const shown = (items: readonly MemoryItem[]): readonly MemoryPageLine[] => items.map((item) => ({ ...item, private: place.private }));
  try {
    return { place, lines: shown(await place.store.list()), removed: shown(await place.store.removed()) };
  } catch (error) {
    return { place, lines: [], removed: [], problem: error instanceof Error ? error.message : String(error) };
  }
}
