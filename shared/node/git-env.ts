import { userEnvironment } from './program-search';

/**
 * The environment Drey starts git with. No terminal prompt: a credential helper or the ssh agent answers, or git
 * fails with its own message. `LC_ALL=C`: callers read git's words (progress, refusals), so git must not translate.
 * The rest is the user's own: git runs the hooks of a repository, and itself never looks for a program in its folder.
 */
export function gitEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...userEnvironment(), GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C', ...extra };
}
