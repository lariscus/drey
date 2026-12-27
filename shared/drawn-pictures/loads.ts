/**
 * What a note asks of the web when it is opened: the addresses its pictures are fetched from, and what its Mermaid
 * diagrams load. Read in the pieces the editor draws in (`live-preview/block-render.ts`), and once as a whole, for a
 * piece may read differently alone. A picture too many is no harm here; one overlooked asks its server.
 */
import MarkdownIt from 'markdown-it';
import type { SyntaxNodeRef } from '@lezer/common';
import { frontmatterEnd } from '../frontmatter-end';
import { noteTree } from '../link-syntax';
import { absorbedTableRuns, htmlRegions, realTableExtent, type Stretch } from '../markdown/drawn-blocks';
import { linkTarget, type Slice } from '../markdown/link-target';
import { applyExtendedMarkdown } from '../markdown/markdown-it-extended';
import { extractWikilinks } from '../wikilinks';
import { remoteAddress } from './address';
import { type Effort, htmlPictures } from './html-pictures';
import { mermaidLoads } from './mermaid-loads';

export interface NoteLoads {
  /** As often as they stand there. */
  readonly pictures: readonly string[];
  readonly diagrams: readonly string[];
}

const tables = new MarkdownIt({ html: false });
const regions = new MarkdownIt({ html: true });
applyExtendedMarkdown(tables);
applyExtendedMarkdown(regions);

/** The text with the line ends the editor gives it. */
const inEditor = (text: string): string => text.replace(/\r\n?/g, '\n');

interface Pieces {
  readonly targets: string[];
  readonly tables: Stretch[];
  readonly html: Stretch[];
  readonly diagrams: string[];
  readonly code: Stretch[];
}

export function loadsOf(note: string, effort: Effort): NoteLoads {
  effort.spend(note.length);
  const text = inEditor(note);
  const bodyFrom = frontmatterEnd(text);
  const slice: Slice = (from, to) => text.slice(from, to);
  const pieces = piecesOf(text, bodyFrom, slice);
  const drawn = (md: typeof tables, source: string): readonly string[] => {
    effort.spend(source.length);
    return htmlPictures(md.render(source), effort).flatMap(({ addresses }) => addresses);
  };
  return {
    pictures: [
      ...pieces.targets.flatMap((target) => remoteAddress(target) ?? []),
      ...embeds(text, bodyFrom, pieces.code),
      ...pieces.tables.flatMap(({ from, to }) => drawn(tables, slice(from, to))),
      ...htmlRegions(pieces.html, slice).flatMap(({ from, to }) => drawn(regions, slice(from, to))),
      ...drawn(regions, text.slice(bodyFrom)),
    ],
    diagrams: pieces.diagrams.flatMap((source) => mermaidLoads(source, effort)),
  };
}

function piecesOf(text: string, bodyFrom: number, slice: Slice): Pieces {
  const pieces: Pieces = { targets: [], tables: [], html: [], diagrams: [], code: [] };
  noteTree(text).iterate({
    enter: (node) => {
      if (node.name === 'Document') {
        return true;
      }
      if (/Code/.test(node.name)) {
        pieces.code.push({ from: node.from, to: node.to });
      }
      return node.from < bodyFrom ? node.to > bodyFrom : take(node, slice, pieces);
    },
  });
  return pieces;
}

/** Whether to look into the node as well. */
function take({ name, from, to, node }: SyntaxNodeRef, slice: Slice, pieces: Pieces): boolean {
  if (name === 'Image') {
    const target = slice(from, from + 3) === '![[' ? null : linkTarget(node, slice);
    pieces.targets.push(...(target === null ? [] : [slice(target.from, target.to)]));
  } else if (name === 'Table') {
    pieces.tables.push(...tablesIn(node, slice));
  } else if (name === 'HTMLBlock') {
    pieces.html.push({ from, to });
  } else if (name === 'FencedCode') {
    const [info, code] = [node.getChild('CodeInfo'), node.getChild('CodeText')];
    const language = info === null ? '' : slice(info.from, info.to).trim().split(/\s+/)[0]!.toLowerCase();
    pieces.diagrams.push(...(language === 'mermaid' && code !== null ? [slice(code.from, code.to)] : []));
  }
  return !/Code|HTMLBlock/.test(name);
}

type TableNode = SyntaxNodeRef['node'];

function tablesIn(table: TableNode, slice: Slice): readonly Stretch[] {
  const extent = realTableExtent(table);
  if (extent === null) {
    return [];
  }
  const lines = (first: TableNode, last: TableNode): Stretch => ({ from: lineStart(first.from, slice), to: last.to });
  return [lines(table, extent), ...absorbedTableRuns(table, extent.to).map((run) => lines(run[0]!, run.at(-1)!))];
}

/** A table in a quote or a list starts behind the marks of its line; the editor draws the whole line. */
function lineStart(at: number, slice: Slice): number {
  return slice(0, at).lastIndexOf('\n') + 1;
}

/** `![[https://...]]`. */
function embeds(text: string, bodyFrom: number, code: readonly Stretch[]): readonly string[] {
  return extractWikilinks(text)
    .filter(({ index }) => index > bodyFrom && text[index - 1] === '!' && !code.some(({ from, to }) => from < index && index <= to))
    .flatMap(({ target }) => remoteAddress(target) ?? []);
}
