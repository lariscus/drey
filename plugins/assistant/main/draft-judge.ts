/**
 * Whether the draft of a skill may be written at a place, and unasked (ADR-0141): by the lists of the turn's reader, by
 * name, for a file that does not exist yet has no real path to judge. Its landing is judged by `landingRefusal`.
 */
import { accessRefusal, decideAccess, gateFolder, gatedPlace, isClosed, writeAsks } from '../../../shared/vault-tools';
import type { TurnAccess } from './chat-engine';

export interface DraftJudgeDeps {
  /** The turn's lists for its reader; undefined outside a workspace; rejects when they cannot be read. */
  readonly access: TurnAccess;
  /** The vault the draft goes into. */
  readonly vault: () => Promise<{ readonly id: string; readonly name: string }>;
  /** ADR-0141 rule 3: the conversation read *Private*. */
  readonly bound: () => boolean;
  /** Where a change at `path` really lands, links followed (`ctx.vault.landingOf`). */
  readonly landing: (path: string) => Promise<string>;
}

export interface DraftJudging {
  /** Why the turn's reader may not write at `path`: a *Deny* folder, or *Private* without the flag; null when it may. */
  judge(path: string): Promise<string | null>;
  /** ADR-0141 rule 3: a bound conversation asks before it writes outside *Private*; a landing it cannot tell counts as outside. */
  asks(path: string): Promise<boolean>;
}

/** What the model reads when nothing is written because the lists cannot be read. */
export const LISTS_UNREAD = 'Error: the access lists of the workspaces could not be read, so nothing is written now.';

export function draftJudging({ access, vault, bound, landing }: DraftJudgeDeps): DraftJudging {
  return {
    judge: async (path) => {
      const right = await access().catch(() => null);
      if (right === undefined || right === null) {
        return right === null ? LISTS_UNREAD : null;
      }
      const { id, name } = await vault();
      const decision = decideAccess(right, id, path);
      return decision !== null && isClosed(decision) ? accessRefusal(decision, gatedPlace(name, gateFolder(right, id, path))) : null;
    },
    asks: async (path) => {
      if (!bound()) {
        return false;
      }
      const right = await access().catch(() => undefined);
      const lands = await landing(path).catch(() => null);
      return lands === null || writeAsks(right, (await vault()).id, lands, true);
    },
  };
}
