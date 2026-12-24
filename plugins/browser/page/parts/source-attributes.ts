/**
 * The place in the source that a development tool wrote into the page's attributes. Attributes are part of the page
 * itself, so the isolated world reads them, and no script of the page answers in between.
 */
import { attribute, elementAbove } from './dom.js';
import { hint, nearest, type SourceHint } from './source.js';

/** `src/app.tsx:12:4` in one attribute, or file and line in two. */
const PLACED = ['data-source-loc', 'data-source', 'data-insp-path', 'data-v-inspector', 'data-lov-id'];
const SPLIT: readonly (readonly [string, string])[] = [
  ['data-astro-source-file', 'data-astro-source-loc'],
  ['data-inspector-relative-path', 'data-inspector-line'],
  ['data-source-file', 'data-source-line'],
];

function placeOf(element: Element): SourceHint | null {
  for (const [file, place] of SPLIT) {
    if (attribute(element, file) !== null) {
      const [line, column] = (attribute(element, place) ?? '').split(':');
      return hint('attribute', { file: attribute(element, file), line, column: column ?? attribute(element, 'data-inspector-column') });
    }
  }
  for (const name of PLACED) {
    const parts = /^(.+?):(\d+)(?::(\d+))?(?::.*)?$/.exec(attribute(element, name) ?? '');
    if (parts !== null) {
      return hint('attribute', { file: parts[1], line: parts[2], column: parts[3] });
    }
  }
  // Angular's own, when its compiler is told to write it: `app.html@o:120,l:7,c:2`.
  const angular = /^(.+)@o:\d+,l:(\d+),c:(\d+)$/.exec(attribute(element, 'data-ng-source-location') ?? '');
  return angular === null ? null : hint('attribute', { file: angular[1], line: Number(angular[2]) + 1, column: Number(angular[3]) + 1 });
}

export function sourceInAttributes(element: Element): readonly SourceHint[] {
  const found = nearest(element, elementAbove, placeOf);
  return found === null ? [] : [found];
}
