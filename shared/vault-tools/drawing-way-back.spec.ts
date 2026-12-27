import { describe, expect, it } from 'vitest';
import { packPage } from '../drawing/packed-page';
import { MrsfSidecar, type MrsfComment } from '../review';
import { harness, textOf } from './comments.fixture';
import { suggestSession } from './suggest';
import { stepSession } from './steps';
import type { VaultCallOptions } from './types';
import { VaultTools } from './vault-tools';

const MODEL = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="a" value="A" vertex="1" parent="1"><mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>';
const packed = async (name: string): Promise<string> => `<mxfile><diagram id="p" name="${name}">${await packPage(MODEL)}</diagram></mxfile>`;
const rename = (name: string) => ({ path: 'flow.drawio', changes: [{ do: 'rename', id: 'a', name }] });
const ASKED: () => VaultCallOptions = () => ({ origin: 'assistant', write: 'auto', suggest: suggestSession('Assistant'), steps: stepSession() });

function setUp() {
  const { files, vault } = harness({ withSidecar: false });
  const asked: string[] = [];
  const tools = new VaultTools({
    vault,
    getSearchProvider: () => null,
    getTaskProvider: () => null,
    getConfig: () => ({ mcp: { yolo: false } }),
    confirmWrite: async ({ path }) => (asked.push(path), true),
    approve: async () => true,
    rename: async (request) => ({ path: request.toRel, written: [], buffers: [], assets: [], failed: [] }),
    announce: () => undefined,
    announceRefresh: () => undefined,
    drawings: () => ({ fromMermaid: async () => ({ svg: '' }), picture: async () => '' }),
  });
  const records = (): readonly MrsfComment[] => {
    const text = files['flow.drawio.review.yaml'];
    return text === undefined ? [] : (MrsfSidecar.parse(text) as { sidecar: MrsfSidecar }).sidecar.comments();
  };
  return { tools, files, vault, asked, records };
}

describe('the way back of a changed drawing', () => {
  it('leads to what he drew after the change before', async () => {
    const { tools, files, records } = setUp();
    files['flow.drawio'] = await packed('first');
    await tools.call('vault_drawing_change', rename('B'), ASKED());
    const his = (files['flow.drawio'] = await packed('his own work'));
    await tools.call('vault_drawing_change', rename('C'), ASKED());
    expect(records().map(({ resolved, x_drey_outcome }) => [resolved, x_drey_outcome])).toEqual([[true, 'superseded'], [false, undefined]]);
    expect(records()[1]!.x_drey_previous).toBe(his);
  });

  it('is one for changes that follow each other, and counts them', async () => {
    const { tools, files, records } = setUp();
    const first = (files['flow.drawio'] = await packed('first'));
    await tools.call('vault_drawing_change', rename('B'), ASKED());
    await tools.call('vault_drawing_change', rename('C'), ASKED());
    expect(records()).toMatchObject([{ resolved: false, x_drey_previous: first, x_drey_changes: 2 }]);
  });

  it('is there for a program from outside too, signed with its name; the program still asks', async () => {
    const { tools, files, asked, records } = setUp();
    const before = (files['flow.drawio'] = await packed('first'));
    const program: VaultCallOptions = { origin: 'mcp', write: 'confirm', author: 'Claude Code' };
    await tools.call('vault_drawing_change', rename('B'), program);
    await tools.call('vault_write', { path: 'flow.drawio', mode: 'overwrite', content: 'text' }, program);
    expect(asked).toEqual(['flow.drawio', 'flow.drawio']);
    expect(records()).toMatchObject([{ author: 'Claude Code', x_drey_previous: before }]);
  });

  it('comes first: without it nothing is written', async () => {
    const { tools, files, vault } = setUp();
    const before = (files['flow.drawio'] = await packed('first'));
    vault.changeReviewSidecar = () => Promise.reject(new Error('disk full'));
    const result = await tools.call('vault_drawing_change', rename('B'), ASKED());
    expect([result.isError, textOf(result).includes('nothing was written'), files['flow.drawio']]).toEqual([true, true, before]);
  });

  it('is as it was when the file is not written', async () => {
    const { tools, files, vault, records } = setUp();
    files['flow.drawio'] = await packed('first');
    const write = vault.writeFile.bind(vault);
    const refuse = () => Promise.reject(new Error('locked'));
    vault.writeFile = refuse;
    expect((await tools.call('vault_drawing_change', rename('B'), ASKED())).isError).toBe(true);
    expect(records()).toEqual([]);

    vault.writeFile = write;
    await tools.call('vault_drawing_change', rename('B'), ASKED());
    const kept = records();
    vault.writeFile = refuse;
    await tools.call('vault_drawing_change', rename('C'), ASKED());
    expect(records()).toEqual(kept);

    files['flow.drawio'] = await packed('his own work');
    await tools.call('vault_drawing_change', rename('C'), ASKED());
    expect(records()).toEqual(kept);
  });
});

describe('a drawing the Assistant writes as text', () => {
  it('is refused however its path is spelled', async () => {
    const { tools, files } = setUp();
    const before = (files['flow.drawio'] = await packed('first'));
    for (const path of ['flow.drawio ', 'flow.drawio/', './flow.drawio', 'FLOW.DRAWIO', 'flow.drawio.']) {
      for (const [name, args] of [['vault_write', { mode: 'overwrite', content: 'x' }], ['vault_edit', { old_string: 'mxfile', new_string: 'x', why: 'y' }]] as const) {
        const answer = await tools.call(name, { path, ...args }, ASKED());
        expect([path, name, answer.isError]).toEqual([path, name, true]);
      }
      expect(textOf(await tools.call('vault_read', { path }, ASKED()))).not.toContain('<mxfile');
    }
    expect(files['flow.drawio']).toBe(before);
  });
});
