import { keyOfPlace, type ChannelEnd, type CodePlace, type MemberUse, type TreeFacts } from '../../../../packages/code-facts/src/facts';
import type { Caller, Connection, Reach } from '../../shared/functions/function-picture';

/** `save` of `?save`, `constructor` of `constructor()`: the name of a member as a person writes it. */
export const plain = (member: string): string => member.replace(/^\?/, '').replace(/\(\)$/, '');

/** The name a component's key ends with. */
export const nameIn = (key: string): string => key.slice(key.lastIndexOf('::') + 2);
const fileIn = (key: string): string => key.slice(0, key.lastIndexOf('::'));

/** Somebody at one side of a channel. */
interface Side {
  readonly name: string;
  readonly at: CodePlace;
}

/** A place at one side of a channel; `oneOf` as in `MemberUse`. */
type SidePlace = CodePlace & Pick<MemberUse, 'oneOf'>;

/** Who answers, by which member. */
interface Answering {
  readonly to: string;
  readonly key: string;
  readonly raw: string;
  readonly oneOf: number;
}

/** A connection as the facts alone have it. */
export type FoundConnection = Omit<Connection, 'sentence' | 'over' | 'back' | 'docLine'>;

type Draft = Omit<FoundConnection, 'calls'> & { readonly calls: Caller[] };

/** The member a place stands in; a function is a member of its own name, and code outside of every member has none. */
export const memberOf = ({ name, member, inside }: CodePlace): string => (member === '()' ? (name ?? '') : plain(member ?? inside ?? ''));

/** The entry of a name out of the code, which can be `constructor`: every object has one of those from birth. */
export const ownIn = <T>(entries: Readonly<Record<string, T>> | undefined, name: string): T | undefined => (entries !== undefined && Object.hasOwn(entries, name) ? entries[name] : undefined);

/** The components a picture asks about. */
export interface Wanted {
  /** By the name in the picture: the key in the facts. */
  readonly keys: ReadonlyMap<string, string>;
  /** Of the name that stands for everybody who listens: the folder they lie in. */
  readonly listeners: { readonly name: string; readonly folder: string } | null;
}

/** Finds in the facts every connection between some components, with each place that calls. */
export class Connections {
  private readonly found = new Map<string, Draft>();
  private readonly nameOf: ReadonlyMap<string, string>;
  /** By file: the component of the picture that is the only one there. What the file keeps to itself belongs to it. */
  private readonly aloneIn = new Map<string, string>();

  constructor(
    private readonly facts: TreeFacts,
    private readonly wanted: Wanted,
  ) {
    this.nameOf = new Map([...wanted.keys].map(([name, key]) => [key, name]));
    const count = new Map<string, number>();
    Object.entries(facts.declarations).filter(([, { kind }]) => kind === 'class' || kind === 'function').forEach(([key]) => count.set(fileIn(key), (count.get(fileIn(key)) ?? 0) + 1));
    [...wanted.keys].filter(([, key]) => count.get(fileIn(key)) === 1).forEach(([name, key]) => this.aloneIn.set(fileIn(key), name));
  }

  find(): readonly FoundConnection[] {
    this.takeCalls();
    this.takeChannels();
    this.takeListening();
    return [...this.found.values()].map((one) => ({ ...one, calls: [...one.calls].sort((a, b) => a.oneOf - b.oneOf || a.at.line - b.at.line) }));
  }

  /** Where one component hands on, without calling it, a member of the other or what asks over a channel. */
  handedOn(from: string, to: string, name: string): MemberUse | undefined {
    const key = this.wanted.keys.get(to);
    const members = key === undefined ? [] : Object.entries(this.facts.calls[key] ?? {}).filter(([member]) => this.memberName(key, member) === name);
    const uses = [...members.flatMap(([, own]) => own), ...(ownIn(this.facts.channels.named, name) ?? []).flatMap((end) => this.usersOf(end))];
    return uses.find((use) => use.how === 'named' && this.ownerOf(use) === from);
  }

  /** The two sides of a channel as the picture names them; null = there is no such channel. */
  sidesOf(channel: string): { readonly asks: readonly Side[]; readonly answers: readonly Side[] } | null {
    if (!Object.hasOwn(this.facts.channels.named, channel)) {
      return null;
    }
    const ends = this.facts.channels.named[channel]!;
    const named = (place: CodePlace): Side => ({ name: this.ownerOf(place) ?? place.name ?? place.inside ?? place.file, at: place });
    return {
      asks: ends.filter(({ does }) => does === 'asks' || does === 'tells').flatMap((end) => this.placesOf(end)).map(named),
      answers: ends.filter(({ does }) => does === 'answers' || does === 'hears').flatMap((end) => this.placesOf(end)).map(named),
    };
  }

  private takeCalls(): void {
    for (const [to, key] of this.wanted.keys) {
      // A hidden member is drawn only where it is the one for sure: a lock runs whatever task it is given.
      const hidden = Object.entries(this.facts.hiddenCalls[key] ?? {}).map(([member, uses]) => [member, uses.filter(({ oneOf }) => oneOf === undefined)] as const);
      for (const [member, uses] of [...Object.entries(this.facts.calls[key] ?? {}), ...hidden]) {
        for (const use of uses.filter(({ how }) => how === 'call')) {
          const from = this.ownerOf(use);
          const own = this.memberName(key, member);
          const reach: Reach = use.handedAs !== undefined ? 'handed_in' : use.through !== undefined ? 'interface' : 'direct';
          if (from !== null && from !== to) {
            this.add({ from, to, label: plain(use.handedAs ?? own), member: own, reach, via: use.through === undefined ? '' : nameIn(use.through), key, raw: member }, use, use.oneOf);
          }
        }
      }
    }
  }

  private takeChannels(): void {
    for (const [channel, ends] of Object.entries(this.facts.channels.named)) {
      for (const first of ends.filter(({ does }) => does === 'asks' || does === 'tells')) {
        for (const second of ends.filter(({ does }) => does === (first.does === 'asks' ? 'answers' : 'hears'))) {
          this.placesOf(first).forEach((place) => this.answerersOf(second).forEach((answering) => this.takeChannel(channel, first.does === 'asks' ? 'ipc' : 'ipc_tells', place, answering)));
        }
      }
    }
  }

  private takeChannel(channel: string, reach: Reach, place: SidePlace, { to, key, raw, oneOf }: Answering): void {
    const from = this.ownerOf(place);
    if (from !== null && from !== to) {
      this.add({ from, to, label: channel, member: plain(raw), reach, via: '', key, raw }, place, Math.max(oneOf, place.oneOf ?? 1));
    }
  }

  /** The components of the picture that answer or hear, each by the member that does. */
  private answerersOf(end: ChannelEnd): readonly Answering[] {
    if (end.answeredBy !== undefined) {
      return end.answeredBy.flatMap(({ key, member }) => {
        const to = this.nameOf.get(key);
        return to === undefined ? [] : [{ to, key, raw: member, oneOf: this.countAt(end, key, member) }];
      });
    }
    return this.placesOf(end).flatMap((place) => {
      const to = this.ownerOf(place);
      return to === null ? [] : [{ to, key: this.wanted.keys.get(to)!, raw: place.member ?? place.inside ?? '', oneOf: place.oneOf ?? 1 }];
    });
  }

  /** So many can be meant where a channel is answered by calling this member. */
  private countAt({ file, line }: ChannelEnd, key: string, member: string): number {
    const [next] = (ownIn(this.facts.calls[key], member) ?? []).filter((use) => use.file === file && use.line >= line).sort((a, b) => a.line - b.line);
    return next?.oneOf ?? 1;
  }

  private usersOf({ servedBy }: ChannelEnd): readonly MemberUse[] {
    return servedBy === undefined ? [] : (ownIn(this.facts.calls[servedBy.key], servedBy.member) ?? []);
  }

  /** Not the script that puts an object on `window`, but whoever calls that object; to name its member asks nothing yet. */
  private placesOf(end: ChannelEnd): readonly SidePlace[] {
    const users = this.usersOf(end);
    return users.length === 0 ? [end] : users.filter(({ how }) => how === 'call');
  }

  private takeListening(): void {
    const { listeners } = this.wanted;
    for (const { key, member, by, places } of listeners === null ? [] : this.facts.listening) {
      const from = this.nameOf.get(key);
      if (from !== undefined && places.some(({ file }) => file.startsWith(`${listeners!.folder}/`))) {
        const line = this.facts.places[key]?.members?.[member]?.line ?? 1;
        this.add({ from, to: listeners!.name, label: by, member: '', reach: 'registered', via: '', key, raw: '' }, { file: fileIn(key), line, name: from, member });
      }
    }
  }

  private add({ key, raw, ...one }: Omit<Draft, 'id' | 'calls' | 'target' | 'shape'> & { readonly key: string; readonly raw: string }, place: CodePlace, oneOf = 1): void {
    const id = [one.from, one.to, one.label, one.member].join('|');
    const known = this.found.get(id) ?? { ...one, id, calls: [], target: one.reach === 'registered' ? null : this.targetOf(key, raw), shape: ownIn(this.facts.declarations[key]?.members, raw) ?? '' };
    known.calls.push({ member: memberOf(place), at: { file: place.file, line: place.line }, oneOf });
    this.found.set(id, known);
  }

  private targetOf(key: string, member: string): Connection['target'] {
    const place = this.facts.places[key];
    const own = place?.members?.[member] ?? place?.members?.[plain(member)];
    return place === undefined ? null : { file: own?.file ?? fileIn(key), line: own?.line ?? place.line };
  }

  /** The component of the picture a place belongs to. */
  private ownerOf(place: CodePlace): string | null {
    const key = keyOfPlace(place);
    return (key === null ? this.aloneIn.get(place.file) : this.nameOf.get(key)) ?? null;
  }

  /** A function is called by its own name. */
  private readonly memberName = (key: string, member: string): string => (member === '()' ? nameIn(key) : plain(member));
}
