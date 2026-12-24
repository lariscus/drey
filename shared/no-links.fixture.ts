import type { ToolVault } from './vault-tools';

/** The places of a fake vault without links: every path lies where it is named. */
export const NO_LINKS: Pick<ToolVault, 'realPath' | 'entryExists'> = {
  realPath: (path) => Promise.resolve(path),
  entryExists: () => Promise.resolve(false),
};
