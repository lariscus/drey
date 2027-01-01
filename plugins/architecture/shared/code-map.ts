import { keyOfPlace, type ChannelEnd, type MemberRef, type MemberUse, type TreeFacts } from '../../../packages/code-facts/src/facts';
import { PartMap } from '../../../packages/code-facts/src/part-map';
import { foldText } from '../../../shared/section-search/fold';
import { folderOf, type How, type Way } from './picture';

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
  /** Of a channel: the members that answer in it. */
  readonly answers?: readonly string[];
  /** A call that is one half of a channel, which is there as a way of its own. */
  readonly isHalf?: boolean;
}

export interface FoundLink {
  readonly from: string;
  readonly to: string;
  readonly ways: readonly FoundWay[];
}

type Place = Pick<MemberUse, 'file' | 'home' | 'line' | 'name'>;

const placeId = (place: Place): string => keyOfPlace(place) ?? place.file;
const spot = ({ file, line }: Place, member: string, through: string): string => `${file}:${line}|${member}|${through}`;
const call = (file: string, line: number, to: string, member: string): string => `${file}:${line}|${to}|${member}`;
const nameIn = (id: string): string => id.slice(id.lastIndexOf('::') + 2);

/** The facts of a commit, by component: who reaches whom, and how. */
export class CodeMap {
  private readonly known = new Map<string, Known>();
  private readonly byName = new Map<string, string[]>();
  private readonly byFile = new Map<string, string[]>();
  private readonly links = new Map<string, { readonly from: string; readonly to: string; readonly ways: Map<string, FoundWay> }>();
  private readonly of = new Map<string, string[]>();
  private readonly callers = new Map<string, number>();
  private readonly parts: PartMap;

  constructor(private readonly facts: TreeFacts) {
    this.parts = PartMap.orNone(facts.documents.parts);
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

  /** Where a file is shown: in its part, as the project's own file names it, else in its folder. */
  placeOf(file: string): string {
    return this.parts.nameOf(file) ?? folderOf(file);
  }

  /** What to call a component: by its part where several files export its name and the part tells them apart. */
  labelOf(id: string): string {
    const { name, file } = this.get(id);
    const part = this.parts.nameOf(file);
    const others = this.named(name).filter((other) => other !== id);
    return part === null || others.length === 0 || others.some((other) => this.parts.nameOf(this.get(other).file) === part) ? name : part;
  }

  /** The components of a name; `place` is a file or a folder where the name alone could mean several, `.` the top of the project. */
  named(name: string, place = ''): readonly string[] {
    const all = this.byName.get(name) ?? [];
    if (place === '.') {
      return all.filter((id) => !this.get(id).file.includes('/'));
    }
    return place === '' ? all : all.filter((id) => `${this.get(id).file}/`.startsWith(`${place.replace(/\/$/, '')}/`));
  }

  /** The components whose name on screen or in the code has these letters, the closest first. */
  search(letters: string, most: number): readonly Known[] {
    const wanted = foldText(letters);
    const rank = ({ name, kind }: Known): number => (foldText(name) === wanted ? 0 : foldText(name).startsWith(wanted) ? 1 : 2) * 10 + (kind === 'class' ? 0 : kind === 'function' ? 1 : 2);
    return [...this.known.values()].filter(({ id, name }) => foldText(name).includes(wanted) || foldText(this.labelOf(id)).includes(wanted)).sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length || a.id.localeCompare(b.id)).slice(0, most);
  }

  linksOf(id: string): readonly FoundLink[] {
    return (this.of.get(id) ?? []).map((key) => this.links.get(key)!).map(({ from, to, ways }) => ({ from, to, ways: [...ways.values()] }));
  }

  /** How many components reach this one: a helper everybody uses says little about one of them. */
  callersOf(id: string): number {
    return this.callers.get(id) ?? 0;
  }

  /** Who calls or hands on a member of a component, `null` for any; also a place that speaks to an interface and may mean another class. */
  callsOf(id: string, member: string | null): readonly { readonly from: string; readonly member: string; readonly may: boolean }[] {
    const all = [...Object.entries(this.facts.calls[id] ?? {}), ...Object.entries(this.facts.hiddenCalls[id] ?? {})];
    return all
      .map(([name, uses]) => ({ name: name.endsWith('()') ? '' : name.replace(/^\?/, ''), uses }))
      .filter(({ name }) => member === null || name === member)
      .flatMap(({ name, uses }) => uses.map((use) => ({ from: placeId(use), member: name, may: use.oneOf !== undefined })))
      .filter(({ from }) => from !== id);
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
    return [...new Set(ends.flatMap((end) => [...this.behind(end)]))];
  }

  /**
   * Who takes part in a channel: not the script that puts an object on `window` but who calls that object, and not the
   * function that registers an answer but who gives it. Where the code does not say so, the place of the end itself.
   */
  private behind({ servedBy, answeredBy = [], ...end }: ChannelEnd): ReadonlySet<string> {
    const users = servedBy === undefined ? [] : (this.facts.calls[servedBy.key]?.[servedBy.member] ?? []);
    const found = [...users.map(placeId), ...answeredBy.map(({ key }) => key)];
    return new Set(found.length === 0 ? [placeId(end)] : found);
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
    const halves = this.halvesOfChannels();
    const uses = Object.entries(this.facts.calls).flatMap(([to, members]) => Object.entries(members).flatMap(([member, places]) => places.map((place) => ({ to, member, place }))));
    for (const { to, member, place } of uses) {
      if (place.through !== undefined) {
        const key = spot(place, place.handedAs ?? member, place.through);
        behind.set(key, (behind.get(key) ?? new Set()).add(to));
      }
    }
    for (const { to, member, place } of uses) {
      const own = behind.get(spot(place, place.handedAs ?? member, place.through ?? to))?.size ?? 0;
      const isWanted = place.through === undefined ? own !== 1 : own === 1;
      if (isWanted) {
        const how: How = place.how === 'named' ? 'hands_on' : member === '()' ? 'calls' : member === 'constructor()' ? 'creates' : 'member';
        const isHalf = halves.has(call(place.file, place.line, to, member));
        this.add(placeId(place), to, { name: member.endsWith('()') ? '' : member.replace(/^\?/, ''), how, via: place.through?.includes('::') === true ? nameIn(place.through) : null, isHalf });
      }
    }
  }

  /** The calls a channel is made of: of the object on `window`, and of who answers by the function that registers it. */
  private halvesOfChannels(): ReadonlySet<string> {
    const usesOf = ({ key, member }: MemberRef): readonly MemberUse[] => this.facts.calls[key]?.[member] ?? [];
    const halves = Object.values(this.facts.channels.named).flat().flatMap(({ file, line, servedBy, answeredBy = [] }) => [
      ...(servedBy === undefined ? [] : usesOf(servedBy).map((use) => call(use.file, use.line, servedBy.key, servedBy.member))),
      ...answeredBy.flatMap((to) => {
        const [next] = usesOf(to).filter((use) => use.file === file && use.line >= line).sort((a, b) => a.line - b.line);
        return next === undefined ? [] : [call(file, next.line, to.key, to.member)];
      }),
    ]);
    return new Set(halves);
  }

  private takeChannels(): void {
    for (const [name, ends] of Object.entries(this.facts.channels.named)) {
      for (const from of ends.filter(({ does }) => does === 'asks' || does === 'tells')) {
        for (const to of ends.filter(({ does }) => does === (from.does === 'asks' ? 'answers' : 'hears'))) {
          const answers = (to.answeredBy ?? []).map(({ member }) => member);
          this.behind(from).forEach((asks) => this.behind(to).forEach((answer) => this.add(asks, answer, { name, how: 'channel', via: null, answers })));
        }
      }
    }
  }
}
