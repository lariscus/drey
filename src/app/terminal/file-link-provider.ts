import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm';
import type { TerminalFileLink } from '../../../shared/plugin-api/renderer';
import { filePlaces, type FilePlace } from '../../../shared/terminal/file-links';
import { hitOf, lineAt, type LogicalLine } from './buffer-lines';

export type FindFileLink = (link: TerminalFileLink) => Promise<(() => void) | null>;

/**
 * The files a program named with a line, as links that open with Ctrl+click, like web addresses. Only what the plugin
 * finds is underlined; asking happens when the pointer comes over the line, opening only on the press.
 */
export function fileLinkProvider(term: Terminal, find: FindFileLink): ILinkProvider {
  return {
    provideLinks: (row, callback) => {
      const buffer = term.buffer.active;
      const line = lineAt(buffer, row - 1);
      const places = line === null ? [] : filePlaces(line.text);
      void Promise.all(places.map((place) => linkOf(term, line!, place, find))).then(
        (links) => callback(links.filter((link) => link !== null)),
        () => callback(undefined),
      );
    },
  };
}

async function linkOf(term: Terminal, line: LogicalLine, place: FilePlace, find: FindFileLink): Promise<ILink | null> {
  for (const { path, start } of place.paths) {
    const open = await find({ path, line: place.line, ...(place.column === undefined ? {} : { column: place.column }) });
    if (open !== null) {
      const hit = hitOf(term.buffer.active, term.cols, line, [start, place.end - start], 0);
      if (hit === null) {
        return null;
      }
      const last = hit.row * term.cols + hit.col + hit.size - 1;
      return {
        text: line.text.slice(start, place.end),
        range: { start: { x: hit.col + 1, y: hit.row + 1 }, end: { x: (last % term.cols) + 1, y: Math.floor(last / term.cols) + 1 } },
        activate: (event) => {
          if (event.ctrlKey) {
            open();
          }
        },
      };
    }
  }
  return null;
}
