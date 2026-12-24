/**
 * The one way a comment file is changed: operations on single comments, applied to the file as it stands while the
 * note's save lock is held (ADR-0060, ADR-0113). What another writer did meanwhile stays; an operation that no
 * longer fits (its comment went, or someone settled it differently) is left out and named. Pure.
 */
import { MrsfSidecar } from './mrsf-sidecar';
import type { MrsfCommentPatch, MrsfReadFailure } from './mrsf-types';
import { readingOf, seenOf, type MissedOp, type SidecarOp } from './sidecar-op';

/** The new text of a comment file from its text now; `null`: no file. The same text: nothing is written. */
export type SidecarChange = (text: string | null) => string | null;

export interface AppliedOps {
  /** The file's text with the operations applied; `null`: no comment is left, so no file. */
  readonly text: string | null;
  readonly missed: readonly MissedOp[];
}

/** The comment file is not one Drey can change (another MRSF version, broken YAML): it stays as it is. */
export class UnreadableSidecarError extends Error {
  constructor(readonly failure: MrsfReadFailure) {
    super(failure.reason === 'version' ? `the comments file uses MRSF ${failure.version}` : `the comments file cannot be read (${failure.detail})`);
    this.name = 'UnreadableSidecarError';
  }
}

/** The comment file `text` of `notePath`, a new one for `null`; throws {@link UnreadableSidecarError}. */
export function openSidecar(text: string | null, notePath: string): MrsfSidecar {
  if (text === null) {
    return MrsfSidecar.create(notePath);
  }
  const read = MrsfSidecar.parse(text);
  if (!read.ok) {
    throw new UnreadableSidecarError(read);
  }
  return read.sidecar;
}

/** Applies one operation to `sidecar`; the reason when it does not fit. An operation already in the file is done. */
function applyOp(sidecar: MrsfSidecar, op: SidecarOp): MissedOp['reason'] | null {
  if (op.kind === 'add') {
    if (sidecar.find(op.comment.id) === undefined) {
      sidecar.add(op.comment);
    }
    return null;
  }
  const now = sidecar.find(op.id);
  if (op.kind === 'remove') {
    if (now !== undefined && op.seen !== readingOf(now)) {
      return 'changed';
    }
    if (now !== undefined) {
      sidecar.remove(op.id);
    }
    return null;
  }
  if (now === undefined) {
    return 'gone';
  }
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const keys = Object.keys(op.patch) as (keyof MrsfCommentPatch)[];
  // Whether a message was sent is a note beside a decision: it never stands in the way of one.
  const moved = keys.some((key) => key !== 'x_drey_handed' && !same(now[key], op.was[key]) && !same(now[key], op.patch[key]));
  if (moved || (op.seen !== undefined && op.seen !== seenOf(op.patch.x_drey_outcome, now))) {
    return 'changed';
  }
  if (keys.some((key) => !same(now[key], op.patch[key]))) {
    sidecar.update(op.id, op.patch);
  }
  return null;
}

/** Applies `ops` in order to `sidecar` itself; the ones that no longer fit are answered. */
export function applyOpsTo(sidecar: MrsfSidecar, ops: readonly SidecarOp[]): MissedOp[] {
  return ops.flatMap((op) => {
    const reason = applyOp(sidecar, op);
    return reason === null ? [] : [{ op, reason }];
  });
}

/** What to write for `sidecar`, read from `text`: the same text when nothing changed, `null` when no comment is left. */
export function sidecarText(sidecar: MrsfSidecar, text: string | null): string | null {
  return !sidecar.changed ? text : sidecar.isEmpty ? null : sidecar.toString();
}

/** Applies `ops` to the comment file `text` of `notePath`; throws {@link UnreadableSidecarError}. */
export function applySidecarOps(text: string | null, notePath: string, ops: readonly SidecarOp[]): AppliedOps {
  const sidecar = openSidecar(text, notePath);
  const missed = applyOpsTo(sidecar, ops);
  return { text: sidecarText(sidecar, text), missed };
}
