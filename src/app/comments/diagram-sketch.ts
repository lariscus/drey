/**
 * A plain sketch of a draw.io diagram for the change card's *Before / After*
 * (req-654): the boxes with their labels and the edges between them, read
 * from the uncompressed `mxGraphModel` XML. No draw.io runtime, no styles —
 * enough to see what Pia changed. A compressed diagram or anything else
 * gives `null`, and the card shows the source instead.
 */

export interface SketchBox {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly label: string;
}

export interface SketchEdge {
  /** The edge's cell id, and the ids of the boxes it joins (req-832: what changed is told by them). */
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface DiagramSketch {
  readonly boxes: readonly SketchBox[];
  readonly edges: readonly SketchEdge[];
  readonly viewBox: string;
}

const num = (value: string | null): number => {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
};

/** The label without markup: draw.io stores HTML labels with `html=1`. */
function plain(value: string): string {
  const doc = new DOMParser().parseFromString(`<body>${value}</body>`, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** The XML a draw.io file carries: the file itself, or a `.drawio.svg`'s `content` attribute. */
function modelXml(text: string): Document | null {
  const parser = new DOMParser();
  let doc = parser.parseFromString(text, 'image/svg+xml');
  const content = doc.documentElement?.getAttribute('content');
  if (doc.documentElement?.nodeName === 'svg' && content !== null && content !== undefined) {
    doc = parser.parseFromString(content, 'application/xml');
  } else {
    doc = parser.parseFromString(text, 'application/xml');
  }
  return doc.getElementsByTagName('parsererror').length > 0 ? null : doc;
}

export function sketchDiagram(text: string): DiagramSketch | null {
  if (typeof DOMParser === 'undefined') {
    return null;
  }
  const doc = modelXml(text);
  const cells = doc === null ? [] : [...doc.getElementsByTagName('mxCell')];
  const boxes = new Map<string, SketchBox>();
  for (const cell of cells) {
    const geometry = cell.getElementsByTagName('mxGeometry')[0];
    if (cell.getAttribute('vertex') !== '1' || geometry === undefined) {
      continue;
    }
    const id = cell.getAttribute('id') ?? '';
    boxes.set(id, { id, x: num(geometry.getAttribute('x')), y: num(geometry.getAttribute('y')), w: num(geometry.getAttribute('width')) || 80, h: num(geometry.getAttribute('height')) || 30, label: plain(cell.getAttribute('value') ?? '') });
  }
  if (boxes.size === 0) {
    return null;
  }
  const edges: SketchEdge[] = [];
  for (const cell of cells) {
    const from = boxes.get(cell.getAttribute('source') ?? '');
    const to = boxes.get(cell.getAttribute('target') ?? '');
    if (cell.getAttribute('edge') === '1' && from !== undefined && to !== undefined) {
      edges.push({ id: cell.getAttribute('id') ?? '', source: from.id, target: to.id, ...edgeBetween(from, to) });
    }
  }
  const all = [...boxes.values()];
  const minX = Math.min(...all.map((b) => b.x)) - 10;
  const minY = Math.min(...all.map((b) => b.y)) - 10;
  const maxX = Math.max(...all.map((b) => b.x + b.w)) + 10;
  const maxY = Math.max(...all.map((b) => b.y + b.h)) + 10;
  return { boxes: all, edges, viewBox: `${minX} ${minY} ${maxX - minX} ${maxY - minY}` };
}

/** From the side of one box to the facing side of the other. */
function edgeBetween(a: SketchBox, b: SketchBox): Pick<SketchEdge, 'x1' | 'y1' | 'x2' | 'y2'> {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  if (Math.abs(bc.x - ac.x) >= Math.abs(bc.y - ac.y)) {
    const right = bc.x > ac.x;
    return { x1: right ? a.x + a.w : a.x, y1: ac.y, x2: right ? b.x : b.x + b.w, y2: bc.y };
  }
  const down = bc.y > ac.y;
  return { x1: ac.x, y1: down ? a.y + a.h : a.y, x2: bc.x, y2: down ? b.y : b.y + b.h };
}
