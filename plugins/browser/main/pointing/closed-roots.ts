/**
 * Where components stand that hide their inside (a closed shadow root). No script can look in, so a password field in one
 * is seen by nobody. The browser engine's own protocol names them, and it is asked for this one thing: which elements
 * have such an inside, and where these stand. Nothing else of its answer is kept.
 */
import type { Debugger } from 'electron';
import type { Place } from './read-picked.js';

interface DomNode {
  readonly nodeType: number;
  readonly backendNodeId: number;
  readonly attributes?: readonly string[];
  readonly children?: readonly DomNode[];
  readonly pseudoElements?: readonly DomNode[];
  readonly shadowRoots?: readonly DomNode[];
  readonly shadowRootType?: 'user-agent' | 'open' | 'closed';
}

/** The mark of Drey's own outline, which hides its inside too (`page/parts/outline.ts`). */
export const OUTLINE_MARK = 'data-drey-pointing';
/** So many elements and texts inside such components are asked for; with more there is no picture. */
const MOST = 1000;
const ELEMENT = 1;
const TEXT = 3;

/** The components and everything in them, each text too: what is inside can stand outside of the box around it. */
function hidden(root: DomNode): readonly number[] {
  const found: number[] = [];
  const open: { readonly node: DomNode; readonly inside: boolean }[] = [{ node: root, inside: false }];
  while (open.length > 0) {
    const { node, inside } = open.pop()!;
    const roots = node.attributes?.includes(OUTLINE_MARK) === true ? [] : (node.shadowRoots ?? []).filter((one) => one.shadowRootType !== 'user-agent');
    if ((inside && node.nodeType === TEXT) || (node.nodeType === ELEMENT && (inside || roots.some((one) => one.shadowRootType === 'closed')))) {
      found.push(node.backendNodeId);
    }
    for (const child of [...(node.children ?? []), ...(node.pseudoElements ?? [])]) {
      open.push({ node: child, inside });
    }
    for (const one of roots) {
      open.push({ node: one, inside: inside || one.shadowRootType === 'closed' });
    }
  }
  return found;
}

function placeOf(border: readonly number[]): Place {
  const xs = border.filter((_, at) => at % 2 === 0);
  const ys = border.filter((_, at) => at % 2 === 1);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Rejects when the engine does not answer: then nobody knows, and there is no picture. */
export async function closedPlaces(engine: Pick<Debugger, 'attach' | 'detach' | 'isAttached' | 'sendCommand'>): Promise<readonly Place[]> {
  const own = !engine.isAttached();
  if (own) {
    engine.attach('1.3');
  }
  try {
    const { root } = (await engine.sendCommand('DOM.getDocument', { depth: -1, pierce: true })) as { root: DomNode };
    const ids = hidden(root);
    if (ids.length > MOST) {
      throw new Error('too-many');
    }
    const places: Place[] = [];
    for (const backendNodeId of ids) {
      const box = (await engine.sendCommand('DOM.getBoxModel', { backendNodeId }).catch((error: unknown) => {
        if (/box model/i.test(String(error))) {
          return null; // not drawn
        }
        throw error;
      })) as { model: { border: readonly number[] } } | null;
      places.push(...(box === null ? [] : [placeOf(box.model.border)]));
    }
    return places;
  } finally {
    if (own && engine.isAttached()) {
      engine.detach();
    }
  }
}
