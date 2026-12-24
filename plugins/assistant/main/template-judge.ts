/**
 * The template tools' judge (ADR-0141, review of the one read point L2): why the turn's reader may not read or change
 * a template (`TemplateToolsPort.judge`), null when it may.
 *
 * A read is judged at the read point where the file really lies (`judgeRead`: links followed, the deny list and the
 * lists included); a read of a *Private* template binds the conversation. A write or a delete keeps the write rule of
 * the lists by name — a template that does not exist yet has no real path to judge — and its landing is judged by the
 * template tools' own `landingRefusal` before this is asked.
 */
import { accessRefusal, decideAccess, gateFolder, gatedPlace, isClosed, writeAsks } from '../../../shared/vault-tools';
import type { TurnAccess } from './chat-engine';
import type { ReadJudge } from './replay-access';

export interface TemplateJudgeDeps {
  /** The host's read point (`hostReadJudge`: closed where the host has none). */
  readonly judgeRead: ReadJudge;
  /** The turn's lists for its reader; undefined outside a workspace; rejects when they cannot be read. */
  readonly access: TurnAccess;
  /** The active vault the template library lies in; undefined when none is. */
  readonly active: () => Promise<{ readonly id: string; readonly name: string } | undefined>;
  readonly mayReadPrivate: boolean;
  /** A read let a template of a *Private* folder through: the turn read Private. */
  readonly onPrivate: () => unknown;
  /** A read let a template of a folder with text from others through (ADR-0152); absent: nobody keeps it. */
  readonly onForeign?: (sources: readonly string[]) => unknown;
  /** ADR-0141 rule 3: the conversation read *Private*; absent = not bound. */
  readonly bound?: () => boolean;
  /** Where a change at `path` really lands, links followed (`ctx.vault.landingOf`); absent: its own name. */
  readonly landing?: (path: string) => Promise<string>;
}

/** The template tools' two questions to the one access point (`TemplateToolsPort.judge` and `.asks`). */
export interface TemplateJudging {
  judge(path: string, reading: boolean): Promise<string | null>;
  asks(path: string): Promise<boolean>;
}

export function templateJudging(deps: TemplateJudgeDeps): TemplateJudging {
  return { judge: templateJudge(deps), asks: (path) => templateWriteAsks(deps, path) };
}

/** What the model reads when a template is not changed because the lists cannot be read. */
export const TEMPLATE_LISTS_UNREAD = 'Error: the access lists of the workspaces could not be read, so no template is read or changed now.';

/**
 * ADR-0141 rule 3 for a template change: a bound conversation asks before it changes a template that does not land
 * in a *Private* folder — judged where it really lands (a link in the library followed); a landing it cannot tell
 * counts as outside.
 */
export async function templateWriteAsks(deps: TemplateJudgeDeps, path: string): Promise<boolean> {
  if (deps.bound?.() !== true) {
    return false;
  }
  const active = await deps.active();
  const right = await deps.access().catch(() => undefined);
  const landing = deps.landing === undefined ? path : await deps.landing(path).catch(() => null);
  return active === undefined || landing === null || writeAsks(right, active.id, landing, true);
}

export function templateJudge(deps: TemplateJudgeDeps): (path: string, reading: boolean) => Promise<string | null> {
  return async (path, reading) => {
    const active = await deps.active();
    if (reading) {
      const verdict = await deps.judgeRead(path, { ...(active === undefined ? {} : { vaultId: active.id }), mayReadPrivate: deps.mayReadPrivate });
      if (verdict.closed !== null) {
        return verdict.closed.startsWith('Error') ? verdict.closed : `Error: ${verdict.closed}`;
      }
      if (verdict.private) {
        await deps.onPrivate();
      }
      if (verdict.foreign !== undefined) {
        await deps.onForeign?.([verdict.foreign]);
      }
      return null;
    }
    return writeRefusal(deps, path, active);
  };
}

/** The write rule by name: a *Deny* folder, or *Private* for a reader without the flag; lists that cannot be read refuse. */
async function writeRefusal(deps: TemplateJudgeDeps, path: string, active: { readonly id: string; readonly name: string } | undefined): Promise<string | null> {
  const right = await deps.access().catch(() => null);
  if (active === undefined || right === undefined) {
    return null;
  }
  if (right === null) {
    return TEMPLATE_LISTS_UNREAD;
  }
  const decision = decideAccess(right, active.id, path);
  return decision !== null && isClosed(decision) ? accessRefusal(decision, gatedPlace(active.name, gateFolder(right, active.id, path))) : null;
}
