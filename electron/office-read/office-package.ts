/**
 * The parts of an Office file: a zip of XML files that name each other. A name in it only ever looks up another entry of
 * the same zip, never a file. All that is unpacked of one file together is bounded, whatever its entries say of their size.
 */
import { readZipEntries } from '../../shared/node/zip-entries';
import type { OfficeFault } from '../../shared/office-files';
import { nodesOf, xmlTree, type XmlNode } from './xml';

/** Far more than a document people write, and room for it in a program of 1 GB. */
export const UNPACKED_MAX = 200 * 1024 * 1024;

export class OfficeError extends Error {
  constructor(readonly fault: OfficeFault) {
    super(fault);
  }
}

export interface Relation {
  /** The last word of its type: `styles`, `worksheet`, `hyperlink`. */
  readonly type: string;
  /** The part it leads to, or the address where it leads outside. */
  readonly target: string;
  readonly outside: boolean;
}

/** Begins a file of the old formats, and a new one that is encrypted: that lies in such a file. */
const OLD = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const ENCRYPTED = Buffer.from('EncryptedPackage', 'utf16le');

const plain = (name: string): string => name.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();

/** `target` as the part at `from` names it. */
function resolved(from: string, target: string): string {
  const parts = target.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') {
      parts.pop();
    } else if (part !== '' && part !== '.') {
      parts.push(part);
    }
  }
  return plain(parts.join('/'));
}

function decodedXml(bytes: Buffer): string {
  const [first, second] = bytes;
  const encoding = first === 0xff && second === 0xfe ? 'utf-16le' : first === 0xfe && second === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

export class OfficePackage {
  private room = UNPACKED_MAX;

  private constructor(private readonly bytes: Buffer) {}

  static open(file: Uint8Array): OfficePackage {
    const bytes = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
    if (bytes.subarray(0, OLD.length).equals(OLD)) {
      throw new OfficeError(bytes.includes(ENCRYPTED) ? 'password' : 'old-format');
    }
    return new OfficePackage(bytes);
  }

  /** The text of a part, null where the file has none of that name. */
  xml(part: string): string | null {
    const wanted = plain(part);
    try {
      for (const { data } of readZipEntries(this.bytes, (name) => (plain(name) === wanted ? Math.max(1, this.room) : null))) {
        this.room -= data.length;
        return decodedXml(data);
      }
    } catch (error) {
      throw (error as { code?: unknown }).code === 'ERR_BUFFER_TOO_LARGE' ? new OfficeError('unpacks') : error;
    }
    return null;
  }

  tree(part: string): XmlNode | null {
    const xml = this.xml(part);
    return xml === null ? null : xmlTree(xml);
  }

  /** What `part` leads to, by the ids it uses; of the file itself with an empty name. */
  relations(part: string): ReadonlyMap<string, Relation> {
    const slash = part.lastIndexOf('/') + 1;
    const list = this.tree(`${part.slice(0, slash)}_rels/${part.slice(slash)}.rels`);
    return new Map(
      nodesOf(nodesOf(list ?? undefined)[0]).map(({ attributes: { Id = '', Type = '', Target = '', TargetMode } }) => {
        const outside = TargetMode === 'External';
        return [Id, { type: Type.slice(Type.lastIndexOf('/') + 1), target: outside ? Target : resolved(part, Target), outside }];
      }),
    );
  }

  /** The first part of `type` that `relations` lead to, as a tree. */
  related(relations: ReadonlyMap<string, Relation>, type: string): XmlNode | null {
    const found = [...relations.values()].find((one) => one.type === type && !one.outside);
    return found === undefined ? null : this.tree(found.target);
  }
}
