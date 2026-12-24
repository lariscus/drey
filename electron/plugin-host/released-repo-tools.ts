/**
 * `ctx.repoTools` (SDK 1.194, owner 2026-12-22): the base's read-only repository tools for a turn a plugin runs
 * itself, outside `ctx.llm.chat` (Pia's own conversation, which runs the engine's turn in the tickets plugin's
 * main). The one implementation (`shared/repo-tools/`, ADR-0071) over the active workspace's repositories as the
 * one read point releases them to the reader (ADR-0141, `repo-gate.ts`), and the reader is the host's own answer
 * (`ReadPoint.readsPrivate` for the turn's model, as `callTools` asks it for `ctx.llm.chat`). One exception: a turn
 * of Pia's through a harness is judged by that route's own flag (`routeReadsPrivate`, never the Assistant's
 * connection), and that route claim is honoured only from the tickets plugin, by the id the host gave it; every other
 * plugin's `route` is ignored. A plugin can only narrow the reader (`withoutPrivate`): a repository the owner put on *Deny*, or
 * on *Private* for a reader without the flag, is not offered and not read; inside an offered one the folder rules
 * and the deny list hold as on every other door. The repositories are resolved again for every call, so a rule
 * the owner changed counts on the next call.
 */
import { isRepoReleased, type RepoRef } from '../../shared/repo-tools';
import { routeReadsPrivate } from '../../shared/vault-tools';
import type { MainPluginContext } from '../../shared/plugin-api';
import type { PluginHostDeps } from './plugin-host';

type RepoToolsContext = MainPluginContext['repoTools'];

type Turn = NonNullable<Parameters<RepoToolsContext['offer']>[0]>;

/**
 * The one plugin whose harness route claim the host honours: the tickets plugin runs Pia's turn. The id stands here
 * and not in the manifest on purpose: a claim opens *Private* repositories, and what a manifest declares any plugin
 * could declare. The id is the folder a plugin was found in, whether shipped, installed or in the development folder,
 * and one id is loaded once.
 */
export const ROUTE_CLAIM_PLUGIN = 'tickets';

export function releasedRepoTools(host: PluginHostDeps['repoTools'], readsPrivate: (model?: string | null) => boolean, pluginId: string): RepoToolsContext {
  const reader = (turn: Turn): boolean => (turn.route !== undefined && pluginId === ROUTE_CLAIM_PLUGIN ? routeReadsPrivate(turn.route) : readsPrivate(turn.model));
  const released = (turn: Turn): readonly RepoRef[] =>
    (host?.repositories(turn.withoutPrivate !== true && reader(turn)) ?? []).filter((repo) => isRepoReleased(repo, ''));
  return {
    offer: (turn = {}) => {
      const repos = released(turn);
      return { repositories: repos.map((repo) => repo.name), specs: host?.tools.specs(repos) ?? [] };
    },
    run: (call) => {
      if (host === undefined) {
        return Promise.resolve({ text: 'Error: the repository tools are not available.' });
      }
      return host.tools.runResult(call.name, call.argsJson, released(call), call.signal);
    },
  };
}
