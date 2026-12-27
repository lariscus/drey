/** Where the files of the voice for both languages lie, and whether they may be started. */
import path from 'node:path';
import type { Installation } from '../installation';
import type { BothFiles } from './both-files';
import { ANNA, PROGRAM, type BothList } from './both-list';

export type PlacedFiles = Omit<BothFiles, 'device'>;

export class BothPlaces {
  constructor(
    private readonly installation: Installation,
    private readonly list: BothList,
  ) {}

  get anna(): string {
    return this.at(ANNA);
  }

  /** What may be started now; null: something is missing or was exchanged, which the installation tells. */
  async ready(): Promise<PlacedFiles | null> {
    const { talker, codec } = this.list;
    return 'folder' in (await this.installation.ready()) ? { program: this.at(PROGRAM), talker: this.at(talker.name), codec: this.at(codec.name) } : null;
  }

  private at(name: string): string {
    return path.join(this.installation.folder, name);
  }
}
