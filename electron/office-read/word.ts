/**
 * A Word document as Markdown: headings, paragraphs, lists with the numbers Word shows, tables, notes. Comments and
 * changes that are not accepted stand where they belong, each in brackets that say what it is and of whom.
 */
import type { OfficePackage, Relation } from './office-package';
import { WordInline } from './word-inline';
import { WordLists } from './word-lists';
import { WordNotes } from './word-notes';
import { markdownOf, type Piece } from './word-pieces';
import { childOf, childrenOf, nodesOf, valueOf, type XmlNode } from './xml';

interface Block {
  readonly text: string;
  /** Lines of one list stand without an empty line between them. */
  readonly inList?: true;
}

const spaces = (text: string): string => text.replace(/[ \t\u00a0]*\n[ \t]*/g, '\n').trim();

class WordText {
  changes = 0;
  readonly notes: WordNotes;
  private readonly lists: WordLists;

  constructor(
    private readonly file: OfficePackage,
    private readonly relations: ReadonlyMap<string, Relation>,
  ) {
    const part = (type: string): XmlNode | undefined => nodesOf(file.related(relations, type) ?? undefined)[0];
    const byId = (root: XmlNode | undefined, name: string): Map<string, XmlNode> => new Map(childrenOf(root, name).map((node) => [node.attributes['id'] ?? '', node]));
    this.lists = new WordLists(part('styles'), part('numbering'));
    const texts = { footnoteReference: byId(part('footnotes'), 'footnote'), endnoteReference: byId(part('endnotes'), 'endnote') };
    this.notes = new WordNotes(byId(part('comments'), 'comment'), texts, (note) => this.lineOf(note, relations));
  }

  private inlineOf(relations: ReadonlyMap<string, Relation>): WordInline {
    const addressOf = (id: string): string | undefined => {
      const found = relations.get(id);
      return found?.outside === true ? found.target : undefined;
    };
    return new WordInline(addressOf, this.notes, (box) => this.lineOf(box, relations));
  }

  /** All blocks below `node` as one line. */
  private lineOf(node: XmlNode, relations: ReadonlyMap<string, Relation>): string {
    return this.blocks(node, this.inlineOf(relations)).map(({ text }) => text.replace(/\s*\n\s*/g, ' ')).join(' ').trim();
  }

  private written(pieces: readonly Piece[]): string {
    return spaces(markdownOf(pieces, () => (this.changes += 1)));
  }

  private paragraph(node: XmlNode, inline: WordInline): Block[] {
    const properties = childOf(node, 'pPr');
    const heading = this.lists.headingOf(properties);
    const pieces = inline.piecesOf(node);
    const text = this.written(heading === null ? pieces : pieces.map(({ bold: _bold, ...piece }) => piece));
    if (text === '') {
      return [];
    }
    const sign = this.lists.signOf(properties);
    const before = sign === null || sign.sign === '' ? '' : `${sign.sign} `;
    if (heading !== null) {
      return [{ text: `${'#'.repeat(heading)} ${before}${text.replace(/\n/g, ' ')}` }];
    }
    if (sign === null) {
      return [{ text: text.replace(/\n/g, '  \n') }];
    }
    const deep = '  '.repeat(sign.level);
    return [{ text: `${deep}${before}${text.replace(/\n/g, `\n${deep}  `)}`, inList: true }];
  }

  private cell(cell: XmlNode, inline: WordInline): string[] {
    const settings = childOf(cell, 'tcPr');
    const width = Math.min(Number(valueOf(settings, 'gridSpan') ?? 1) || 1, 64);
    const merged = childOf(settings, 'vMerge');
    const goesOn = merged !== undefined && merged.attributes['val'] !== 'restart';
    const text = goesOn ? '' : this.blocks(cell, inline).map((block) => block.text.trim().replace(/\s*\n\s*/g, '<br>')).join('<br>');
    return [text.replace(/\|/g, '\\|'), ...Array.from({ length: width - 1 }, () => '')];
  }

  private table(node: XmlNode, inline: WordInline): Block[] {
    const rows = below(node, 'tr').map((row) => {
      const settings = childOf(row, 'trPr');
      const change = childOf(settings, 'ins') !== undefined ? 'inserted' : childOf(settings, 'del') !== undefined ? 'deleted' : null;
      const cells = below(row, 'tc').flatMap((cell) => this.cell(cell, inline));
      if (change === null) {
        return cells;
      }
      this.changes += 1;
      return [`[row ${change}] ${cells[0] ?? ''}`.trim(), ...cells.slice(1)];
    });
    const width = Math.max(0, ...rows.map((row) => row.length));
    if (width === 0) {
      return [];
    }
    const line = (row: readonly string[]): string => `| ${Array.from({ length: width }, (_, at) => row[at] ?? '').join(' | ')} |`;
    return [{ text: [line(rows[0]!), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n') }];
  }

  blocks(node: XmlNode, inline: WordInline = this.inlineOf(this.relations)): Block[] {
    return nodesOf(node).flatMap((child) => {
      switch (child.name) {
        case 'p':
          return this.paragraph(child, inline);
        case 'tbl':
          return this.table(child, inline);
        case 'sectPr':
        case 'tcPr':
        case 'sdtPr':
        case 'Fallback':
          return [];
        default:
          return this.blocks(child, inline);
      }
    });
  }

  /** The words above and below the pages, each once. */
  margins(): string[] {
    const found = [...this.relations.values()].flatMap(({ type, target }) => {
      const root = type === 'header' || type === 'footer' ? nodesOf(this.file.tree(target) ?? undefined)[0] : undefined;
      const text = root === undefined ? '' : this.lineOf(root, this.file.relations(target));
      return text === '' ? [] : [`${type === 'header' ? 'Page header' : 'Page footer'}: ${text}`];
    });
    return [...new Set(found)];
  }
}

/** The elements called `name` below `node`, also inside a form field or a change, but none inside another table. */
function below(node: XmlNode, name: string): XmlNode[] {
  return nodesOf(node).flatMap((child) => (child.name === name ? [child] : ['sdt', 'sdtContent', 'customXml', 'ins', 'del'].includes(child.name) ? below(child, name) : []));
}

function joined(blocks: readonly Block[]): string {
  return blocks.map(({ text, inList }, at) => (at === 0 ? '' : inList === true && blocks[at - 1]!.inList === true ? '\n' : '\n\n') + text).join('');
}

export function readWord(file: OfficePackage, part: string, root: XmlNode): { readonly text: string; readonly comments: number; readonly changes: number } {
  const word = new WordText(file, file.relations(part));
  const body = joined(word.blocks(childOf(root, 'body')!));
  const end = [...word.notes.atEnd(), ...word.margins()];
  return { text: [body, ...end].filter((text) => text !== '').join('\n\n'), comments: word.notes.commentCount, changes: word.changes };
}
