/** What a page shows and says, for a picture that is taken from it: its pictures, and every line of its text, the footer's too. */
import { attribute, decoded, partsOf, type PageTag } from './page-tags';

const MOST_PICTURES = 500;
const MOST_TEXT = 400_000;
/** After these a new line of the text begins. */
const LINES = new Set(['p', 'div', 'br', 'li', 'ul', 'ol', 'tr', 'td', 'th', 'table', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dt', 'dd', 'blockquote', 'pre']);

export interface PagePicture {
  /** The one to fetch: of several sizes the largest. */
  readonly address: string;
  /** Every address the page gives it. */
  readonly addresses: readonly string[];
  /** The words the page gives it: its description, or what stands under it. */
  readonly words: string;
}

export interface PageContent {
  /** Where the page was read, after what redirected to it. */
  readonly address: string;
  readonly pictures: readonly PagePicture[];
  readonly lines: readonly string[];
}

interface Sized {
  readonly address: string;
  readonly size: number;
}

/** The addresses of a `srcset`, each with its width or its density. */
const sizes = (said: string | null): readonly Sized[] =>
  (said ?? '').split(/,\s+|,(?=https?:)/).flatMap((one) => {
    const [address, size] = one.trim().split(/\s+/);
    return address === undefined || address === '' ? [] : [{ address, size: Number.parseFloat(size ?? '1') || 1 }];
  });

class PageReader {
  readonly pictures: PagePicture[] = [];
  private base: string;
  private hasBase = false;
  private sources: Sized[] = [];
  private text = '';
  /** The pictures since the last `figure`, which its words belong to. */
  private figure: { from: number; said: number } | null = null;

  constructor(address: string) {
    this.base = address;
  }

  words(text: string): void {
    this.text = this.text.length < MOST_TEXT ? this.text + decoded(text).replace(/\s+/g, ' ') : this.text;
  }

  tag(tag: PageTag): void {
    if (LINES.has(tag.name)) {
      this.text += '\n';
    }
    if (tag.closes) {
      this.closed(tag.name);
      return;
    }
    switch (tag.name) {
      case 'base':
        this.rebase(attribute(tag, 'href'));
        return;
      case 'meta':
        this.meta(tag);
        return;
      case 'source':
        this.sources.push(...sizes(attribute(tag, 'srcset')));
        return;
      case 'img':
        this.image(tag);
        return;
      case 'figure':
        this.figure = { from: this.pictures.length, said: -1 };
        return;
      case 'figcaption':
        this.figure = this.figure === null ? null : { ...this.figure, said: this.text.length };
        return;
      default:
    }
  }

  lines(): readonly string[] {
    return this.text.split('\n').map((line) => line.trim()).filter((line) => line !== '');
  }

  private closed(name: string): void {
    if (name === 'picture') {
      this.sources = [];
    }
    if (name === 'figcaption' && this.figure !== null && this.figure.said >= 0) {
      const said = this.text.slice(this.figure.said).replace(/\s+/g, ' ').trim();
      for (let at = this.figure.from; said !== '' && at < this.pictures.length; at++) {
        this.pictures[at] = { ...this.pictures[at]!, words: said };
      }
    }
    if (name === 'figure') {
      this.figure = null;
    }
  }

  private rebase(said: string | null): void {
    if (!this.hasBase && said !== null && URL.canParse(said, this.base)) {
      this.base = new URL(said, this.base).href;
      this.hasBase = true;
    }
  }

  /** The picture a page names for others to show. */
  private meta(tag: PageTag): void {
    const names = attribute(tag, 'property') ?? attribute(tag, 'name') ?? '';
    if (/^(?:og:image(?::(?:secure_)?url)?|twitter:image)$/i.test(names)) {
      this.add([{ address: attribute(tag, 'content') ?? '', size: 1 }], '');
    }
  }

  private image(tag: PageTag): void {
    // A page that loads its pictures late has an empty one in `src`.
    const plain = [{ address: attribute(tag, 'src') ?? '', size: 0 }, { address: attribute(tag, 'data-src') ?? '', size: 0.5 }];
    this.add([...plain, ...sizes(attribute(tag, 'srcset')), ...sizes(attribute(tag, 'data-srcset')), ...this.sources], attribute(tag, 'alt') ?? '');
  }

  private add(said: readonly Sized[], words: string): void {
    const found = said.flatMap(({ address, size }) => {
      const whole = address !== '' && URL.canParse(address, this.base) ? new URL(address, this.base) : null;
      return whole !== null && /^https?:$/.test(whole.protocol) ? [{ address: whole.href, size }] : [];
    });
    if (found.length === 0 || this.pictures.length >= MOST_PICTURES) {
      return;
    }
    const largest = found.reduce((best, one) => (one.size > best.size ? one : best));
    this.pictures.push({ address: largest.address, addresses: [...new Set(found.map(({ address }) => address))], words: words.replace(/\s+/g, ' ').trim() });
  }
}

/** The pictures and the lines of a page that was read at `address`. */
export function contentOf(html: string, address: string): PageContent {
  const reader = new PageReader(address);
  for (const part of partsOf(html)) {
    if (typeof part === 'string') {
      reader.words(part);
    } else {
      reader.tag(part);
    }
  }
  return { address, pictures: reader.pictures, lines: reader.lines() };
}
