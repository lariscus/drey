/** A new Word document from Markdown, as Drey's other exports read it. */
import MarkdownIt, { type Token } from 'markdown-it';
import type { MadeOffice, NewWord } from '../../shared/office-files';
import { splitFrontmatter } from '../../shared/frontmatter';
import { applyExtendedMarkdown } from '../../shared/markdown/markdown-it-extended';
import { replaceTaskMarkers, rewriteEmbedWikilinks } from '../../shared/pdf-html';
import { OFFICE_RELATIONS, officeFile, Relations, XML, type Part } from './parts';
import { BlockXml } from './word-blocks';
import { InlineXml, run, type Left } from './word-inline';
import { WordPictures } from './word-pictures';
import { numberingXml, STYLES, WORD } from './word-styles';

const TYPES = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
const NAMES = `xmlns:w="${WORD}" xmlns:r="${OFFICE_RELATIONS}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"`;
/** A4 with 2.5 cm around the text. */
const PAGE = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>';
/** Word keeps the first two for the lines above the notes. */
const LINES = '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>';
const MARK = '<w:rStyle w:val="FootnoteReference"/>';

function tokensOf(markdown: string): Token[] {
  const md = new MarkdownIt({ html: true });
  applyExtendedMarkdown(md, { footnotes: true });
  return md.parse(replaceTaskMarkers(rewriteEmbedWikilinks(splitFrontmatter(markdown).body)), {});
}

/** The text and, by their number, the footnotes, which stand behind it. */
function split(tokens: readonly Token[]): { readonly body: readonly Token[]; readonly notes: ReadonlyMap<number, readonly Token[]> } {
  const from = tokens.findIndex(({ type }) => type === 'footnote_block_open');
  const notes = new Map<number, Token[]>();
  let open: Token[] | null = null;
  for (const token of from < 0 ? [] : tokens.slice(from)) {
    if (token.type === 'footnote_open') {
      open = [];
      notes.set((token.meta as { readonly id: number }).id, open);
    } else {
      open?.push(token);
    }
  }
  return { body: from < 0 ? tokens : tokens.slice(0, from), notes };
}

const addressesIn = (tokens: readonly Token[]): string[] => tokens.flatMap((token) => [...(token.type === 'image' ? [String(token.attrGet('src') ?? '')] : []), ...addressesIn(token.children ?? [])]);

export async function wordFile({ markdown, title, picture }: NewWord): Promise<MadeOffice> {
  const tokens = tokensOf(markdown);
  const { body, notes } = split(tokens);
  const left: Left = new Set();
  const pictures = new WordPictures();
  await pictures.load(addressesIn(tokens), picture, left);

  const [relations, noteRelations] = [new Relations(), new Relations()];
  ['styles', 'numbering', 'footnotes'].forEach((part) => relations.add(part, `${part}.xml`));
  // Each mark has a note of its own: Word knows no two marks for one.
  const marks: number[] = [];
  const footnote = (note: number): string => `<w:r><w:rPr>${MARK}</w:rPr><w:footnoteReference w:id="${marks.push(note)}"/></w:r>`;
  const blocks = new BlockXml(left);
  const text = blocks.of(body, new InlineXml({ pictures, left, footnote }, relations));
  const inNotes = new InlineXml({ pictures, left, footnote: null }, noteRelations);
  const before = `<w:r><w:rPr>${MARK}</w:rPr><w:footnoteRef/></w:r>${run(' ')}`;
  const noted = marks.map((note, at) => `<w:footnote w:id="${at + 1}">${blocks.of(notes.get(note) ?? [], inNotes, { style: 'FootnoteText', before }) || `<w:p>${before}</w:p>`}</w:footnote>`).join('');

  const parts: Part[] = [
    { name: 'word/document.xml', type: `${TYPES}.document.main+xml`, data: `${XML}<w:document ${NAMES}><w:body>${text}${PAGE}</w:body></w:document>` },
    { name: 'word/_rels/document.xml.rels', data: relations.xml() },
    { name: 'word/styles.xml', type: `${TYPES}.styles+xml`, data: STYLES },
    { name: 'word/numbering.xml', type: `${TYPES}.numbering+xml`, data: numberingXml(blocks.numbered) },
    { name: 'word/footnotes.xml', type: `${TYPES}.footnotes+xml`, data: `${XML}<w:footnotes ${NAMES}>${LINES}${noted}</w:footnotes>` },
    ...(noteRelations.empty ? [] : [{ name: 'word/_rels/footnotes.xml.rels', data: noteRelations.xml() }]),
    ...pictures.parts(),
  ];
  return { bytes: officeFile('word/document.xml', title, parts), left: [...left] };
}
