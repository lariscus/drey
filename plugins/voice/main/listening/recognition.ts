/** The recognition Drey installs. */
import { Installation, type InstallationDeps } from '../installation';
import type { RecognitionList } from './recognition-list';

export interface RecognitionDeps extends Omit<InstallationDeps, 'set'> {
  readonly list: RecognitionList;
}

export class Recognition extends Installation {
  constructor({ list, ...deps }: RecognitionDeps) {
    const set = {
      name: 'listening',
      files: [],
      get version() {
        return list.version;
      },
      get archives() {
        return [list.program, list.model] as const;
      },
    };
    super({ ...deps, set });
  }
}
