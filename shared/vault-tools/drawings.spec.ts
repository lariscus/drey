import { describe, expect, it, vi } from 'vitest';
import { DrawingFile, pngFromText, pngToText } from '../drawing/drawing-file';
import { packPage } from '../drawing/packed-page';
import { encodeAttribute } from '../drawing/xml-scan';
import { placeholderDiagramPng } from '../drawing/png-drawing';
import type { DrawingEngine } from '../plugin-api';
import { MrsfSidecar } from '../review';
import { harness, textOf } from './comments.fixture';
import { suggestSession } from './suggest';
import { stepSession } from './steps';
import type { VaultCallOptions } from './types';
import { VaultTools } from './vault-tools';

const box = (id: string, name: string, x: number): string => `<mxCell id="${id}" value="${name}" style="rounded=0;html=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="40" width="120" height="60" as="geometry"/></mxCell>`;
const MODEL = `<mxGraphModel dx="7"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${box('a', 'Radiators stay', 10)}${box('b', 'Heat pump', 300)}<mxCell id="e" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1" as="geometry"/></mxCell></root></mxGraphModel>`;
const packed = async (): Promise<string> => `<mxfile host="x"><diagram id="p" name="Page-1">${await packPage(MODEL)}</diagram></mxfile>`;
const CHANGES = [
  { do: 'rename', id: 'a', name: 'Keep the radiators' },
  { do: 'add', name: 'Buffer tank', near: 'b', as: 'tank' },
  { do: 'connect', from: 'b', to: 'tank' },
];
/** The Assistant in a request of the owner's. */
const ASKED = (over: Partial<VaultCallOptions> = {}): VaultCallOptions => ({ origin: 'assistant', write: 'auto', suggest: suggestSession('Assistant'), steps: stepSession(), ...over });

function setUp(opts: { engine?: Partial<DrawingEngine> | null; settle?: () => Promise<boolean>; approve?: boolean } = {}) {
  const { files, vault } = harness({ withSidecar: false });
  const pictures = new Map<string, Uint8Array>();
  const asked: { path: string; before: string; after: string }[] = [];
  Object.assign(vault, {
    fileSize: async (path: string) => pictures.get(path)?.length ?? files[path]?.length ?? null,
    readBytes: async (path: string) => pictures.get(path) ?? Promise.reject(new Error('missing')),
    replaceBytes: async (path: string, _vault: string, bytes: Uint8Array) => void pictures.set(path, bytes),
    entryExists: async (path: string) => files[path] !== undefined,
  });
  const engine: DrawingEngine = { fromMermaid: async () => ({ svg: '<svg>made</svg>' }), picture: async () => '<svg xmlns="http://www.w3.org/2000/svg" data-new="1"/>', ...opts.engine };
  const tools = new VaultTools({
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false }, templates: { dir: 'forms', promptsDir: 'orders' } }),
    confirmWrite: async (change) => (asked.push(change), opts.approve ?? true),
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
    drawings: () => (opts.engine === null ? null : engine),
    ...(opts.settle === undefined ? {} : { openDocs: { peek: async () => null, dirty: async () => [], apply: async () => 'refused', relink: async () => true, moved: async () => undefined, closed: async () => undefined, settle: opts.settle } }),
  });
  return { tools, files, vault, pictures, asked };
}

describe('a drawing the Assistant reads and changes', () => {
  it('reads a packed drawing as names and connections', async () => {
    const { tools, files } = setUp();
    files['flow.drawio'] = await packed();
    const read = textOf(await tools.call('vault_drawing', { path: 'flow.drawio' }, ASKED()));
    expect(read).toContain('- a: "Radiators stay"');
    expect(read).toContain('- e: a -> b');
    expect(textOf(await tools.call('vault_read', { path: 'flow.drawio' }, ASKED()))).toBe(read);
  });

  it('changes it, keeps the version before in its record, and names that record for the line in the chat', async () => {
    const { tools, files } = setUp();
    const before = (files['flow.drawio'] = await packed());
    const onChange = vi.fn();
    const result = await tools.call('vault_drawing_change', { path: 'flow.drawio', changes: CHANGES }, ASKED({ onChange }));
    expect([result.isError, textOf(result)]).toEqual([undefined, expect.stringContaining('restores the previous version')]);
    const { pages } = await DrawingFile.read('flow.drawio', files['flow.drawio']!);
    expect(files['flow.drawio']).not.toContain('mxGraphModel');
    expect(pages[0]!.model).toContain('value="Keep the radiators"');
    expect(pages[0]!.model).toContain(box('b', 'Heat pump', 300));
    const record = (MrsfSidecar.parse(files['flow.drawio.review.yaml']!) as { sidecar: MrsfSidecar }).sidecar.comments()[0]!;
    expect(record).toMatchObject({ type: 'change', author: 'Assistant', x_drey_previous: before });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ record: record.id, places: 2 }));
  });

  it('draws the picture of an SVG anew; when that fails the drawing is kept and the answer says so', async () => {
    for (const fails of [false, true]) {
      const { tools, files } = setUp(fails ? { engine: { picture: () => Promise.reject(new Error('no')) } } : {});
      files['a.drawio.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" content="${MODEL.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}"><g/></svg>`;
      const answer = textOf(await tools.call('vault_drawing_change', { path: 'a.drawio.svg', changes: CHANGES }, ASKED()));
      expect(files['a.drawio.svg']!.includes('data-new')).toBe(!fails);
      expect(answer.includes('still shows the drawing before')).toBe(fails);
      expect((await DrawingFile.read('a.drawio.svg', files['a.drawio.svg']!)).pages[0]!.model).toContain('Buffer tank');
    }
  });

  it('draws the page that changed, and keeps the others in the file', async () => {
    const picture = vi.fn(async () => '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const { tools, files } = setUp({ engine: { picture } });
    const xml = `<mxfile><diagram name="one">${MODEL.replaceAll('Heat pump', 'First page')}</diagram><diagram name="two">${MODEL}</diagram></mxfile>`;
    files['a.drawio.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" content="${encodeAttribute(xml)}"/>`;
    await tools.call('vault_drawing_change', { path: 'a.drawio.svg', page: 2, changes: CHANGES }, ASKED());
    expect(picture).toHaveBeenCalledWith(expect.not.stringContaining('First page'), 'svg', undefined);
    const { pages } = await DrawingFile.read('a.drawio.svg', files['a.drawio.svg']!);
    expect(pages.map(({ model }) => [model.includes('First page'), model.includes('Buffer tank')])).toEqual([[true, false], [false, true]]);
  });

  it('writes a PNG as a picture, over the very bytes it read', async () => {
    const png = placeholderDiagramPng(MODEL);
    const { tools, vault, pictures } = setUp({ engine: { picture: async () => pngToText(png) } });
    pictures.set('a.drawio.png', png);
    const replaceBytes = vi.spyOn(vault, 'replaceBytes');
    const result = await tools.call('vault_drawing_change', { path: 'a.drawio.png', changes: CHANGES }, ASKED());
    expect([result.isError, textOf(result)]).toEqual([undefined, expect.stringContaining('Changed')]);
    expect(replaceBytes.mock.calls[0]![3]).toBe(png);
    expect(pngFromText(pngToText(pictures.get('a.drawio.png')!))!.slice(1, 4)).toEqual(new Uint8Array([80, 78, 71]));
    expect((await DrawingFile.read('a.drawio.png', pngToText(pictures.get('a.drawio.png')!))).pages[0]!.model).toContain('Buffer tank');
  });
});

describe('what a change of a drawing never does', () => {
  it('writes over work in the editor that is not in the file, before the change or by the time it is written', async () => {
    for (const answers of [[false], [true, false]]) {
      const { tools, files } = setUp({ settle: async () => answers.shift() ?? true });
      const before = (files['flow.drawio'] = await packed());
      const result = await tools.call('vault_drawing_change', { path: 'flow.drawio', changes: CHANGES }, ASKED());
      expect([result.isError, files['flow.drawio'] === before, files['flow.drawio.review.yaml']]).toEqual([true, true, undefined]);
    }
  });

  it('half of it: one part that is not there, and nothing is changed', async () => {
    const { tools, files } = setUp();
    const before = (files['flow.drawio'] = await packed());
    const result = await tools.call('vault_drawing_change', { path: 'flow.drawio', changes: [CHANGES[0], { do: 'remove', id: 'zz' }] }, ASKED());
    expect([result.isError, textOf(result), files['flow.drawio']]).toEqual([true, expect.stringContaining('change 2 (remove)'), before]);
  });

  it('goes unasked after text from others where the file acts later, and the question shows names, not XML', async () => {
    const { tools, files, asked } = setUp({ approve: false });
    const before = (files['forms/flow.drawio'] = await packed());
    const result = await tools.call('vault_drawing_change', { path: 'forms/flow.drawio', changes: CHANGES }, ASKED({ foreign: () => ['example.org'] }));
    expect([result.isError, files['forms/flow.drawio'], asked.length]).toEqual([true, before, 1]);
    expect(asked[0]!.after).toContain('"Keep the radiators"');
    expect(asked[0]!.after).not.toContain('<');
  });

  it('is made with writing off, or in a file it cannot read, or one that is too large', async () => {
    const { tools, files, vault } = setUp();
    files['flow.drawio'] = await packed();
    files['broken.drawio'] = '<mxfile><diagram>no page</diagram></mxfile>';
    const change = (path: string, over: Partial<VaultCallOptions> = {}) => tools.call('vault_drawing_change', { path, changes: CHANGES }, ASKED(over));
    expect((await change('flow.drawio', { write: 'off' })).isError).toBe(true);
    expect(textOf(await change('broken.drawio'))).toContain('Nothing was changed');
    vault.fileSize = async () => 20_000_000;
    expect((await change('flow.drawio')).isError).toBe(true);
    expect(files['flow.drawio']).toBe(await packed());
  });

  it('is made where the Assistant may only read', async () => {
    const { tools, files } = setUp();
    const before = (files['flow.drawio'] = await packed());
    const result = await tools.call('vault_drawing_change', { path: 'flow.drawio', changes: CHANGES }, ASKED({ readOnlyPaths: ['flow.drawio'] }));
    expect([result.isError, files['flow.drawio'], files['flow.drawio.review.yaml']]).toEqual([true, before, undefined]);
  });

  it('can be changed while it is attached and writing is off, after a question', async () => {
    const { tools, files, asked } = setUp();
    files['flow.drawio'] = await packed();
    const attached = ASKED({ write: 'off', scope: [], files: [{ vaultId: 'notes', path: 'flow.drawio' }] });
    expect(tools.list(attached).map(({ name }) => name)).toEqual(expect.arrayContaining(['vault_drawing', 'vault_drawing_change']));
    await tools.call('vault_drawing_change', { path: 'flow.drawio', changes: CHANGES }, attached);
    expect(asked).toHaveLength(1);
  });

  it('is written as text by the Assistant; a program from outside still may', async () => {
    const { tools, files } = setUp();
    files['flow.drawio'] = 'old';
    const write = { path: 'flow.drawio', mode: 'overwrite', content: 'new' };
    expect(textOf(await tools.call('vault_write', write, ASKED()))).toContain('vault_drawing_change');
    expect(files['flow.drawio']).toBe('old');
    await tools.call('vault_write', write, { origin: 'mcp', write: 'auto' });
    expect(files['flow.drawio']).toBe('new');
  });
});

describe('a drawing made from Mermaid text', () => {
  const ARGS = { note: 'heating/plan.md', name: 'What decides?', mermaid: 'graph LR; A-->B' };

  it('lies beside the note under the next free name, and the answer gives its line', async () => {
    const { tools, files } = setUp();
    files['heating/attachments/what-decides.drawio.svg'] = 'his';
    const answer = textOf(await tools.call('vault_drawing_create', ARGS, ASKED()));
    expect(answer).toContain('![diagram](attachments/what-decides-2.drawio.svg)');
    expect(files['heating/attachments/what-decides.drawio.svg']).toBe('his');
    expect(files['heating/attachments/what-decides-2.drawio.svg']).toBe('<svg>made</svg>');
  });

  it('writes nothing for a text Mermaid cannot read', async () => {
    const { tools, files } = setUp({ engine: { fromMermaid: async () => ({ mistake: 'Parse error on line 1' }) } });
    const count = Object.keys(files).length;
    expect(textOf(await tools.call('vault_drawing_create', ARGS, ASKED()))).toContain('Parse error on line 1');
    expect(Object.keys(files)).toHaveLength(count);
  });

  it('is offered only while there is an editor that draws', () => {
    const names = (engine: null | undefined) => setUp({ engine }).tools.list({ write: 'auto' }).map(({ name }) => name).filter((name) => name.includes('drawing'));
    expect(names(undefined)).toEqual(['vault_drawing', 'vault_drawing_change', 'vault_drawing_create']);
    expect(names(null)).toEqual([]);
  });
});
