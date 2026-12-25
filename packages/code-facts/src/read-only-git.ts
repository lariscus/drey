import { gitEnv } from '../../../shared/node/git-env';

/** The environment of a git that only reads what is there: no lock, no fetch of a missing object, no replaced one. */
export const readOnlyGit = (): NodeJS.ProcessEnv => ({ ...gitEnv(), GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' });
