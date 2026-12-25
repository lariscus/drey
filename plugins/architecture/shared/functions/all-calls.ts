import type { Block, Caller, Connection, FunctionPicture, Place } from './function-picture';

/**
 * One row of *All calls*: the calls between the components of a picture in the order of the source text, from the member
 * the way begins with. That is not always the order in which they happen, and not each happens each time.
 */
export interface CallRow {
  /** `call`: another component is reached. `again`: this was listed before. `cut`: it goes on, but the list ends. */
  readonly kind: 'call' | 'again' | 'cut';
  readonly connection: Connection | null;
  /** The member the call stands in. */
  readonly member: string;
  readonly at: Place;
  /** How many calls this one lies inside of. */
  readonly depth: number;
}

export interface AllCalls {
  /** The component and the member it begins with. */
  readonly start: { readonly block: string; readonly member: string; readonly at: Place };
  readonly rows: readonly CallRow[];
}

/** More rows nobody reads. */
const MOST = 80;

type Next = { readonly line: number; readonly inside: string } | { readonly line: number; readonly connection: Connection; readonly caller: Caller };

/** Follows the calls of a picture. Pure. */
class Walk {
  readonly rows: CallRow[] = [];
  private readonly entered = new Set<string>();
  private readonly listed = new Set<string>();
  private readonly blocks: ReadonlyMap<string, Block>;

  constructor(private readonly picture: Pick<FunctionPicture, 'blocks' | 'connections'>) {
    this.blocks = new Map(picture.blocks.map((block) => [block.name, block]));
  }

  enter(block: string, member: string, depth: number): void {
    const key = `${block}.${member}`;
    if (this.entered.has(key)) {
      return;
    }
    this.entered.add(key);
    for (const next of this.callsOf(block, member)) {
      if ('inside' in next) {
        // Within one component nothing is drawn: it goes on in the other member.
        this.enter(block, next.inside, depth);
      } else {
        this.take(next.connection, next.caller, depth);
      }
    }
  }

  private take(connection: Connection, { member, at }: Caller, depth: number): void {
    const isAgain = this.listed.has(connection.id);
    this.listed.add(connection.id);
    if (this.rows.length >= MOST) {
      if (this.rows.at(-1)?.kind !== 'cut') {
        this.rows.push({ kind: 'cut', connection: null, member, at, depth: 0 });
      }
      return;
    }
    this.rows.push({ kind: isAgain ? 'again' : 'call', connection, member, at, depth });
    if (connection.member !== '') {
      this.enter(connection.to, connection.member, depth + 1);
    }
  }

  private callsOf(block: string, member: string): readonly Next[] {
    const inside = Object.entries(this.blocks.get(block)?.members.find(({ name }) => name === member)?.calls ?? {}).map(([name, line]): Next => ({ line, inside: name }));
    const outside = this.picture.connections.filter(({ from }) => from === block).flatMap((connection) => connection.calls.filter((caller) => caller.member === member).map((caller): Next => ({ line: caller.at.line, connection, caller })));
    return [...inside, ...outside].sort((a, b) => a.line - b.line);
  }
}

/** All calls from the first step of the main way; null when there is no way, or nothing follows from its beginning. */
export function allCallsOf(picture: Pick<FunctionPicture, 'blocks' | 'connections' | 'way'>): AllCalls | null {
  const walk = new Walk(picture);
  const [first] = picture.way.filter(({ at, to }) => at !== null && to !== null);
  if (first === undefined) {
    return null;
  }
  walk.enter(first.from, first.member, 0);
  return walk.rows.length === 0 ? null : { start: { block: first.from, member: first.member, at: first.at! }, rows: walk.rows };
}
