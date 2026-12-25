import { isId, memberOf, ownerOf, type PlannedChange, type PlannedItem } from '../../../shared/architecture-change';
import type { CodeMap } from './code-map';
import { folderOf, type Component, type Mark } from './picture';

/** A member or a channel a change speaks of; `owner` is the id of the component, empty for a channel. */
export interface MarkedWay {
  readonly owner: string;
  readonly name: string;
  readonly mark: Mark;
}

/** What a picture is about. */
export interface Subject {
  readonly components: readonly Component[];
  readonly marked: readonly MarkedWay[];
  /** Connections a change brings, by the ids of the components. */
  readonly planned: readonly { readonly from: string; readonly to: string; readonly member: string }[];
}

const nowhere = (name: string): string => `?${name}`;

/** One component as it is in the code. */
export function subjectOf(map: CodeMap, id: string): Subject {
  return { components: [inCode(map, id, null)], marked: [], planned: [] };
}

export function inCode(map: CodeMap, id: string, mark: Mark | null): Component {
  const { name, file } = map.get(id);
  return { id, name, label: map.labelOf(id), file, folder: map.placeOf(file), standing: 'code', mark, decides: '', doesNotDecide: '' };
}

/** What a change names, in the order in which it matters. Without a map nobody read the code, and each component says so. */
export function subjectOfChange(map: CodeMap | null, change: PlannedChange): Subject {
  return new ChangeSubject(map, change).read();
}

class ChangeSubject {
  private readonly components = new Map<string, Component>();
  private readonly marked: MarkedWay[] = [];
  /** Where a name leads that the change itself brings. */
  private readonly news = new Map<string, string>();

  constructor(
    private readonly map: CodeMap | null,
    private readonly change: PlannedChange,
  ) {}

  read(): Subject {
    const { newComponents, newMembers, changed, gone, edges } = this.change;
    for (const { name, folder, decides, doesNotDecide } of newComponents) {
      // Once it is built it stands there as what it is.
      const [built] = this.map?.named(name, folder) ?? [];
      const id = built ?? nowhere(name);
      const own = built === undefined ? null : this.map!.get(built).file;
      const place = { id, name, label: name, file: own, folder: own === null ? this.placeOf(folder) : this.map!.placeOf(own), standing: this.standingOf(built) };
      this.news.set(name, id);
      this.components.set(id, { ...place, mark: 'new', decides, doesNotDecide });
    }
    gone.forEach((item) => this.item(item, 'goes'));
    changed.forEach((item) => this.item(item, 'changes'));
    newMembers.forEach((item) => this.item(item, 'new'));
    const planned = edges.flatMap(({ from, fromFile, to, toFile, member }) => this.idsOf(from, fromFile).flatMap((start) => this.idsOf(to, toFile).map((end) => ({ from: start, to: end, member }))));
    // Whoever begins to use something changes; what it uses stays as it is.
    edges.forEach(({ from, fromFile }) => this.idsOf(from, fromFile).forEach((id) => this.put(id, from, 'changes')));
    edges.forEach(({ to, toFile }) => this.idsOf(to, toFile).filter((id) => id.startsWith('?')).forEach((id) => this.put(id, to, null)));
    return { components: [...this.components.values()], marked: this.marked, planned };
  }

  /** A plan can name the file a new component gets. */
  private placeOf(folder: string): string {
    const file = /\.\w+$/.test(folder) ? folder : `${folder}/`;
    return this.map?.placeOf(file) ?? folderOf(file);
  }

  /** Without the code nobody knows whether it is built. */
  private standingOf(built: string | undefined): Component['standing'] {
    return this.map === null ? 'unread' : built === undefined ? 'planned' : 'code';
  }

  private item({ target, file }: PlannedItem, mark: Mark): void {
    const ends = this.map?.channelEnds(target) ?? [];
    if (ends.length > 0) {
      this.marked.push({ owner: '', name: target, mark });
      ends.forEach((id) => this.put(id, id, null));
      return;
    }
    if (isId(target)) {
      return; // a channel or a command nobody found: the report says it
    }
    const [owner, member] = [ownerOf(target), memberOf(target)];
    for (const id of this.idsOf(owner, file)) {
      this.put(id, owner, member === null ? mark : 'changes');
      if (member !== null) {
        this.marked.push({ owner: id, name: member, mark });
      }
    }
  }

  private idsOf(name: string, file = ''): readonly string[] {
    const own = this.news.get(name);
    if (own !== undefined && file === '') {
      return [own];
    }
    const found = this.map?.named(name, file) ?? [];
    return found.length > 0 ? found : [nowhere(name)];
  }

  private put(id: string, name: string, mark: Mark | null): void {
    const had = this.components.get(id);
    if (had !== undefined) {
      this.components.set(id, had.mark === null ? { ...had, mark } : had);
    } else if (id.startsWith('?')) {
      this.components.set(id, { id, name, label: name, file: null, folder: '', standing: this.map === null ? 'unread' : 'not_found', mark, decides: '', doesNotDecide: '' });
    } else {
      this.components.set(id, inCode(this.map!, id, mark));
    }
  }
}
