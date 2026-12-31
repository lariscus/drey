/** What every Office file is made of beside its content: types, relationships and the title. */
import { zipOf, type NewEntry } from '../../shared/node/zip-write';

export const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const RELATIONS = 'http://schemas.openxmlformats.org/package/2006/relationships';
/** Where the types of relationships, and in Word and Excel the ids of them, are named. */
export const OFFICE_RELATIONS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** Text in an element or an attribute, without the characters XML has no place for. */
export const xmlText = (text: string): string =>
  text
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/[&<>"\r]/g, (sign) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[sign] ?? '');

/** The relationships of one part, each with an id. */
export class Relations {
  private readonly lines: string[] = [];

  /** `outside`: the target is an address, no part of the file. */
  add(type: string, target: string, outside = false): string {
    const id = `rId${this.lines.length + 1}`;
    const kind = type.includes('/') ? type : `${OFFICE_RELATIONS}/${type}`;
    this.lines.push(`<Relationship Id="${id}" Type="${kind}" Target="${xmlText(target)}"${outside ? ' TargetMode="External"' : ''}/>`);
    return id;
  }

  get empty(): boolean {
    return this.lines.length === 0;
  }

  xml(): string {
    return `${XML}<Relationships xmlns="${RELATIONS}">${this.lines.join('')}</Relationships>`;
  }
}

export interface Part extends NewEntry {
  /** What the part is; absent: its ending says it. */
  readonly type?: string;
}

const ENDINGS = { rels: 'application/vnd.openxmlformats-package.relationships+xml', xml: 'application/xml', png: 'image/png', jpeg: 'image/jpeg', gif: 'image/gif' };

/** The file. `main`: the part it begins with. It names no author. */
export function officeFile(main: string, title: string, parts: readonly Part[]): Uint8Array {
  const root = new Relations();
  root.add('officeDocument', main);
  root.add('http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml');
  const core: Part = {
    name: 'docProps/core.xml',
    type: 'application/vnd.openxmlformats-package.core-properties+xml',
    data: `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlText(title)}</dc:title></cp:coreProperties>`,
  };
  const all = [core, ...parts];
  const types =
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    Object.entries(ENDINGS).map(([ending, type]) => `<Default Extension="${ending}" ContentType="${type}"/>`).join('') +
    all.map(({ name, type }) => (type === undefined ? '' : `<Override PartName="/${name}" ContentType="${type}"/>`)).join('') +
    '</Types>';
  return zipOf([{ name: '[Content_Types].xml', data: types }, { name: '_rels/.rels', data: root.xml() }, ...all]);
}
