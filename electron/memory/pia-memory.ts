import { createHash } from 'node:crypto';
import { olderOf, searchItems } from '../../packages/workspace/src/memory/memory-match';
import { MemoryRefused, type MemoryItem } from '../../packages/workspace/src/memory/stores/memory-store';
import { ProjectMemory } from '../../packages/workspace/src/memory/stores/project-memory';
import type { MemoryChange, MemoryDone, MemoryKeep, MemoryLine, MemoryOlder, MemoryReader, MemoryReply, MemoryStanding, PluginMemory } from '../../shared/plugin-api/memory';
import { PRIVATE_MARK, type MemoryPlace, type MemoryPlaces, type MemoryProject } from './memory-places';

/** Every call of the model carries these again, so the start of a chat stays short; a search finds the rest. */
const OWNER_CHARS = 3000;
const TITLES_SHOWN = 25;
/** Of a search only the best ones count as used. */
const COUNTED = 5;

export interface PiaMemoryDeps {
  readonly places: MemoryPlaces;
  /** Something was kept or left. */
  readonly changed: () => void;
  readonly log: (message: string) => void;
}

/** The id of a private line says that it is one, so it is never that of the same sentence kept open. */
const lineOf = (place: MemoryPlace, item: MemoryItem): MemoryLine => ({ ...item, id: `${place.mark}${item.id}`, private: place.private, ...(place.vaultId === undefined ? {} : { vaultId: place.vaultId }) });
/** The id in the place itself; null: the line is of another place. */
const ownId = (place: MemoryPlace, id: string): string | null => (id.startsWith(PRIVATE_MARK) === (place.mark !== '') ? id.slice(place.mark.length) : null);
const sealOf = ({ title, text }: MemoryItem): string => createHash('sha256').update(JSON.stringify([title, text])).digest('hex').slice(0, 12);
const may = (place: MemoryPlace, { mayReadPrivate }: MemoryReader): boolean => !place.closed && (mayReadPrivate || !place.private);

class NoPlace extends Error {}

interface Found {
  readonly place: MemoryPlace;
  readonly item: MemoryItem;
  readonly line: MemoryLine;
}

/** Pia's memory as a chat uses it (ADR-0208). Both compartments, the private part of each only for who may read it. */
export class PiaMemory implements PluginMemory {
  constructor(private readonly deps: PiaMemoryDeps) {}

  async standing(reader: MemoryReader): Promise<MemoryStanding | null> {
    const project = this.deps.places.project(reader.project);
    const places = this.deps.places.of(project).filter((place) => may(place, reader));
    if (!places.some(({ about }) => about === 'owner')) {
      return null;
    }
    const [open, hidden] = await Promise.all([this.listed(places.filter((place) => !place.private)), this.listed(places.filter((place) => place.private))]);
    const lines = open.filter(({ about }) => about === 'owner').map(({ text }) => text);
    const owner = within(lines, OWNER_CHARS);
    const titles = open.filter(({ about }) => about === 'project').map(({ title }) => title);
    const readable = project !== null && project.right !== 'closed';
    return {
      owner,
      ownerMore: lines.length - owner.length,
      project: readable && project.right === 'open' ? { name: project.name, titles: titles.slice(0, TITLES_SHOWN), more: Math.max(0, titles.length - TITLES_SHOWN) } : null,
      private: hidden.length,
    };
  }

  async search(query: string, reader: MemoryReader): Promise<readonly MemoryLine[]> {
    const places = this.readable(reader);
    const found = searchItems(await this.listed(places), query);
    if (query.trim() !== '') {
      await this.count(places, found.slice(0, COUNTED));
    }
    return found;
  }

  async older(sentence: string, named: string, reader: MemoryReader): Promise<MemoryOlder> {
    const { replaced, near } = olderOf(await this.listed(this.readable(reader)), sentence, named);
    return { replaced, near: near.filter((line) => !line.private) };
  }

  keep(line: MemoryKeep, reader: MemoryReader): Promise<MemoryReply> {
    return this.done(async () => {
      const project = this.deps.places.project(reader.project);
      const places = this.deps.places.of(project).filter((place) => may(place, reader));
      const old = line.replaces === undefined ? null : await this.find(places, line.replaces);
      const beside = line.beside === undefined ? null : await this.find(places, line.beside);
      const about = old?.item.about ?? line.about;
      // The one place where a line takes over the mark of the line it was written because of.
      const hidden = line.private || old?.place.private === true || beside?.place.private === true;
      const place = placeFor(places, about, hidden, project);
      const { item, already } = await place.store.keep(line.text, line.words);
      const kept = lineOf(place, item);
      const left = old === null || old.line.id === kept.id ? null : lineOf(old.place, await old.place.store.remove(old.item.id, 'replaced', old.place.folder === place.folder ? item.id : undefined));
      return {
        change: { ...(project === null ? {} : { project: project.id }), ...(already ? {} : { kept: kept.id, seal: sealOf(item) }), ...(left === null ? {} : { left: left.id }) },
        line: kept,
        ...(left === null ? {} : { old: left }),
        already: already && left === null,
      };
    });
  }

  forget(id: string, reader: MemoryReader): Promise<MemoryReply> {
    return this.done(async () => {
      const project = this.deps.places.project(reader.project);
      const found = await this.find(this.readable(reader), id);
      if (found === null) {
        throw new MemoryRefused('gone', `nothing with the id "${id}" is there`);
      }
      const left = lineOf(found.place, await found.place.store.remove(found.item.id, 'deleted'));
      return { change: { ...(project === null ? {} : { project: project.id }), left: left.id }, old: left, already: false };
    });
  }

  /** Nothing is done when one of its lines was changed since. The old line comes back first: whatever breaks in between, nothing he said is lost. */
  undo(change: MemoryChange, reader: MemoryReader): Promise<MemoryReply> {
    return this.done(async () => {
      const places = this.readable({ ...reader, project: change.project ?? null });
      const left = change.left === undefined ? null : await this.leftIn(places, change.left);
      const kept = change.kept === undefined ? null : await this.find(places, change.kept);
      const same = kept === null ? change.kept === undefined : change.seal === undefined || change.seal === sealOf(kept.item);
      if (!same || (left === null && (kept === null || change.left !== undefined))) {
        throw new MemoryRefused('gone', 'the line was changed since');
      }
      const old = left === null ? null : lineOf(left.place, await left.place.store.restore(left.item.id));
      if (kept !== null) {
        await kept.place.store.remove(kept.item.id, 'undone');
      }
      return { change, ...(old === null ? {} : { line: old }), already: false };
    });
  }

  private readable(reader: MemoryReader): readonly MemoryPlace[] {
    return this.deps.places.of(this.deps.places.project(reader.project)).filter((place) => may(place, reader));
  }

  /** A line among those that left; null too when it stands again. */
  private async leftIn(places: readonly MemoryPlace[], id: string): Promise<Found | null> {
    const left = await this.found(places, id, (store) => store.removed());
    return left === null || (await this.find([left.place], id)) !== null ? null : left;
  }

  private find(places: readonly MemoryPlace[], id: string): Promise<Found | null> {
    return this.found(places, id, (store) => store.list());
  }

  private async found(places: readonly MemoryPlace[], id: string, items: (store: MemoryPlace['store']) => Promise<readonly MemoryItem[]>): Promise<Found | null> {
    for (const place of places) {
      const own = ownId(place, id);
      const item = own === null ? undefined : (await items(place.store)).find((one) => one.id === own);
      if (item !== undefined) {
        return { place, item, line: lineOf(place, item) };
      }
    }
    return null;
  }

  /** What stands in the places. One that cannot be read is left out and told in the log: a chat goes on without it. */
  private async listed(places: readonly MemoryPlace[]): Promise<readonly MemoryLine[]> {
    const lists = await Promise.all(
      places.map(async (place) => {
        try {
          return (await place.store.list()).map((item) => lineOf(place, item));
        } catch (error) {
          this.deps.log(`[memory] ${place.folder}: ${String(error)}`);
          return [];
        }
      }),
    );
    return lists.flat();
  }

  private async count(places: readonly MemoryPlace[], found: readonly MemoryLine[]): Promise<void> {
    for (const place of places) {
      const { store, folder } = place;
      const ids = found.flatMap(({ id }) => ownId(place, id) ?? []);
      if (store instanceof ProjectMemory && ids.length > 0) {
        await store.used(ids).catch((error: unknown) => this.deps.log(`[memory] ${folder}: ${String(error)}`));
      }
    }
  }

  private async done(work: () => Promise<MemoryDone>): Promise<MemoryReply> {
    try {
      const done = await work();
      this.deps.changed();
      return { ok: true, ...done };
    } catch (error) {
      const why = error instanceof MemoryRefused ? error.why : error instanceof NoPlace ? 'no-place' : 'unreadable';
      return { ok: false, why, error: error instanceof Error ? error.message : String(error) };
    }
  }
}

/** The lines that fit, whole ones only. */
function within(lines: readonly string[], chars: number): readonly string[] {
  let size = 0;
  const end = lines.findIndex((line) => (size += line.length) > chars);
  return end < 0 ? lines : lines.slice(0, end);
}

/** Where a new line goes: a private one to the private part, an open one to a private project's own folder when there is no other. */
function placeFor(places: readonly MemoryPlace[], about: MemoryLine['about'], hidden: boolean, project: MemoryProject | null): MemoryPlace {
  const own = places.filter((place) => place.about === about);
  const place = own.find((one) => one.private === hidden) ?? (hidden ? undefined : own[0]);
  if (place === undefined) {
    throw new NoPlace(
      about === 'owner'
        ? 'there is no place for the memory: it comes with the first workspace'
        : project === null
          ? 'no project is open, only the notes'
          : `this model may not read the main folder of ${project.name}, where its memory lies; the workspace's access settings open it`,
    );
  }
  return place;
}
