import { stepsOf, type Block, type Connection, type FunctionPicture, type Member } from './function-picture';
import { shortLabel } from './shown';
import type { Route } from './lines';

/** A component from the inside: some of its members, and the components of the picture at both sides of them. */
export interface Inside {
  readonly shown: readonly Member[];
  readonly others: readonly Member[];
  /** Names of components. */
  readonly callers: readonly string[];
  readonly targets: readonly string[];
  readonly routes: readonly InsideRoute[];
}

export interface InsideRoute extends Route {
  /** What goes between two components here; empty for a call inside. */
  readonly connections: readonly Connection[];
}

/** So many members can be read one above the other. */
const MOST = 6;

export const memberKey = (name: string): string => `member|${name}`;
export const callerKey = (name: string): string => `caller|${name}`;
export const targetKey = (name: string): string => `target|${name}`;

const nameIn = (key: string): string => key.slice(key.indexOf('|') + 1);

/**
 * The members of the way come first and in its order, then those that have to do with another component of the picture.
 * What does not fit is in `others`; `also` is drawn in any case.
 */
export function insideOf(picture: FunctionPicture, { name: block, members }: Pick<Block, 'name' | 'members'>, also: string | null): Inside {
  // The one that names the line in the picture of the function names it here too.
  const places = new Map(picture.pairs.flatMap(({ connections }) => connections).map((id, at) => [id, at]));
  const ranked = [...picture.connections].sort((a, b) => (places.get(a.id) ?? 0) - (places.get(b.id) ?? 0));
  const ins = ranked.filter(({ to }) => to === block);
  const outs = ranked.filter(({ from }) => from === block);
  const way = wayMembers(picture, block);
  const outside = new Set([...ins.map(({ member }) => member), ...outs.flatMap(({ calls }) => calls.map(({ member }) => member))]);
  const rank = ({ name }: Member): number => {
    const at = way.indexOf(name);
    return at >= 0 && outside.has(name) ? at : at >= 0 ? 1_000 + at : outside.has(name) ? 2_000 : 3_000;
  };
  const sorted = [...members].sort((a, b) => rank(a) - rank(b));
  const extra = sorted.slice(MOST).filter(({ name }) => name === also);
  // What is drawn keeps the order of the way, else of the file.
  const order = (member: Member): number => (way.includes(member.name) ? way.indexOf(member.name) : 1_000 + members.indexOf(member));
  const shown = [...sorted.slice(0, MOST).sort((a, b) => order(a) - order(b)), ...extra];
  const names = new Set(shown.map(({ name }) => memberKey(name)));
  const routes = [...between(ins, outs), ...within(shown)].filter(({ from, to }) => [from, to].every((key) => !key.startsWith('member|') || names.has(key)));
  const side = (start: string, end: 'from' | 'to'): readonly string[] => [...new Set(routes.map((route) => route[end]).filter((key) => key.startsWith(start)).map(nameIn))];
  return { shown, others: sorted.slice(MOST).filter((member) => !extra.includes(member)), callers: side('caller|', 'from'), targets: side('target|', 'to'), routes };
}

/** The members of a component the steps come through, in their order. */
function wayMembers(picture: FunctionPicture, block: string): readonly string[] {
  const byId = new Map(picture.connections.map((one) => [one.id, one]));
  const names = stepsOf(picture).flatMap((step) => {
    const reached = step.connection === null ? undefined : byId.get(step.connection);
    return [...(step.from === block ? [step.member] : []), ...(reached?.to === block ? [reached.member] : [])];
  });
  return [...new Set(names)];
}

function between(ins: readonly Connection[], outs: readonly Connection[]): readonly InsideRoute[] {
  const found = new Map<string, { readonly from: string; readonly to: string; readonly connections: Connection[] }>();
  const note = (from: string, to: string, connection: Connection): void => {
    const known = found.get(`${from}>${to}`) ?? { from, to, connections: [] };
    if (!known.connections.includes(connection)) {
      known.connections.push(connection);
    }
    found.set(`${from}>${to}`, known);
  };
  ins.forEach((connection) => note(callerKey(connection.from), memberKey(connection.member), connection));
  outs.forEach((connection) => connection.calls.forEach(({ member }) => note(memberKey(member), targetKey(connection.to), connection)));
  return [...found].map(([id, { from, to, connections }]) => {
    const first = connections[0]!;
    return { id, from, to, text: shortLabel(first), second: first.reach !== 'direct' || connections.length > 1, strong: true, connections };
  });
}

const within = (shown: readonly Member[]): readonly InsideRoute[] =>
  shown.flatMap(({ name, calls }) => Object.keys(calls).filter((called) => called !== name).map((called) => ({ id: `${name}>${called}`, from: memberKey(name), to: memberKey(called), text: '', second: false, strong: true, connections: [] })));
