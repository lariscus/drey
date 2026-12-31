/**
 * Reads the XML of an Office file. Names come without their prefix, because every program chooses its own. A document
 * type is refused: no Office file has one, and with it go all entities a file could define, from others or without end.
 */
const NAME = /<([^\s/>]+)/y;
const ATTRIBUTE = /\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const END = /\s*(\/?)>/y;
const ENTITY = /&(?:#(\d+)|#x([\da-f]+)|(lt|gt|amp|quot|apos));/gi;
const NAMED: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export class XmlError extends Error {}

export type Attributes = Readonly<Record<string, string>>;

export interface XmlEvents {
  open(name: string, attributes: Attributes): void;
  text(text: string): void;
  close(name: string): void;
}

const codePoint = (code: number): string => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '');

const decoded = (text: string): string =>
  text.includes('&') ? text.replace(ENTITY, (_all, decimal?: string, hex?: string, name?: string) => (name !== undefined ? NAMED[name.toLowerCase()]! : codePoint(decimal !== undefined ? Number(decimal) : parseInt(hex!, 16)))) : text;

const bare = (name: string): string => name.slice(name.indexOf(':') + 1);

/** What `pattern` finds exactly at `at`. */
function found(pattern: RegExp, xml: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(xml);
}

/** The place behind `mark`. */
function behind(xml: string, mark: string, from: number): number {
  const at = xml.indexOf(mark, from);
  if (at < 0) {
    throw new XmlError('it ends too early');
  }
  return at + mark.length;
}

/** The place behind a comment, an instruction or a marked text at `at`; null: an element stands there. */
function aside(xml: string, at: number, on: XmlEvents): number | null {
  if (xml.startsWith('<?', at)) {
    return behind(xml, '?>', at);
  }
  if (xml[at + 1] !== '!') {
    return null;
  }
  if (xml.startsWith('<!--', at)) {
    return behind(xml, '-->', at);
  }
  if (xml.startsWith('<![CDATA[', at)) {
    const end = behind(xml, ']]>', at);
    on.text(xml.slice(at + 9, end - 3));
    return end;
  }
  throw new XmlError('it has a document type');
}

function element(xml: string, at: number, on: XmlEvents): number {
  const name = found(NAME, xml, at);
  if (name === null) {
    throw new XmlError('an element has no name');
  }
  let next = NAME.lastIndex;
  const attributes: Record<string, string> = Object.create(null) as Record<string, string>;
  for (let one = found(ATTRIBUTE, xml, next); one !== null; one = found(ATTRIBUTE, xml, next)) {
    next = ATTRIBUTE.lastIndex;
    attributes[bare(one[1]!)] = decoded(one[2] ?? one[3] ?? '');
  }
  const end = found(END, xml, next);
  if (end === null) {
    throw new XmlError('an element does not end');
  }
  const own = bare(name[1]!);
  on.open(own, attributes);
  if (end[1] === '/') {
    on.close(own);
  }
  return END.lastIndex;
}

export function readXml(xml: string, on: XmlEvents): void {
  let at = 0;
  for (let tag = xml.indexOf('<'); tag >= 0; tag = xml.indexOf('<', at)) {
    if (tag > at) {
      on.text(decoded(xml.slice(at, tag)));
    }
    if (xml[tag + 1] === '/') {
      at = behind(xml, '>', tag);
      on.close(bare(xml.slice(tag + 2, at - 1).trimEnd()));
    } else {
      at = aside(xml, tag, on) ?? element(xml, tag, on);
    }
  }
}

export interface XmlNode {
  readonly name: string;
  readonly attributes: Attributes;
  readonly children: readonly (XmlNode | string)[];
}

/** The whole file as a tree under a nameless root. */
export function xmlTree(xml: string): XmlNode {
  interface Open {
    readonly name: string;
    readonly attributes: Attributes;
    readonly children: (XmlNode | string)[];
  }
  const root: Open = { name: '', attributes: {}, children: [] };
  const open = [root];
  readXml(xml, {
    open(name, attributes) {
      const node: Open = { name, attributes, children: [] };
      open.at(-1)!.children.push(node);
      open.push(node);
    },
    text: (text) => void open.at(-1)!.children.push(text),
    close(name) {
      if (open.length < 2 || open.pop()!.name !== name) {
        throw new XmlError('its elements do not match');
      }
    },
  });
  if (open.length !== 1) {
    throw new XmlError('it ends too early');
  }
  return root;
}

export const nodesOf = (node: XmlNode | undefined): XmlNode[] => (node?.children ?? []).filter((child): child is XmlNode => typeof child !== 'string');
export const childOf = (node: XmlNode | undefined, name: string): XmlNode | undefined => nodesOf(node).find((child) => child.name === name);
export const childrenOf = (node: XmlNode | undefined, name: string): XmlNode[] => nodesOf(node).filter((child) => child.name === name);
/** The `val` of a child, as Word writes most of its settings. */
export const valueOf = (node: XmlNode | undefined, name: string): string | undefined => childOf(node, name)?.attributes['val'];
/** A setting that is on where it stands there without a value. */
export const isOn = (node: XmlNode | undefined, name: string): boolean => {
  const child = childOf(node, name);
  return child !== undefined && !['0', 'false', 'off', 'none'].includes(child.attributes['val'] ?? '');
};
/** The first element called `name` below `node`, however deep. */
export function descendant(node: XmlNode | undefined, name: string): XmlNode | undefined {
  for (const child of nodesOf(node)) {
    const hit = child.name === name ? child : descendant(child, name);
    if (hit !== undefined) {
      return hit;
    }
  }
  return undefined;
}
/** Every element called `name` below `node`; none inside another one. */
export const allBelow = (node: XmlNode | undefined, name: string): XmlNode[] => nodesOf(node).flatMap((child) => (child.name === name ? [child] : allBelow(child, name)));
/** All text below `node`. */
export const textOf = (node: XmlNode | undefined): string => (node?.children ?? []).map((child) => (typeof child === 'string' ? child : textOf(child))).join('');
