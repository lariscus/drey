/**
 * req-654, ADR-0124: a diagram cannot carry inline marks, so a change to it is written at once, and a record beside it
 * keeps the version before. The record is written first: without a way back nothing is changed, whoever changes it.
 */
import { canRecordChange, recordDiagramChange, type RecordedWrite } from '../review';
import { changeComments } from './comment-write';
import type { ScopedVault } from './scope';
import { fail, NO_VAULT, type McpToolResult } from './types';
import type { WriteContext } from './write-context';

/** Whether a change to this file is written with a change record: an existing diagram (draw.io, PlantUML) in a vault. */
export const recordsChange = (vault: ScopedVault, path: string, exists: boolean): boolean => exists && vault.id !== NO_VAULT && canRecordChange(path);

/** The way back of one write, kept before the write. */
export interface KeptRecord {
  readonly record: string;
  /** For the tool's answer. */
  readonly note: string;
  /** The write did not happen: the record is as it was. */
  drop(): Promise<void>;
}

/** Records the write of `after` over `before` in the diagram's comments file, or refuses it. */
export async function keepRecord(ctx: WriteContext, vault: ScopedVault, change: { readonly path: string; readonly before: string; readonly after: string }): Promise<KeptRecord | McpToolResult> {
  const { path, before, after } = change;
  const kept: { write: RecordedWrite | null } = { write: null };
  const answer = await changeComments(ctx.deps, vault, path, (sidecar) => {
    const changes = ctx.shown?.places;
    kept.write = recordDiagramChange(sidecar, { author: ctx.author, previous: before, after, ...(changes === undefined ? {} : { changes }) });
    return ' It is written into the diagram; the owner keeps it or restores the previous version.';
  }).catch(() => null);
  const { write } = kept;
  if (typeof answer !== 'string' || write === null) {
    return answer !== null && typeof answer !== 'string' ? answer : fail(`Error: the version before the change to ${path} could not be kept, so nothing was written. Tell the user.`);
  }
  const drop = async (): Promise<void> => {
    // A record that stays by itself names a text the file never held: its card says so, and restores nothing.
    await changeComments(ctx.deps, vault, path, (sidecar) => (write.takeBack(sidecar), '')).catch(() => undefined);
  };
  return { record: write.id, note: answer, drop };
}
