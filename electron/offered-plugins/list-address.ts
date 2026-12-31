import { createRequire } from 'node:module';
import { extname } from 'node:path';
import type { testList, TEST_LIST_VARIABLE } from './test-list';

type TestList = { readonly testList: typeof testList; readonly TEST_LIST_VARIABLE: typeof TEST_LIST_VARIABLE };

/** The one source of the publisher's plugins. Private: who has no access gets no card. */
const LIST_ADDRESS = 'https://github.com/lariscus/plugins.git';

export interface ListSource {
  /** Null: this Drey asks for no list. */
  readonly address: string | null;
  /** Whether Drey may look at its start, as for updates of its own: not in a run from the source. */
  readonly atStart: boolean;
}

export function listSource(packaged: boolean, env: NodeJS.ProcessEnv = process.env, load: () => TestList = loadTestList): ListSource {
  if (packaged) {
    return { address: LIST_ADDRESS, atStart: true };
  }
  const { testList: read, TEST_LIST_VARIABLE: variable } = load();
  const address = read(env[variable]);
  return address === undefined ? { address: LIST_ADDRESS, atStart: false } : { address, atStart: true };
}

/** Beside this file, compiled as it is: a spec runs the source. */
const loadTestList = (): TestList => createRequire(__filename)(`./test-list${extname(__filename)}`) as TestList;
