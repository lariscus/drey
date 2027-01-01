import type { DeclarationPlace, MemberPlace, TreeFacts } from '../../../../packages/code-facts/src/facts';
import type { CodeMap } from '../../shared/code-map';
import type { Block, BlockStanding, Member, Neighbour } from '../../shared/functions/function-picture';
import type { Shapes } from '../../shared/functions/shapes';
import { nameIn, ownIn, plain } from './connections';

export interface Found {
  readonly key: string | null;
  readonly standing: BlockStanding;
}

type Drawn = Pick<Block, 'standing' | 'kind' | 'at' | 'lines' | 'members' | 'listeners' | 'outside'>;

export const fileIn = (key: string): string => key.slice(0, key.lastIndexOf('::'));

const byName = (a: Neighbour, b: Neighbour): number => (a.name === b.name ? 0 : a.name < b.name ? -1 : 1);

/** Reads what the code says of a component of a picture. */
export class Blocks {
  constructor(
    private readonly facts: TreeFacts,
    private readonly map: CodeMap,
    private readonly shapes: Shapes,
  ) {}

  /** `inside`: the components of the picture. */
  blockOf(name: string, { key, standing }: Found, inside: ReadonlySet<string>): Drawn {
    const place = key === null ? undefined : this.facts.places[key];
    if (key === null || place === undefined) {
      return { standing, kind: 'other', at: null, lines: 0, members: [], listeners: [], outside: { uses: [], usedBy: [] } };
    }
    const { kind } = this.facts.declarations[key]!;
    return {
      standing,
      kind: kind === 'class' || kind === 'function' ? kind : 'other',
      at: { file: fileIn(key), line: place.line },
      lines: place.lines,
      members: this.membersOf(key, place),
      listeners: [],
      outside: this.outsideOf(key, inside),
    };
  }

  private membersOf(key: string, place: DeclarationPlace): readonly Member[] {
    const own = Object.entries(place.members ?? {}).filter(([, { does }]) => does !== undefined);
    const isFunction = this.facts.declarations[key]!.kind === 'function';
    const itself: readonly (readonly [string, MemberPlace])[] = isFunction ? [[nameIn(key), { line: place.line, lines: place.lines, does: 'method', says: place.says ?? '', calls: place.calls ?? {} }]] : [];
    return [...itself, ...own].map(([name, member]) => {
      const shape = member.hidden === true ? '' : this.shapeOf(key, isFunction ? '()' : name);
      return {
        name: plain(name),
        isMethod: member.does === 'method',
        isHidden: member.hidden === true,
        shape,
        ...(member.file === undefined ? {} : { file: member.file }),
        line: member.line,
        lines: member.lines,
        says: member.says ?? '',
        calls: member.calls ?? {},
        ...(member.does === 'method' ? this.shapes.of(shape, fileIn(key)) : { over: [], back: null }),
      };
    });
  }

  shapeOf(key: string, member: string): string {
    const { members } = this.facts.declarations[key]!;
    return ownIn(members, member) ?? ownIn(members, `?${member}`) ?? '';
  }

  private outsideOf(key: string, inside: ReadonlySet<string>): Block['outside'] {
    const links = this.map.linksOf(key);
    const known = (ids: readonly string[]): readonly Neighbour[] =>
      [...new Set(ids)].filter((id) => !inside.has(id)).map((id) => {
        const { name, file } = this.map.get(id);
        return { id, name, at: { file, line: this.facts.places[id]?.line ?? 1 } };
      }).sort(byName);
    return { uses: known(links.filter(({ from }) => from === key).map(({ to }) => to)), usedBy: known(links.filter(({ to }) => to === key).map(({ from }) => from)) };
  }
}
