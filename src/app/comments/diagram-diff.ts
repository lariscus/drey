import { sketchDiagram, type SketchBox, type SketchEdge } from './diagram-sketch';

/** What a part of a diagram did in a change: nothing, came, changed (its label, its place or its ends) or went. */
export type PartState = 'same' | 'added' | 'changed' | 'removed';

export interface DiffBox extends SketchBox {
  readonly state: PartState;
}

export interface DiffEdge extends SketchEdge {
  readonly state: PartState;
}

/** A diagram as it is now, with what a change did to it: the parts it added or changed, and the ones it removed where they stood. */
export interface DiagramDiff {
  readonly boxes: readonly DiffBox[];
  readonly edges: readonly DiffEdge[];
  readonly viewBox: string;
}

const sameBox = (a: SketchBox, b: SketchBox): boolean => a.label === b.label && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * req-832 (board J): a draw.io diagram after a change, against the version before it — every part by its cell id:
 * one only in `after` was added, one in both that differs was changed, one only in `before` was removed and stands
 * where it stood. `null` when either side is no diagram the sketch can read.
 */
export function diagramDiff(before: string, after: string): DiagramDiff | null {
  const was = sketchDiagram(before);
  const now = sketchDiagram(after);
  if (was === null || now === null) {
    return null;
  }
  const wasBoxes = new Map(was.boxes.map((box) => [box.id, box] as const));
  const nowIds = new Set(now.boxes.map((box) => box.id));
  const boxes: DiffBox[] = now.boxes.map((box) => {
    const old = wasBoxes.get(box.id);
    return { ...box, state: old === undefined ? 'added' : sameBox(old, box) ? 'same' : 'changed' };
  });
  boxes.push(...was.boxes.filter((box) => !nowIds.has(box.id)).map((box): DiffBox => ({ ...box, state: 'removed' })));
  const wasEdges = new Map(was.edges.map((edge) => [edge.id, edge] as const));
  const nowEdges = new Set(now.edges.map((edge) => edge.id));
  const edges: DiffEdge[] = now.edges.map((edge) => {
    const old = wasEdges.get(edge.id);
    return { ...edge, state: old === undefined ? 'added' : old.source === edge.source && old.target === edge.target ? 'same' : 'changed' };
  });
  edges.push(...was.edges.filter((edge) => !nowEdges.has(edge.id)).map((edge): DiffEdge => ({ ...edge, state: 'removed' })));
  const all = boxes;
  const minX = Math.min(...all.map((b) => b.x)) - 10;
  const minY = Math.min(...all.map((b) => b.y)) - 10;
  const maxX = Math.max(...all.map((b) => b.x + b.w)) + 10;
  const maxY = Math.max(...all.map((b) => b.y + b.h)) + 10;
  return { boxes, edges, viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}` };
}
