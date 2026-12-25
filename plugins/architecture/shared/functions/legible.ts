import { overlap, runsThrough } from './curves';
import { withNumber } from './labels';
import type { Layout } from './lanes';

type Drawn = Pick<Layout, 'boxes' | 'titles' | 'lines'>;

/** What nobody can read in a picture because something else lies on it. */
export function hiddenIn({ boxes, titles, lines }: Drawn): readonly string[] {
  const labels = lines.filter(({ label }) => label.w > 0).map(({ route, label }) => ({ id: route.id, rect: withNumber(label, route.numbered === true) }));
  const others = [...boxes];
  return [
    ...labels.flatMap(({ id, rect }) => others.filter(([, box]) => overlap(rect, box) > 0).map(([name]) => `the label ${id} lies on ${name}`)),
    ...labels.flatMap(({ id, rect }) => titles.filter((title) => overlap(rect, title) > 0).map(() => `the label ${id} lies on a title`)),
    ...labels.flatMap(({ id, rect }, at) => labels.slice(at + 1).filter((other) => overlap(rect, other.rect) > 0).map((other) => `the labels ${id} and ${other.id} lie on each other`)),
    ...lines.flatMap(({ route, curve }) => others.filter(([name, box]) => name !== route.from && name !== route.to && runsThrough(curve, box)).map(([name]) => `the line ${route.id} runs behind ${name}`)),
    ...lines.flatMap(({ route, curve }) => titles.filter((title) => runsThrough(curve, title, 2)).map(() => `the line ${route.id} crosses a title`)),
  ];
}

/** Lines that pass under the label of another one: with many of them nobody can follow a line. */
export const crossedLabels = ({ lines }: Drawn): readonly string[] =>
  lines.flatMap(({ route, curve }) => lines.filter((other) => other.route !== route && other.label.w > 0 && runsThrough(curve, other.label, 1)).map((other) => `${route.id} under ${other.route.id}`));
