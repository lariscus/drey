/**
 * An XML text with the place of every element and attribute in it, so that a drawing is changed by exchanging pieces of
 * its text: what is not touched stays as it is, byte for byte. No document type, no entities beside the built-in ones.
 */
import { DrawingError } from './drawing-error';

export interface XmlAttribute {
  /** The value as it reads. */
  readonly value: string;
  /** Where the written value stands, between the quotes. */
  readonly from: number;
  readonly to: number;
}

export interface XmlElement {
  readonly name: string;
  readonly attributes: ReadonlyMap<string, XmlAttribute>;
  readonly children: readonly XmlElement[];
  /** The whole element. */
  readonly from: number;
  readonly to: number;
  /** After the name in the open tag: where another attribute may go. */
  readonly named: number;
  /** What stands between its tags; null for `<a/>`. */
  readonly inner: { readonly from: number; readonly to: number } | null;
}

export interface TextEdit {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

const MAX_ELEMENTS = 200_000;
const MAX_DEPTH = 200;
const NAME = /[^\s/>=<"']+/y;
const SPACE = /\s*/y;
const NAMED: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

const damaged = (): DrawingError => new DrawingError('damaged');

function character(code: number): string {
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
}

/** Entities as characters; `more` knows names beside those of XML. */
export function decodeEntities(text: string, more: Readonly<Record<string, string>> = {}): string {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (written, hex?: string, decimal?: string, name?: string) => {
    if (name !== undefined) {
      return NAMED[name] ?? more[name] ?? written;
    }
    return character(hex === undefined ? Number.parseInt(decimal!, 10) : Number.parseInt(hex, 16));
  });
}

/** Characters XML cannot hold, in no form. */
export function withoutControls(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
}

/** The text as an attribute value between double quotes. */
export function encodeAttribute(text: string): string {
  const signs: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\n': '&#10;', '\r': '&#13;', '\t': '&#9;' };
  return text.replace(/[&<>"'\n\r\t]/g, (sign) => signs[sign]!);
}

/** Exchanges pieces of a text; the pieces do not overlap. */
export function applyEdits(text: string, edits: readonly TextEdit[]): string {
  let out = '';
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.from - b.from)) {
    out += text.slice(at, edit.from) + edit.text;
    at = edit.to;
  }
  return out + text.slice(at);
}

interface Open {
  readonly name: string;
  readonly attributes: Map<string, XmlAttribute>;
  readonly children: XmlElement[];
  readonly from: number;
  readonly named: number;
  readonly innerFrom: number;
}

class Scanner {
  private at = 0;
  private count = 0;
  private root: XmlElement | null = null;
  private readonly open: Open[] = [];

  constructor(private readonly text: string) {}

  scan(): XmlElement {
    while (this.at < this.text.length) {
      const tag = this.text.indexOf('<', this.at);
      const between = this.text.slice(this.at, tag === -1 ? undefined : tag);
      if (this.open.length === 0 && between.replace(/^\ufeff/, '').trim() !== '') {
        throw damaged();
      }
      if (tag === -1) {
        break;
      }
      this.at = tag;
      this.markup();
    }
    if (this.root === null || this.open.length > 0) {
      throw damaged();
    }
    return this.root;
  }

  private markup(): void {
    const { text, at } = this;
    if (text.startsWith('<!--', at)) {
      this.skipTo('-->');
    } else if (text.startsWith('<![CDATA[', at)) {
      this.skipTo(']]>');
    } else if (text.startsWith('<?', at)) {
      this.skipTo('?>');
    } else if (/^<!DOCTYPE\s+svg\s[^[>]*>/i.test(text.slice(at, at + 300))) {
      // The line draw.io writes over an SVG: it names a document type and defines nothing.
      this.skipTo('>');
    } else if (text[at + 1] === '/') {
      this.close();
    } else {
      this.start();
    }
  }

  private skipTo(end: string): void {
    const found = this.text.indexOf(end, this.at);
    if (found === -1) {
      throw damaged();
    }
    this.at = found + end.length;
  }

  private close(): void {
    const from = this.at;
    this.at += 2;
    const name = this.name();
    this.space();
    const top = this.open.pop();
    if (top === undefined || top.name !== name || this.text[this.at] !== '>') {
      throw damaged();
    }
    this.at += 1;
    this.done({ ...top, to: this.at, inner: { from: top.innerFrom, to: from } });
  }

  private start(): void {
    const from = this.at;
    this.at += 1;
    const name = this.name();
    const named = this.at;
    const attributes = this.attributes();
    this.count += 1;
    if (this.count > MAX_ELEMENTS || this.open.length > MAX_DEPTH) {
      throw new DrawingError('too-large');
    }
    if (this.text.startsWith('/>', this.at)) {
      this.at += 2;
      this.done({ name, attributes, children: [], from, named, to: this.at, inner: null });
      return;
    }
    if (this.text[this.at] !== '>') {
      throw damaged();
    }
    this.at += 1;
    this.open.push({ name, attributes, children: [], from, named, innerFrom: this.at });
  }

  private done(element: XmlElement): void {
    const parent = this.open.at(-1);
    if (parent !== undefined) {
      parent.children.push(element);
    } else if (this.root === null) {
      this.root = element;
    } else {
      throw damaged();
    }
  }

  private attributes(): Map<string, XmlAttribute> {
    const found = new Map<string, XmlAttribute>();
    for (;;) {
      this.space();
      const sign = this.text[this.at];
      if (sign === '>' || sign === '/' || sign === undefined) {
        return found;
      }
      const name = this.name();
      this.space();
      if (this.text[this.at] !== '=') {
        throw damaged();
      }
      this.at += 1;
      this.space();
      const quote = this.text[this.at];
      const from = this.at + 1;
      const to = quote === '"' || quote === "'" ? this.text.indexOf(quote, from) : -1;
      if (to === -1 || found.has(name)) {
        throw damaged();
      }
      const written = this.text.slice(from, to);
      if (written.includes('<')) {
        throw damaged();
      }
      found.set(name, { value: decodeEntities(written.replace(/\r\n|[\n\r\t]/g, ' ')), from, to });
      this.at = to + 1;
    }
  }

  private name(): string {
    NAME.lastIndex = this.at;
    const found = NAME.exec(this.text);
    if (found === null) {
      throw damaged();
    }
    this.at = NAME.lastIndex;
    return found[0];
  }

  private space(): void {
    SPACE.lastIndex = this.at;
    SPACE.exec(this.text);
    this.at = SPACE.lastIndex;
  }
}

/** The root element of `text`; throws a {@link DrawingError} for a text that is not whole. */
export function scanXml(text: string): XmlElement {
  return new Scanner(text).scan();
}

/** The text of an element that holds nothing but text. */
export function innerText(text: string, element: XmlElement): string {
  const { inner } = element;
  return inner === null ? '' : text.slice(inner.from, inner.to);
}
