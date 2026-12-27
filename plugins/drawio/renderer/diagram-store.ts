import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import { DIAGRAM_SUFFIX, baseName, diagramXmlOf, dirOf, type DiagramFormat, type DiagramRef } from './diagram-file.js';

type Content = string | Uint8Array;

export function vaultOpts(ref: DiagramRef): { vaultId: string } | undefined {
  return ref.vaultId === null ? undefined : { vaultId: ref.vaultId };
}

/** The file of one diagram tab. */
export class DiagramStore {
  constructor(
    private readonly api: DreyPluginApi,
    private readonly ref: DiagramRef,
    private readonly format: DiagramFormat,
  ) {}

  async read(): Promise<Content> {
    return this.format === 'png'
      ? this.api.vault.readBinary(this.ref.path, vaultOpts(this.ref))
      : (await this.api.vault.readFile(this.ref.path, vaultOpts(this.ref))).content;
  }

  /** Announced: pictures of this diagram in open notes follow the save. */
  async write(content: Content): Promise<void> {
    const opts = { ...vaultOpts(this.ref), announce: true };
    await (typeof content === 'string'
      ? this.api.vault.writeFile(this.ref.path, content, opts)
      : this.api.vault.writeBinary(this.ref.path, content, opts));
  }

  /** Writes only while the file holds the diagram `base`; false: it holds another one, and nothing was written. */
  async writeOver(content: Content, base: string): Promise<boolean> {
    const { path } = this.ref;
    const opts = { ...vaultOpts(this.ref), announce: true };
    if (this.format === 'png') {
      const now = await this.api.vault.readBinary(path, vaultOpts(this.ref));
      const isBase = this.holds(now, base);
      if (isBase) {
        await this.api.vault.writeBinary(path, content as Uint8Array, { ...opts, replaces: now });
      }
      return isBase || this.isThere(now, content);
    }
    const now = await this.api.vault.readFile(path, vaultOpts(this.ref));
    const isBase = this.holds(now.content, base);
    if (isBase) {
      await this.api.vault.writeFile(path, content as string, { ...opts, baseModifiedMs: now.modifiedMs });
    }
    return isBase || this.isThere(now.content, content);
  }

  /** Whether the file holds the diagram of `content` already: a write can land and still be reported as failed. */
  isThere(now: Content, content: Content): boolean {
    const xml = diagramXmlOf(this.format, content);
    return xml !== null && this.holds(now, xml);
  }

  /** Whether `content` is the diagram `xml`, whatever its picture. */
  holds(content: Content, xml: string): boolean {
    return diagramXmlOf(this.format, content)?.replace(/\r\n/g, '\n') === xml.replace(/\r\n/g, '\n');
  }

  /** Keeps `content` as a file of its own in the `attachments` folder there, never over another one; its path. */
  async putBeside(content: Content): Promise<string> {
    const suffix = DIAGRAM_SUFFIX[this.format];
    const dir = dirOf(this.ref.path).replace(/(?:^|\/)attachments$/i, '');
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    const name = baseName(this.ref.path).slice(0, -suffix.length);
    const stored = await this.api.vault.saveAsset(bytes, suffix.slice(1), dir === '' ? '' : `${dir}/`, { ...vaultOpts(this.ref), name });
    return dir === '' ? stored : `${dir}/${stored}`;
  }
}
