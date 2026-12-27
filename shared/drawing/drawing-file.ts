/**
 * A draw.io file and its pages, read without a browser: `.drawio` is the XML, `.drawio.svg` carries it in the root's
 * `content` attribute, `.drawio.png` in a chunk. A PNG goes through here as a `data:` address, so that a drawing is one
 * text whatever its format.
 */
import { DrawingError } from './drawing-error';
import { MAX_PAGE_BYTES, packPage, unpackPage } from './packed-page';
import { pngDiagramXml, pngWithDiagram } from './png-drawing';
import { applyEdits, encodeAttribute, innerText, scanXml, type XmlElement } from './xml-scan';

/** The longest file Drey reads as a drawing, in characters of its text. */
export const MAX_FILE_CHARS = 14_000_000;
export const PNG_PREFIX = 'data:image/png;base64,';

const EMPTY_MODEL = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>';

export type DrawingFormat = 'xml' | 'svg' | 'png';

/** The format of a draw.io file by its name; null: it is none. */
export function drawingFormat(path: string): DrawingFormat | null {
  const found = /\.drawio(?:\.(svg|png))?$/i.exec(path);
  return found === null ? null : ((found[1]?.toLowerCase() ?? 'xml') as DrawingFormat);
}

export function pngToText(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 8192) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return PNG_PREFIX + btoa(binary);
}

/** The bytes behind {@link pngToText}; null: the text is no such picture. */
export function pngFromText(text: string): Uint8Array | null {
  if (!text.startsWith(PNG_PREFIX)) {
    return null;
  }
  try {
    return Uint8Array.from(atob(text.slice(PNG_PREFIX.length)), (sign) => sign.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The drawing's XML in a file's text. */
function carriedXml(format: DrawingFormat, text: string): string {
  if (format === 'xml') {
    return text;
  }
  if (format === 'png') {
    const bytes = pngFromText(text);
    const xml = bytes === null ? null : pngDiagramXml(bytes);
    if (xml === null) {
      throw new DrawingError('no-drawing');
    }
    return xml;
  }
  const root = scanXml(text);
  const content = root.name === 'svg' ? root.attributes.get('content')?.value : undefined;
  if (content === undefined) {
    throw new DrawingError('no-drawing');
  }
  return content;
}

/** The same picture carrying `xml`; the picture itself is not touched. */
export function withCarriedXml(format: DrawingFormat, picture: string, xml: string): string {
  if (format === 'xml') {
    return xml;
  }
  if (format === 'png') {
    const bytes = pngFromText(picture);
    const changed = bytes === null ? null : pngWithDiagram(bytes, xml);
    if (changed === null) {
      throw new DrawingError('damaged');
    }
    return pngToText(changed);
  }
  const root = scanXml(picture);
  if (root.name !== 'svg') {
    throw new DrawingError('damaged');
  }
  const written = encodeAttribute(xml);
  const content = root.attributes.get('content');
  return applyEdits(picture, [content === undefined ? { from: root.named, to: root.named, text: ` content="${written}"` } : { from: content.from, to: content.to, text: written }]);
}

export interface DrawingPage {
  readonly name: string;
  /** The page as an `mxGraphModel`, unpacked. */
  readonly model: string;
}

interface PagePlace {
  /** What stands for the page in the XML. */
  readonly from: number;
  readonly to: number;
  readonly packed: boolean;
  /** `<diagram/>`: there is no text to exchange, only the whole element. */
  readonly element?: string;
}

export class DrawingFile {
  private constructor(
    readonly format: DrawingFormat,
    /** The file as it was read. */
    readonly text: string,
    private readonly xml: string,
    readonly pages: readonly DrawingPage[],
    private readonly places: readonly PagePlace[],
  ) {}

  static async read(path: string, text: string): Promise<DrawingFile> {
    const format = drawingFormat(path);
    if (format === null) {
      throw new DrawingError('no-drawing');
    }
    if (text.length > MAX_FILE_CHARS) {
      throw new DrawingError('too-large');
    }
    const xml = carriedXml(format, text);
    const root = scanXml(xml);
    if (root.name === 'mxGraphModel') {
      return new DrawingFile(format, text, xml, [{ name: '', model: xml.slice(root.from, root.to) }], [{ from: root.from, to: root.to, packed: false }]);
    }
    const diagrams = root.name === 'mxfile' ? root.children.filter(({ name }) => name === 'diagram') : [];
    if (diagrams.length === 0) {
      throw new DrawingError('no-drawing');
    }
    const pages: DrawingPage[] = [];
    let left = MAX_PAGE_BYTES;
    for (const diagram of diagrams) {
      const page = await readPage(xml, diagram, left);
      left -= page.model.length;
      pages.push(page);
    }
    return new DrawingFile(format, text, xml, pages, diagrams.map((diagram) => placeOf(xml, diagram)));
  }

  /** The drawing's XML with one page exchanged; packed again when it was. Every other page stays as it is written. */
  async withPage(index: number, model: string): Promise<string> {
    const place = this.places[index]!;
    const written = place.packed ? await packPage(model) : model;
    const text = place.element === undefined ? written : `${place.element.slice(0, place.element.lastIndexOf('/')).trimEnd()}>${written}</diagram>`;
    return applyEdits(this.xml, [{ from: place.from, to: place.to, text }]);
  }
}

/** One page as a file of its own: draw.io draws the first page of what it is given. */
export const pageAlone = (model: string): string => `<mxfile><diagram name="Page-1">${model}</diagram></mxfile>`;

async function readPage(xml: string, diagram: XmlElement, left: number): Promise<DrawingPage> {
  const name = diagram.attributes.get('name')?.value ?? '';
  const model = diagram.children.find((child) => child.name === 'mxGraphModel');
  if (model !== undefined) {
    return { name, model: xml.slice(model.from, model.to) };
  }
  const packed = innerText(xml, diagram).trim();
  return { name, model: packed === '' ? EMPTY_MODEL : await unpackPage(packed, Math.max(left, 1)) };
}

function placeOf(xml: string, diagram: XmlElement): PagePlace {
  const model = diagram.children.find((child) => child.name === 'mxGraphModel');
  if (model !== undefined) {
    return { from: model.from, to: model.to, packed: false };
  }
  return diagram.inner === null
    ? { from: diagram.from, to: diagram.to, packed: false, element: xml.slice(diagram.from, diagram.to) }
    : { ...diagram.inner, packed: innerText(xml, diagram).trim() !== '' };
}
