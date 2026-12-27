import { packPage } from '../../../shared/drawing/packed-page';
import { diagramDiff } from './diagram-diff';

/** req-832 (board J): what a change did to a draw.io diagram, part by part — nothing labelled, only coloured. */
const cell = (id: string, label: string, x: number): string =>
  `<mxCell id="${id}" value="${label}" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="100" height="40" as="geometry"/></mxCell>`;
const edge = (id: string, source: string, target: string): string => `<mxCell id="${id}" edge="1" source="${source}" target="${target}" parent="1"/>`;
const model = (...cells: string[]): string => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>`;

describe('diagramDiff — what a change did, part by part (req-832)', () => {
  const PATH = 'flow.drawio';
  const before = model(cell('a', 'Work view', 0), cell('f', 'File', 400), edge('e1', 'a', 'f'));
  const after = model(cell('a', 'Work view', 0), cell('x', 'Export job', 200), cell('f', 'File', 400), edge('e2', 'a', 'x'), edge('e3', 'x', 'f'));
  const states = (parts: readonly { readonly id: string; readonly state: string }[]): string[] => parts.map(({ id, state }) => `${id} ${state}`).sort();

  it('a new box and new edges are added; an untouched box is the same; an edge that went is removed', async () => {
    const diff = (await diagramDiff(PATH, before, after))!;
    expect(states(diff.now.boxes)).toEqual(['a same', 'f same', 'x added']);
    expect(states(diff.now.arrows)).toEqual(['e1 removed', 'e2 added', 'e3 added']);
    expect(states(diff.before.boxes)).toEqual(['a same', 'f same']);
  });

  it('a box with a new label or place is changed; one that went stands where it stood, removed', async () => {
    const { now } = (await diagramDiff(PATH, before, model(cell('a', 'Work list', 0))))!;
    expect(states(now.boxes)).toEqual(['a changed', 'f removed']);
    expect(now.boxes.find(({ id }) => id === 'f')?.x).toBe(400);
  });

  it('reads packed pages, and shows the first one that changed', async () => {
    const file = async (second: string): Promise<string> => `<mxfile><diagram name="One">${await packPage(before)}</diagram><diagram name="Two">${await packPage(second)}</diagram></mxfile>`;
    const { now } = (await diagramDiff(PATH, await file(before), await file(after)))!;
    expect(states(now.boxes)).toEqual(['a same', 'f same', 'x added']);
  });

  it('nothing it cannot read', async () => {
    expect(await diagramDiff(PATH, '@startuml\nA -> B\n@enduml', after)).toBeNull();
  });
});
