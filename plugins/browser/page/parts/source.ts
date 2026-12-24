/** Reads what the framework of a development build keeps on an element or on the ones around it; the nearest answer of each kind. */

export interface SourceHint {
  readonly from: 'react' | 'angular' | 'vue' | 'svelte' | 'attribute';
  readonly component?: string;
  readonly file?: string;
  readonly line?: number;
  readonly column?: number;
}

type Bag = Readonly<Record<string, unknown>>;

const bag = (value: unknown): Bag => ((typeof value === 'object' && value !== null) || typeof value === 'function' ? (value as Bag) : {});
const said = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value.slice(0, 300) : undefined);
const count = (value: unknown): number | undefined => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : undefined);

export function hint(from: SourceHint['from'], parts: { component?: unknown; file?: unknown; line?: unknown; column?: unknown }): SourceHint | null {
  const component = said(parts.component);
  const file = said(parts.file);
  const line = file === undefined ? undefined : count(parts.line);
  const column = line === undefined ? undefined : count(parts.column);
  return component === undefined && file === undefined
    ? null
    : { from, ...(component === undefined ? {} : { component }), ...(file === undefined ? {} : { file }), ...(line === undefined ? {} : { line }), ...(column === undefined ? {} : { column }) };
}

function fromReact(element: Element): SourceHint | null {
  const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$') || name.startsWith('__reactInternalInstance$'));
  if (key === undefined) {
    return null;
  }
  const fiber = bag(bag(element)[key]);
  const owner = bag(bag(fiber['_debugOwner'])['type']);
  const source = bag(fiber['_debugSource']);
  return hint('react', { component: owner['displayName'] ?? owner['name'], file: source['fileName'], line: source['lineNumber'], column: source['columnNumber'] });
}

function fromVue(element: Element): SourceHint | null {
  const three = bag(bag(bag(element)['__vueParentComponent'])['type']);
  const two = bag(bag(bag(element)['__vue__'])['$options']);
  return hint('vue', { component: three['name'] ?? three['__name'] ?? two['name'], file: three['__file'] ?? two['__file'] });
}

function fromSvelte(element: Element): SourceHint | null {
  const place = bag(bag(bag(element)['__svelte_meta'])['loc']);
  return hint('svelte', { file: place['file'], line: place['line'], column: place['column'] });
}

function fromAngular(element: Element): SourceHint | null {
  const debug = bag(bag(globalThis)['ng']);
  const ask = (name: string): unknown => {
    const read = debug[name];
    return typeof read === 'function' ? (read as (of: Element) => unknown)(element) : null;
  };
  const component = ask('getComponent') ?? ask('getOwningComponent');
  if (typeof component !== 'object' || component === null) {
    return null;
  }
  const type = bag(bag(component)['constructor']);
  const info = bag(bag(type['ɵcmp'])['debugInfo']);
  return hint('angular', { component: info['className'] ?? type['name'], file: info['filePath'], line: info['lineNumber'] });
}

const READERS = [fromSvelte, fromReact, fromVue, fromAngular];
/** So many elements upwards: further away it is no longer about this one. */
const MOST_STEPS = 12;

/** The nearest answer of `read`, from `element` upwards. */
export function nearest(element: Element | null, above: (from: Element) => Element | null, read: (of: Element) => SourceHint | null): SourceHint | null {
  let at = element;
  for (let steps = 0; at !== null && steps < MOST_STEPS; steps += 1, at = above(at)) {
    const found = read(at);
    if (found !== null) {
      return found;
    }
  }
  return null;
}

export const sourceOf = (target: unknown): readonly SourceHint[] =>
  READERS.flatMap((read) => nearest(target instanceof Element ? target : null, (from) => from.parentElement, read) ?? []);
