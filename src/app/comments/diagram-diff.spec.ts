// @vitest-environment jsdom
import { diagramDiff } from './diagram-diff';

/** req-832 (board J): what a change did to a draw.io diagram, part by part — nothing labelled, only coloured. */
const cell = (id: string, label: string, x: number): string =>
  `<mxCell id="${id}" value="${label}" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="100" height="40" as="geometry"/></mxCell>`;
const edge = (id: string, source: string, target: string): string => `<mxCell id="${id}" edge="1" source="${source}" target="${target}" parent="1"/>`;
const model = (...cells: string[]): string => `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel>`;

describe('diagramDiff — what a change did, part by part (req-832)', () => {
  const before = model(cell('a', 'Work view', 0), cell('f', 'File', 400), edge('e1', 'a', 'f'));
  const after = model(cell('a', 'Work view', 0), cell('x', 'Export job', 200), cell('f', 'File', 400), edge('e2', 'a', 'x'), edge('e3', 'x', 'f'));

  it('a new box and new edges are added; an untouched box is the same; an edge that went is removed', () => {
    const diff = diagramDiff(before, after)!;
    expect(diff.boxes.map((b) => [b.id, b.state])).toEqual([
      ['a', 'same'],
      ['x', 'added'],
      ['f', 'same'],
    ]);
    expect(diff.edges.map((e) => [e.id, e.state])).toEqual([
      ['e2', 'added'],
      ['e3', 'added'],
      ['e1', 'removed'],
    ]);
  });

  it('a box with a new label or place is changed; one that went stands where it stood, removed', () => {
    const diff = diagramDiff(before, model(cell('a', 'Work list', 0)))!;
    expect(diff.boxes.map((b) => [b.id, b.state, b.x])).toEqual([
      ['a', 'changed', 0],
      ['f', 'removed', 400],
    ]);
  });

  it('nothing it cannot read', () => {
    expect(diagramDiff('@startuml\nA -> B\n@enduml', after)).toBeNull();
  });
});
