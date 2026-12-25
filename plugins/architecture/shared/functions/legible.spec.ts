import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readPicture, type PictureChoice } from './choice';
import { layOut } from './lanes';
import { crossedLabels, hiddenIn } from './legible';
import type { Route } from './lines';

/** A picture nobody can read says nothing: no label lies on a box, a title or another label, no line runs behind a box, and at most one goes under the label of another. */

const FOLDER = path.join(__dirname, '..', '..', '..', '..', 'docs', 'architecture', 'capabilities');

/** Each two components a step goes between, as one line with a label of two rows. */
function routesOf({ way }: PictureChoice): readonly Route[] {
  const pairs = new Map(way.flatMap(({ from, to, name }) => (to === null ? [] : [[`${from}>${to}`, { from, to, name }] as const])));
  return [...pairs].map(([id, { from, to, name }]) => ({ id, from, to, text: name, second: true, strong: true, numbered: true }));
}

function hidden(choice: PictureChoice, room: number): readonly string[] {
  const blocks = choice.lanes.flatMap(({ blocks: names }, lane) => names.flatMap((name, row) => (name === null ? [] : [{ name, lane, row }])));
  const layout = layOut({ lanes: choice.lanes, blocks: blocks as never }, room, routesOf(choice));
  const crossed = crossedLabels(layout);
  return [...hiddenIn(layout), ...(crossed.length > 1 ? crossed : [])];
}

describe('the main way of each picture of Drey', () => {
  const files = readdirSync(FOLDER, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.picture.json'));
  it.each(files)('can be read: %s', (file) => {
    const { value } = readPicture(readFileSync(path.join(FOLDER, file), 'utf8'));
    expect([700, 820, 1100].map((room) => hidden(value!, room))).toEqual([[], [], []]);
  });
});
