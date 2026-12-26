import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const PAGE = path.resolve(__dirname, '..', 'docs', 'architecture', 'capabilities', 'updating', 'own-versions', 'states.md');

/** The states of the page that say something in this column, in its order. */
export function statesOf(column: 'Drey starts' | 'The helper goes on' | 'The entry'): readonly string[] {
  let at = -1;
  const found: string[] = [];
  for (const line of readFileSync(PAGE, 'utf8').split(/\r?\n/)) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells[1] === 'State') at = cells.indexOf(column);
    const [, name] = /^`([a-z-]+)`$/.exec(cells[1] ?? '') ?? [];
    if (name !== undefined && at > 0 && cells[at] !== '' && cells[at] !== 'there is none') found.push(name);
  }
  return found;
}
