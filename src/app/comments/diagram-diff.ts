import { readPage } from '../../../shared/drawing/drawing-cells';
import { DrawingFile, drawingFormat } from '../../../shared/drawing/drawing-file';
import { drawingView, type DrawingView } from '../../../shared/drawing/drawing-view';

/** A changed draw.io drawing, drawn for its card: as it is now with what the change did in colour, and as it was. */
export interface DiagramDiff {
  readonly now: DrawingView;
  readonly before: DrawingView;
}

const pagesOf = async (path: string, text: string): Promise<readonly string[] | null> =>
  DrawingFile.read(path, text).then(
    ({ pages }) => pages.map(({ model }) => model),
    () => null,
  );

/** The first page the change touched. Null: one of the two is no drawing Drey can read. */
export async function diagramDiff(path: string, before: string, after: string): Promise<DiagramDiff | null> {
  const [was, is] = await Promise.all([pagesOf(path, before), pagesOf(path, after)]);
  if (was === null || is === null) {
    return null;
  }
  const at = Math.max(0, is.findIndex((model, index) => model !== was[index]));
  try {
    const now = readPage(is[at]!);
    const old = readPage(was[at] ?? '<mxGraphModel><root/></mxGraphModel>');
    return { now: drawingView(now, old), before: drawingView(old) };
  } catch {
    return null;
  }
}

/** A diagram as lines for the compare dialog: the parts of a drawing, unpacked, one to a line; any other source as it is. */
export async function comparable(path: string, text: string): Promise<string> {
  const pages = drawingFormat(path) === null ? null : await pagesOf(path, text);
  return pages === null ? (drawingFormat(path) === 'png' ? '' : text) : pages.join('\n').replace(/></g, '>\n<');
}
