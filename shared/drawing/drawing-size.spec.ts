import { describe, expect, it } from 'vitest';
import { readPage } from './drawing-cells';
import { changePage, type DrawingChange } from './drawing-change';
import { DrawingFile } from './drawing-file';
import { changedPlaces } from './drawing-view';
import { labelText } from './label-text';

/** A file from anywhere is read in the main process: its size may cost time, its shape may not. */
const SOON = 4000;
const HTML = new Map([['html', '1']]);
const box = (id: string, parent = '1', style = 'html=1;'): string => `<mxCell id="${id}" value="${id}" style="${style}" vertex="1" parent="${parent}"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>`;
const page = (cells: string): string => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`;
const many = (count: number, one: (at: number) => string): string => Array.from({ length: count }, (_, at) => one(at)).join('');

function took(run: () => void): number {
  const from = performance.now();
  run();
  return performance.now() - from;
}

describe('a drawing made to be slow is read as fast as any other of its size', () => {
  it('with a label of nothing but scripts', () => {
    expect(took(() => labelText('<script>'.repeat(45_000), HTML))).toBeLessThan(SOON);
    expect(took(() => labelText('<script></SCRIPT >'.repeat(20_000), HTML))).toBeLessThan(SOON);
  });

  it('with an empty page made of spaces', async () => {
    const file = await DrawingFile.read('a.drawio', `<mxfile><diagram ${' '.repeat(200_000)}name="p"/></mxfile>`);
    let end = Promise.resolve('');
    expect(took(() => void (end = file.withPage(0, page(''))))).toBeLessThan(SOON);
    expect(await end).toContain('name="p"><mxGraphModel>');
  });

  it('with very many boxes, none of them a plain one', () => {
    const model = page(many(16_000, (at) => box(`b${at}`, '1', 'rhombus;html=1;')) + many(16_000, (at) => box(`c${at}`, `b${at}`, 'rhombus;html=1;')));
    const read = readPage(model);
    expect(took(() => changedPlaces(read, read))).toBeLessThan(SOON);
    const changes: DrawingChange[] = Array.from({ length: 60 }, (_, at) => (at % 2 === 0 ? { do: 'rename', id: `b${at}`, name: 'x' } : { do: 'add', name: 'y', as: `y${at}` }));
    expect(took(() => changePage(model, changes))).toBeLessThan(SOON);
  });

  it('with a long chain of arrows, written the wrong way round, that goes with its first box', () => {
    const count = 16_000;
    const model = page(many(count, (at) => `<mxCell id="b${count - at}" vertex="1" parent="${at === count - 1 ? 'a' : `b${count - at - 1}`}"/>`) + box('a'));
    let left = '';
    expect(took(() => (left = changePage(model, [{ do: 'remove', id: 'a' }]).model))).toBeLessThan(SOON);
    expect(readPage(left).cells.size).toBe(2);
  });
});
