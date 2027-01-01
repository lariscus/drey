import { existsSync, promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { broughtPlace, partsOfBrought, refused, type PackageReading } from '../../shared/agent-plugins';
import { filesBeside, FILE_MAX, textOf } from '../../shared/node/skill-folder';
import { parseSkill, SKILL_FILE } from '../../shared/skills';

/** A plugin that is running and has a folder `skills/` of its own. */
export interface BroughtFolder {
  readonly plugin: string;
  /** The plugin's name, as the lists show it. */
  readonly title: string;
  /** Its `skills/`, absolute. */
  readonly folder: string;
}

/**
 * The skills that Drey's own plugins bring along, each a package of its own: they came with the plugin he installed,
 * so its agents have them; Pia gets one only once he agreed to its text.
 */
export class BroughtSkills {
  constructor(private readonly folders: () => readonly BroughtFolder[]) {}

  /** The places of all of them. */
  async places(): Promise<readonly string[]> {
    const all = await Promise.all(this.folders().map(async ({ plugin, folder }) => (await fsp.readdir(folder).catch((): string[] => [])).sort().map((name) => broughtPlace(plugin, name))));
    return all.flat().filter((place) => this.isThere(place));
  }

  /** Whether the plugin is running and still brings it. */
  isThere(place: string): boolean {
    const at = this.at(place);
    return at !== null && existsSync(path.join(at.folder, SKILL_FILE));
  }

  async read(place: string): Promise<PackageReading> {
    const at = this.at(place);
    if (at === null) {
      return refused(place, 'missing');
    }
    const file = path.join(at.folder, SKILL_FILE);
    const size = (await fsp.stat(file).catch(() => null))?.size;
    const text = size === undefined ? null : textOf(size > FILE_MAX ? null : await fsp.readFile(file));
    const inPackage = `skills/${at.name}/${SKILL_FILE}`;
    if (typeof text !== 'string') {
      return refused(file, text?.why ?? 'missing');
    }
    if (parseSkill(inPackage, text).line === '') {
      return refused(file, 'no-description');
    }
    const { files } = await filesBeside(at.folder);
    return { kind: 'read', value: { name: place, title: at.title, skills: [{ path: inPackage, text, ...(files.length === 0 ? {} : { files }) }], servers: [], origin: { kind: 'plugin', plugin: at.plugin } }, findings: [] };
  }

  private at(place: string): (BroughtFolder & { readonly name: string }) | null {
    const [plugin, name = '', ...more] = partsOfBrought(place);
    const from = this.folders().find((one) => one.plugin === plugin);
    return from === undefined || name === '' || /^\.+$|[\\:]/.test(name) || more.length > 0 ? null : { ...from, folder: path.join(from.folder, name), name };
  }
}
