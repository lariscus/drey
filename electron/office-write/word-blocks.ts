/** The blocks of a new Word document: paragraphs, headings, lists, tables, quotes and code, from the tokens of the Markdown. */
import type { Token } from 'markdown-it';
import { run, type InlineXml, type Left } from './word-inline';
import { BULLETS, deepest, LEVEL_INDENT, TEXT_WIDTH, type NumberedList } from './word-styles';

interface OpenList {
  /** The number of the list in the file. */
  readonly id: number;
  /** The item that began has no paragraph yet: the next one carries its sign. */
  fresh: boolean;
}

/** What the reader of the document finds in place of what Drey draws. */
const DRAWN: Readonly<Record<string, string>> = { mermaid: 'a diagram stands as its source text', map: 'a map stands as the text of its places' };
const BOLD = '<w:b/>';
const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: '\u00a0' };

const ofHtml = (html: string): string =>
  html
    .replace(/<!--[^]*?-->|<(script|style)\b[^]*?<\/\1\s*>/gi, '')
    .replace(/<br\b[^>]*>|<\/(?:p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#39|\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .trim();

export class BlockXml {
  readonly numbered: NumberedList[] = [];
  private readonly lists: OpenList[] = [];
  private quotes = 0;

  constructor(private readonly left: Left) {}

  /** `style`: of a paragraph that is nothing else, as in a footnote. `before`: a run in front of the first one. */
  of(tokens: readonly Token[], inline: InlineXml, { style, before = '' }: { readonly style?: string; readonly before?: string } = {}): string {
    let out = '';
    let lead = before;
    for (let at = 0; at < tokens.length; at += 1) {
      const token = tokens[at]!;
      if (token.type === 'table_open') {
        const end = tokens.findIndex((one, index) => index > at && one.type === 'table_close');
        out += this.table(tokens.slice(at + 1, end), inline);
        at = end;
      } else if (token.type === 'inline') {
        const text = lead + inline.of(token.children ?? []);
        lead = '';
        out += this.paragraph(text, this.styleOf(tokens[at - 1]) ?? style);
      } else {
        this.nested(token);
        out += this.leaf(token);
      }
    }
    return out;
  }

  private styleOf(opened: Token | undefined): string | undefined {
    return opened?.type === 'heading_open' ? `Heading${opened.tag.slice(1)}` : undefined;
  }

  /** Follows the lists and quotes that open and close. */
  private nested({ type, attrs }: Token): void {
    switch (type) {
      case 'bullet_list_open':
        this.lists.push({ id: BULLETS, fresh: false });
        break;
      case 'ordered_list_open': {
        const start = Number((attrs ?? []).find(([name]) => name === 'start')?.[1] ?? 1);
        this.lists.push({ id: BULLETS + this.numbered.push({ level: deepest(this.lists.length), start }), fresh: false });
        break;
      }
      case 'bullet_list_close':
      case 'ordered_list_close':
        this.lists.pop();
        break;
      case 'list_item_open':
        this.lists.at(-1)!.fresh = true;
        break;
      case 'blockquote_open':
      case 'callout_open':
        this.quotes += 1;
        break;
      case 'blockquote_close':
      case 'callout_close':
        this.quotes -= 1;
        break;
    }
  }

  private leaf({ type, content, info }: Token): string {
    switch (type) {
      case 'fence':
      case 'code_block': {
        const drawn = DRAWN[info.trim().split(/\s+/)[0]!.toLowerCase()];
        if (drawn !== undefined) {
          this.left.add(drawn);
        }
        return this.paragraph(run(content.replace(/\n$/, '')), 'Code');
      }
      case 'math_block':
        this.left.add('formulas stand as their TeX text');
        return this.paragraph(run(content));
      case 'html_block': {
        if (/<img\b/i.test(content)) {
          this.left.add('a picture written as HTML is missing');
        }
        // The title of a callout comes with a sign that is a picture on screen.
        const title = /^<p class="callout-title"><span class="callout-icon">[^<]*<\/span>([^]*)<\/p>$/.exec(content)?.[1];
        const text = ofHtml(title ?? content);
        return text === '' ? '' : this.paragraph(run(text, title === undefined ? [] : [BOLD]));
      }
      case 'hr':
        return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>';
      default:
        return '';
    }
  }

  private paragraph(runs: string, style?: string): string {
    const list = this.lists.at(-1);
    const level = deepest(this.lists.length - 1);
    const own = style ?? (list !== undefined ? 'ListParagraph' : this.quotes > 0 ? 'Quote' : undefined);
    const signed = list?.fresh === true;
    if (list !== undefined) {
      list.fresh = false;
    }
    const inside = list !== undefined && !signed ? (level + 1) * LEVEL_INDENT : list === undefined && this.quotes > 0 ? this.quotes * LEVEL_INDENT : 0;
    const settings =
      (own === undefined ? '' : `<w:pStyle w:val="${own}"/>`) +
      (signed ? `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${list.id}"/></w:numPr>` : '') +
      (inside === 0 ? '' : `<w:ind w:left="${inside}"/>`);
    return `<w:p>${settings === '' ? '' : `<w:pPr>${settings}</w:pPr>`}${runs}</w:p>`;
  }

  private table(tokens: readonly Token[], inline: InlineXml): string {
    const columns = tokens.slice(0, tokens.findIndex(({ type }) => type === 'tr_close')).filter(({ type }) => type === 'th_open').length;
    const width = Math.floor(TEXT_WIDTH / Math.max(1, columns));
    const side = (name: string): string => `<w:${name} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`;
    let out =
      `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(side).join('')}</w:tblBorders>` +
      `<w:tblCellMar><w:top w:w="50" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="50" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(columns)}</w:tblGrid>`;
    tokens.forEach((token, at) => {
      if (token.type === 'tr_open') {
        out += tokens[at - 1]?.type === 'thead_open' ? '<w:tr><w:trPr><w:tblHeader/></w:trPr>' : '<w:tr>';
      } else if (token.type === 'tr_close') {
        out += '</w:tr>';
      } else if (token.type === 'inline') {
        const cell = tokens[at - 1]!;
        const head = cell.type === 'th_open';
        const align = /center|right/.exec(String(cell.attrGet('style') ?? ''))?.[0];
        out +=
          `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''}</w:tcPr><w:p><w:pPr><w:spacing w:after="0"/>` +
          `${align === undefined ? '' : `<w:jc w:val="${align}"/>`}</w:pPr>${inline.of(token.children ?? [], head ? [BOLD] : [])}</w:p></w:tc>`;
      }
    });
    // Two tables without a paragraph between them would become one.
    return `${out}</w:tbl><w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>`;
  }
}
