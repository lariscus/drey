/** The parts of a new Word document that are the same for each: its styles, and the two patterns of its lists. */
import { XML } from './parts';

export const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
/** How wide the text is on an A4 page with 2.5 cm around it, in twentieths of a point. */
export const TEXT_WIDTH = 9070;
/** How far each level of a list stands in. */
export const LEVEL_INDENT = 425;
export const BULLETS = 1;
/** Bullets have the first list; the numbered ones each their own. */
const [BULLET_PATTERN, NUMBER_PATTERN] = [0, 1];
const LEVELS = 9;

interface StyleLook {
  readonly paragraph?: string;
  readonly text?: string;
  readonly basedOn?: string;
  readonly next?: string;
}

function style(id: string, name: string, { paragraph = '', text = '', basedOn = 'Normal', next }: StyleLook, kind = 'paragraph'): string {
  return (
    `<w:style w:type="${kind}" w:styleId="${id}"><w:name w:val="${name}"/>${kind === 'paragraph' ? `<w:basedOn w:val="${basedOn}"/>` : ''}` +
    `${next === undefined ? '' : `<w:next w:val="${next}"/>`}<w:qFormat/>${paragraph === '' ? '' : `<w:pPr>${paragraph}</w:pPr>`}${text === '' ? '' : `<w:rPr>${text}</w:rPr>`}</w:style>`
  );
}

const HEADING_SIZES = [36, 30, 26, 24, 22, 22];

const headings = HEADING_SIZES.map((size, at) =>
  style(`Heading${at + 1}`, `heading ${at + 1}`, {
    paragraph: `<w:keepNext/><w:keepLines/><w:spacing w:before="${at === 0 ? 360 : 240}" w:after="80"/><w:outlineLvl w:val="${at}"/>`,
    text: `<w:b/><w:color w:val="1F3864"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>`,
    next: 'Normal',
  }),
).join('');

export const STYLES =
  `${XML}<w:styles xmlns:w="${WORD}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault>` +
  '<w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  headings +
  style('ListParagraph', 'List Paragraph', { paragraph: '<w:spacing w:after="60"/>' }) +
  style('Quote', 'Quote', { paragraph: '<w:pBdr><w:left w:val="single" w:sz="18" w:space="10" w:color="BFBFBF"/></w:pBdr>', text: '<w:color w:val="404040"/>' }) +
  style('Code', 'Code', { paragraph: '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:spacing w:line="240" w:lineRule="auto"/>', text: '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/>' }) +
  style('FootnoteText', 'footnote text', { paragraph: '<w:spacing w:after="0"/>', text: '<w:sz w:val="18"/>' }) +
  style('CodeText', 'Code Text', { text: '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' }, 'character') +
  style('Hyperlink', 'Hyperlink', { text: '<w:color w:val="0563C1"/><w:u w:val="single"/>' }, 'character') +
  style('FootnoteReference', 'footnote reference', { text: '<w:vertAlign w:val="superscript"/>' }, 'character') +
  '</w:styles>';

function pattern(id: number, level: (at: number) => string): string {
  const levels = Array.from({ length: LEVELS }, (_, at) => `<w:lvl w:ilvl="${at}"><w:start w:val="1"/>${level(at)}<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${(at + 1) * LEVEL_INDENT}" w:hanging="${LEVEL_INDENT}"/></w:pPr></w:lvl>`);
  return `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${levels.join('')}</w:abstractNum>`;
}

/** A numbered list of the document: where it stands, and what it begins with. */
export interface NumberedList {
  readonly level: number;
  readonly start: number;
}

export const deepest = (level: number): number => Math.min(level, LEVELS - 1);

export function numberingXml(numbered: readonly NumberedList[]): string {
  const lists = numbered.map(({ level, start }, at) => `<w:num w:numId="${BULLETS + 1 + at}"><w:abstractNumId w:val="${NUMBER_PATTERN}"/><w:lvlOverride w:ilvl="${level}"><w:startOverride w:val="${start}"/></w:lvlOverride></w:num>`);
  return (
    `${XML}<w:numbering xmlns:w="${WORD}">` +
    pattern(BULLET_PATTERN, (at) => `<w:numFmt w:val="bullet"/><w:lvlText w:val="${['•', '◦', '▪'][at % 3]}"/>`) +
    pattern(NUMBER_PATTERN, (at) => `<w:numFmt w:val="decimal"/><w:lvlText w:val="%${at + 1}."/>`) +
    `<w:num w:numId="${BULLETS}"><w:abstractNumId w:val="${BULLET_PATTERN}"/></w:num>${lists.join('')}</w:numbering>`
  );
}
