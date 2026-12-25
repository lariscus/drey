import type { EdgeChange } from './change';
import type { TreeFacts } from './facts';

type Name = (file: string) => string;

interface Border {
  readonly part: string;
  readonly from: string;
  readonly to: string;
  runtime: boolean;
  /** A use at run time, else one in types. */
  at: string;
  readonly uses: string[];
}

function bordersOf(facts: TreeFacts, name: Name, part: Name): Map<string, Border> {
  const found = new Map<string, Border>();
  for (const [edge, use] of Object.entries(facts.edges)) {
    const [source = '', target = ''] = edge.split('>');
    const [from, to] = [name(source), name(target)];
    if (from === to) {
      continue;
    }
    const border = found.get(`${from} > ${to}`) ?? { part: part(source), from, to, runtime: false, at: '', uses: [] };
    border.uses.push(`${source} > ${target}`);
    if (border.at === '' || (!border.runtime && use.runtime > 0)) {
      border.at = `${source} > ${target}${use.names.length === 0 ? '' : ` [${use.names.slice(0, 3).join(', ')}]`}`;
    }
    border.runtime ||= use.runtime > 0;
    found.set(`${from} > ${to}`, border);
  }
  return found;
}

/** The borders of one kind that are crossed now and were not, or that were crossed in types only. */
export function newEdges(before: TreeFacts, after: TreeFacts, names: { readonly before: Name; readonly after: Name; readonly part: Name }): EdgeChange[] {
  const old = bordersOf(before, names.before, names.part);
  const others = (to: string): number => [...old.values()].filter((border) => border.to === to && border.runtime).length;
  return [...bordersOf(after, names.after, names.part)].flatMap(([key, border]) => {
    const known = old.get(key);
    return known !== undefined && (known.runtime || !border.runtime) ? [] : [{ ...border, others: others(border.to) }];
  });
}
