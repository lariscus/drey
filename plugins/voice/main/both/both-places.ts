/** Where the voice for both languages lies on this computer, and whether what lies there may be started. */
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { hashOf } from '../file-loader';
import type { BothFiles } from './both-files';
import type { BothList } from './both-list';

export type PlacedFiles = Omit<BothFiles, 'device'>;

export class BothPlaces {
  readonly anna: string;
  private readonly files: PlacedFiles;
  /** Whether the program is the listed one, looked at once in each run of Drey. */
  private checked: Promise<boolean> | null = null;

  /** `root`: the folder of the voice on this computer. */
  constructor(
    root: string,
    readonly list: BothList,
  ) {
    const place = ({ name }: { readonly name: string }): string => path.join(root, 'both', list.version, name);
    this.anna = place(list.anna);
    this.files = { program: place(list.program), talker: place(list.talker), codec: place(list.codec) };
  }

  /** Every listed file is there in its size. The model was hashed when it was put there: that takes too long each time. */
  async placed(): Promise<boolean> {
    const { list, files, anna } = this;
    if (list.program.sha256 === '') {
      return false;
    }
    const wanted = [[files.program, list.program], [files.talker, list.talker], [files.codec, list.codec], [anna, list.anna]] as const;
    const right = await Promise.all(wanted.map(([file, { bytes }]) => stat(file).then((info) => info.isFile() && info.size === bytes, () => false)));
    return right.every(Boolean);
  }

  /** What may be started now, or why not. */
  async ready(): Promise<PlacedFiles | 'missing' | 'exchanged'> {
    if (!(await this.placed())) {
      return 'missing';
    }
    this.checked ??= hashOf(this.files.program).then((hash) => hash === this.list.program.sha256, () => false);
    return (await this.checked) ? this.files : 'exchanged';
  }

  /** Looks at the program again before its next start. */
  forget(): void {
    this.checked = null;
  }
}
