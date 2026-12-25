import type { MemberUse, TreeFacts } from '../../../packages/code-facts/src/facts';
import type { How, Way } from './picture';

/** A component of the code, or a file whose code belongs to none. */
export interface Known {
  readonly id: string;
  readonly name: string;
  readonly file: string;
  readonly kind: 'class' | 'function' | 'other' | 'file';
}

/** A way with how often it is gone. */
export interface FoundWay extends Omit<Way, 'mark'> {
  readonly times: number;
}

export interface FoundLink {
  readonly from: string;
  readonly to: string;
  readonly ways: readonly FoundWay[];
}

type Place = Pick<MemberUse, 'file' | 'line' | 'name'>;

const placeId = ({ file, name }: Place): string => (name === null ? file : `${file}::${name}`);
const spot = ({ file, line }: Place, member: string, through: string): string => `${file}:${line}|${member}|${through}`;
const nameIn = (id: string): string => id.slice(id.lastIndexOf('::') + 2);

/** The facts of a commit, by component: who reaches whom, and how. */
export class CodeMap {
  private readonly known = new Map<string, Known>();
  private readonly byName = new Map<string, string[]>();
  private readonly byFile = new Map<string, string[]>();
  private readonly links = new Map<string, { readonly from: string; readonly to: string; readonly ways: Map<string, FoundWay> }>();
  private readonly of = new Map<string, string[]>();
  private readonly callers = new Map<string, number>();

  constructor(private readonly facts: TreeFacts) {
    for (const [id, { kind }] of Object.entries(facts.declarations)) {
      const at = id.lastIndexOf('::');
      const one: Known = { id, file: id.slice(0, at), name: id.slice(at + 2), kind: kind === 'class' || kind === 'function' ? kind : 'other' };
      this.known.set(id, one);
      this.byName.set(one.name, [...(this.byName.get(one.name) ?? []), id]);
      this.byFile.set(one.file, [...(this.byFile.get(one.file) ?? []), id]);
    }
    this.takeCalls();
    this.takeChannels();
    for (const [key, { from, to }] of this.links) {
      this.of.set(from, [...(this.of.get(from) ?? []), key]);
      this.of.set(to, [...(this.of.get(to) ?? []), key]);
      this.callers.set(to, (this.callers.get(to) ?? 0) + 1);
    }
  }

  /** The facts know it: an exported name, or a file that has a part in a connection. */
  has(id: string): boolean {
    return this.known.has(id) || this.of.has(id);
  }

  get(id: string): Known {
    return this.known.get(id) ?? { id, file: id, name: id.slice(id.lastIndexOf('/') + 1), kind: 'file' };
  }

  /** The components of a name; `place` is a file or a folder where the name alone could mean several. */
  named(name: string, place = ''): readonly string[] {
    const all = this.byName.get(name) ?? [];
    return place === '' ? all : all.filter((id) => `${this.get(id).file}/`.startsWith(`${place.replace(/\/$/, '')}/`));
  }

  /** The components whose name or file has these letters, the closest first. */
  search(letters: string, most: number): readonly Known[] {
    const wanted = letters.toLowerCase();
    const rank = ({ name, kind }: Known): number => (name.toLowerCase() === wanted ? 0 : name.toLowerCase().startsWith(wanted) ? 1 : 2) * 10 + (kind === 'class' ? 0 : kind === 'function' ? 1 : 2);
    return [...this.known.values()].filter(({ name }) => name.toLowerCase().includes(wanted)).sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length || a.id.localeCompare(b.id)).slice(0, most);
  }

  linksOf(id: string): readonly FoundLink[] {
    return (this.of.get(id) ?? []).map((key) => this.links.get(key)!).map(({ from, to, ways }) => ({ from, to, ways: [...ways.values()] }));
  }

  /** How many components reach this one: a helper everybody uses says little about one of them. */
  callersOf(id: string): number {
    return this.callers.get(id) ?? 0;
  }

  /** The files that use the name although no call from them was found. */
  usersOf(id: string): readonly string[] {
    const calling = new Set(this.linksOf(id).filter(({ to }) => to === id).map(({ from }) => this.get(from).file));
    return (this.facts.users[id] ?? []).filter((file) => !calling.has(file)).map((file) => {
      const own = this.byFile.get(file) ?? [];
      return own.length === 1 ? own[0]! : file;
    });
  }

  channelEnds(channel: string): readonly string[] {
    const ends = Object.hasOwn(this.facts.channels.named, channel) ? this.facts.channels.named[channel]! : [];
    return [...new Set(ends.map(placeId))];
  }

  private add(from: string, to: string, way: Omit<FoundWay, 'times'>): void {
    if (from === to) {
      return;
    }
    const key = `${from}>${to}`;
    const link = this.links.get(key) ?? { from, to, ways: new Map<string, FoundWay>() };
    const id = `${way.how}|${way.name}|${way.via ?? ''}`;
    link.ways.set(id, { ...way, times: (link.ways.get(id)?.times ?? 0) + 1 });
    this.links.set(key, link);
  }

  /**
   * A call that goes to an interface stands in the facts for the interface and for each class behind it. One line is
   * enough: to the class when there is only one, else to the interface, as nobody knows which one is meant.
   */
  private takeCalls(): void {
    const behind = new Map<string, Set<string>>();
    const uses = Object.entries(this.facts.calls).flatMap(([to, members]) => Object.entries(members).flatMap(([member, places]) => places.map((place) => ({ to, member, place }))));
    for (const { to, member, place } of uses) {
      if (place.through !== undefined) {
        const key = spot(place, member, place.through);
        behind.set(key, (behind.get(key) ?? new Set()).add(to));
      }
    }
    for (const { to, member, place } of uses) {
      const own = behind.get(spot(place, member, place.through ?? to))?.size ?? 0;
      const isWanted = place.through === undefined ? own !== 1 : own === 1;
      if (isWanted) {
        const how: How = place.how === 'named' ? 'hands_on' : member === '()' ? 'calls' : member === 'constructor()' ? 'creates' : 'member';
        this.add(placeId(place), to, { name: member.endsWith('()') ? '' : member.replace(/^\?/, ''), how, via: place.through?.includes('::') === true ? nameIn(place.through) : null });
      }
    }
  }

  private takeChannels(): void {
    for (const [name, ends] of Object.entries(this.facts.channels.named)) {
      for (const from of ends.filter(({ does }) => does === 'asks' || does === 'tells')) {
        for (const to of ends.filter(({ does }) => does === (from.does === 'asks' ? 'answers' : 'hears'))) {
          this.add(placeId(from), placeId(to), { name, how: 'channel', via: null });
        }
      }
    }
  }
}
