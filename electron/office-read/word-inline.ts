/** What stands inside a paragraph of a Word file, as pieces: text and its look, links, fields, notes, comments and changes. */
import type { WordNotes } from './word-notes';
import { HIDDEN, oneLine, type Piece } from './word-pieces';
import { allBelow, childOf, childrenOf, descendant, isOn, nodesOf, textOf, type XmlNode } from './xml';

/** What the pieces inside an element share. */
type Shared = Omit<Piece, 'text' | 'ours'>;

/** A field between its beginning and its end: what it is told, then what it shows. */
interface Field {
  told: string;
  shows: boolean;
}

const CHANGES: Readonly<Record<string, string>> = { ins: 'inserted', del: 'deleted', moveTo: 'moved here', moveFrom: 'moved away from here' };
const SIGNS: Readonly<Record<string, string>> = { tab: '\t', br: '\n', cr: '\n', noBreakHyphen: '-', ptab: '\t' };
/** Not shown, or shown twice: the second reading for older programs, and how a formatting was before. */
const SKIPPED: ReadonlySet<string> = new Set(['Fallback', 'pPr', 'rPr', 'sdtPr', 'sdtEndPr', 'pPrChange', 'rPrChange', 'ruby', 'fldData']);

const linkOf = (told: string): string | undefined => /^\s*HYPERLINK\s+"([^"]+)"/i.exec(told)?.[1];

export class WordInline {
  /** Fields may go on over several paragraphs. */
  private readonly fields: Field[] = [];

  constructor(
    /** Where a link of the part leads, by its id. */
    private readonly addressOf: (id: string) => string | undefined,
    private readonly notes: WordNotes,
    /** The paragraphs of a text box, as one line. */
    private readonly boxed: (box: XmlNode) => string,
  ) {}

  piecesOf(node: XmlNode, shared: Shared = {}): Piece[] {
    return nodesOf(node).flatMap((child) => this.one(child, shared));
  }

  private one(node: XmlNode, shared: Shared): Piece[] {
    const { name, attributes } = node;
    const change = CHANGES[name];
    if (change !== undefined) {
      return this.piecesOf(node, { ...shared, mark: `${change} by ${oneLine(attributes['author'] ?? '') || 'someone'}` });
    }
    switch (name) {
      case 'r':
        return this.run(node, shared);
      case 'hyperlink': {
        const link = this.addressOf(attributes['id'] ?? '');
        return this.piecesOf(node, link === undefined ? shared : { ...shared, link });
      }
      case 'fldSimple': {
        const link = linkOf(attributes['instr'] ?? '');
        return this.piecesOf(node, link === undefined ? shared : { ...shared, link });
      }
      case 'commentRangeStart':
        this.notes.begin(attributes['id'] ?? '');
        return [];
      case 'commentRangeEnd':
        this.notes.end(attributes['id'] ?? '');
        return [];
      default:
        return SKIPPED.has(name) ? [] : (this.formula(node, shared) ?? this.piecesOf(node, shared));
    }
  }

  /** The parts of a formula that would read wrong one after the other. */
  private formula(node: XmlNode, shared: Shared): Piece[] | null {
    const part = (name: string): Piece[] => this.piecesOf(childOf(node, name) ?? node, shared);
    const sign = (text: string): Piece => ({ ...shared, text });
    switch (node.name) {
      case 'f':
        return [sign('('), ...part('num'), sign(')/('), ...part('den'), sign(')')];
      case 'sSup':
        return [...part('e'), sign('^('), ...part('sup'), sign(')')];
      case 'sSub':
        return [...part('e'), sign('_('), ...part('sub'), sign(')')];
      case 'rad':
        return [sign('√('), ...part('e'), sign(')')];
      default:
        return null;
    }
  }

  private run(run: XmlNode, shared: Shared): Piece[] {
    const look = childOf(run, 'rPr');
    const field = this.fields.at(-1);
    const link = shared.link ?? (field?.shows === true ? linkOf(field.told) : undefined);
    const own: Shared = {
      ...shared,
      ...(link === undefined ? {} : { link }),
      ...(isOn(look, 'b') ? { bold: true } : {}),
      ...(isOn(look, 'i') ? { italic: true } : {}),
      ...(isOn(look, 'strike') || isOn(look, 'dstrike') ? { struck: true } : {}),
      ...(isOn(look, 'vanish') && shared.mark === undefined ? { mark: HIDDEN } : {}),
    };
    return nodesOf(run).flatMap((child) => this.inRun(child, own));
  }

  private inRun(node: XmlNode, own: Shared): Piece[] {
    if (this.told(node)) {
      return [];
    }
    const { name, attributes } = node;
    if (name === 't' || name === 'delText') {
      const text = textOf(node);
      this.notes.heard(text);
      return [{ ...own, text }];
    }
    const sign = SIGNS[name];
    if (sign !== undefined) {
      return attributes['type'] === 'page' || attributes['type'] === 'column' ? [] : [{ ...own, text: sign }];
    }
    const ours = this.reference(name, attributes['id'] ?? '') ?? this.object(node);
    return ours !== null ? [{ ...(own.mark === undefined ? {} : { mark: own.mark }), text: ours, ours: true }] : SKIPPED.has(name) ? [] : this.piecesOf(node, own);
  }

  /** Follows the fields; whether `node` belongs to what one is told and is not shown. */
  private told(node: XmlNode): boolean {
    const field = this.fields.at(-1);
    if (node.name === 'instrText' || node.name === 'delInstrText') {
      if (field !== undefined) {
        field.told += textOf(node);
      }
      return true;
    }
    if (node.name !== 'fldChar') {
      return field?.shows === false;
    }
    switch (node.attributes['fldCharType']) {
      case 'begin':
        this.fields.push({ told: '', shows: false });
        break;
      case 'separate':
        if (field !== undefined) {
          field.shows = true;
        }
        break;
      default:
        this.fields.pop();
    }
    return true;
  }

  private reference(name: string, id: string): string | null {
    switch (name) {
      case 'commentReference':
        return this.notes.comment(id);
      case 'footnoteReference':
      case 'endnoteReference':
        return this.notes.note(name, id);
      default:
        return null;
    }
  }

  private object(node: XmlNode): string | null {
    if (!['drawing', 'pict', 'object', 'AlternateContent'].includes(node.name)) {
      return null;
    }
    // The first way of showing it is for the programs of today.
    const shown = node.name === 'AlternateContent' ? (childrenOf(node, 'Choice')[0] ?? childOf(node, 'Fallback')) : node;
    const boxes = allBelow(shown, 'txbxContent');
    if (boxes.length > 0) {
      return boxes.map((box) => this.boxed(box)).filter((text) => text !== '').map((text) => `[text box: ${text}]`).join(' ');
    }
    const about = oneLine(descendant(shown, 'docPr')?.attributes['descr'] ?? '');
    const kind = descendant(shown, 'chart') !== undefined ? 'chart' : descendant(shown, 'OLEObject') !== undefined ? 'embedded object' : descendant(shown, 'pic') !== undefined || descendant(shown, 'imagedata') !== undefined ? 'picture' : null;
    return kind === null ? (node.name === 'AlternateContent' ? null : '') : `[${kind}${about === '' ? '' : `: ${about}`}]`;
  }
}
