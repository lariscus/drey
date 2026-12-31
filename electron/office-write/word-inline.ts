/** The text inside a paragraph of a new Word document: looks, links, pictures, footnotes. */
import type { Token } from 'markdown-it';
import { parseImageEmbed } from '../../shared/image-embed';
import { spanColorClass, SPAN_COLORS } from '../../shared/markdown/color-span';
import { xmlText, type Relations } from './parts';
import type { WordPictures } from './word-pictures';

/** What of the note a Word document shows as text only; each is told once. */
export type Left = Set<string>;

export interface InlineParts {
  readonly pictures: WordPictures;
  readonly left: Left;
  /** The run that points to a footnote; null inside a footnote, which holds none. */
  readonly footnote: ((note: number) => string) | null;
}

const COLORS: Readonly<Record<(typeof SPAN_COLORS)[number], string>> = { red: 'C00000', orange: 'C55A11', yellow: '806000', green: '2E7D32', blue: '1F5FBF', purple: '7030A0', muted: '6B6B6B' };
const LOOKS: Readonly<Record<string, string>> = {
  strong: '<w:b/>',
  em: '<w:i/>',
  s: '<w:strike/>',
  mark: '<w:highlight w:val="yellow"/>',
  sub: '<w:vertAlign w:val="subscript"/>',
  sup: '<w:vertAlign w:val="superscript"/>',
  link: '',
};
/** The order the format wants them in. */
const ORDER = ['<w:rStyle', '<w:b/>', '<w:i/>', '<w:strike/>', '<w:color', '<w:highlight', '<w:vertAlign'];

/** A run of text; a new line and a tab have elements of their own. */
export function run(text: string, looks: readonly string[] = []): string {
  const sorted = [...new Set(looks)].filter((look) => look !== '').sort((a, b) => ORDER.findIndex((one) => a.startsWith(one)) - ORDER.findIndex((one) => b.startsWith(one)));
  const parts = text.split(/(\n|\t)/).map((part) => (part === '\n' ? '<w:br/>' : part === '\t' ? '<w:tab/>' : part === '' ? '' : `<w:t xml:space="preserve">${xmlText(part)}</w:t>`));
  return text === '' ? '' : `<w:r>${sorted.length === 0 ? '' : `<w:rPr>${sorted.join('')}</w:rPr>`}${parts.join('')}</w:r>`;
}

/** An address Word can follow from any computer; null: a place in the notes, or nothing Word knows. */
function outside(href: string): string | null {
  try {
    const url = new URL(href);
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** `[[Note|its name here]]` reads as its name: Word has nowhere to lead to. */
function withoutWikilinks(text: string, left: Left): string {
  return text.replace(/(!?)\[\[([^\][|\n]+)(?:\\?\|([^\][\n]*))?\]\]/g, (_all, embeds: string, target: string, alias?: string) => {
    left.add(embeds === '' ? 'links to other notes stand as plain text' : 'an embedded note stands as its name');
    return alias ?? target;
  });
}

export class InlineXml {
  constructor(
    private readonly parts: InlineParts,
    private readonly relations: Relations,
  ) {}

  /** `always`: a look each piece has, such as bold in the head of a table. */
  of(tokens: readonly Token[], always: readonly string[] = []): string {
    const looks = [...always];
    let out = '';
    let linked = false;
    for (const token of tokens) {
      const kind = token.type.replace(/_(?:open|close)$/, '');
      if (kind === 'link') {
        const address = token.nesting === 1 ? outside(String(token.attrGet('href') ?? '')) : null;
        if (address !== null) {
          out += `<w:hyperlink r:id="${this.relations.add('hyperlink', address, true)}">`;
          looks.push('<w:rStyle w:val="Hyperlink"/>');
          linked = true;
        } else if (token.nesting === 1) {
          this.parts.left.add('links to other notes stand as plain text');
        } else if (linked) {
          out += '</w:hyperlink>';
          looks.splice(looks.lastIndexOf('<w:rStyle w:val="Hyperlink"/>'), 1);
          linked = false;
        }
      } else if (token.nesting === 1) {
        looks.push(token.type === 'color_span_open' ? colorOf(token) : (LOOKS[kind] ?? ''));
      } else if (token.nesting === -1) {
        looks.pop();
      } else {
        out += this.leaf(token, looks);
      }
    }
    return out;
  }

  private leaf(token: Token, looks: readonly string[]): string {
    const { left, pictures, footnote } = this.parts;
    switch (token.type) {
      case 'text':
      case 'text_special':
      case 'emoji':
        return run(withoutWikilinks(token.content, left), looks);
      case 'softbreak':
        return run(' ', looks);
      case 'hardbreak':
        return run('\n', looks);
      case 'code_inline':
        return run(token.content, [...looks.filter((look) => !look.startsWith('<w:rStyle')), '<w:rStyle w:val="CodeText"/>']);
      case 'math_inline':
        left.add('formulas stand as their TeX text');
        return run(token.content, looks);
      case 'html_inline':
        return /^<br\b/i.test(token.content) ? run('\n', looks) : this.html(token.content);
      case 'image': {
        const embed = parseImageEmbed(token.content);
        return pictures.run(String(token.attrGet('src') ?? ''), embed, this.relations) ?? run(embed.alt, looks);
      }
      case 'footnote_ref':
        return footnote?.((token.meta as { readonly id: number }).id) ?? '';
      default:
        return run(token.content, looks);
    }
  }

  private html(tag: string): string {
    if (/^<img\b/i.test(tag)) {
      this.parts.left.add('a picture written as HTML is missing');
    }
    return '';
  }
}

const colorOf = (token: Token): string => {
  const color = SPAN_COLORS.find((one) => token.attrGet('class') === spanColorClass(one));
  return color === undefined ? '' : `<w:color w:val="${COLORS[color]}"/>`;
};
