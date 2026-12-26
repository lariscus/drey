/** A change the owner asked for is written at once; the text before it is kept as the step of that request. */
import { canCarryReview } from '../review';
import { undated } from './given';
import type { ScopedVault } from './scope';
import { NO_VAULT, type StepSession, type VaultToolDeps } from './types';
import type { WriteContext } from './write-context';

/** Programs connected from outside have no requests: what one writes shortly after another write is one step. */
const PROGRAM_REQUEST = 'mcp';

/** A new session for one request of the owner's. */
export function stepSession(): StepSession {
  return { request: globalThis.crypto.randomUUID(), created: new Map() };
}

const keyOf = (vaultId: string, path: string): string => `${vaultId}\n${path}`;

/** The step a change belongs to: the request it is kept under, and whether it is written only when the text before is kept. */
export interface StepFor {
  readonly keeper: NonNullable<VaultToolDeps['steps']>;
  readonly request: string;
  readonly required: boolean;
}

/** Whether the request made this note itself and it still reads as the request left it: he agreed to the note when it was made. */
export function ownNote(ctx: WriteContext, vault: ScopedVault, path: string, now: string): boolean {
  const left = ctx.steps?.created.get(keyOf(vault.id, path));
  return left !== undefined && canCarryReview(path) && undated(left) === undated(now);
}

/** Which step a change of this existing file belongs to; null: none, as for another kind of file. */
export function stepFor(ctx: WriteContext, vault: ScopedVault, path: string): StepFor | null {
  const keeper = ctx.deps.steps;
  if (keeper === undefined || vault.id === NO_VAULT || !canCarryReview(path)) {
    return null;
  }
  if (ctx.steps !== undefined) {
    return { keeper, request: ctx.steps.request, required: true };
  }
  return ctx.origin === 'mcp' ? { keeper, request: PROGRAM_REQUEST, required: false } : null;
}

/** The text the request left in a note it made itself. */
export function noteLeft(ctx: WriteContext, vaultId: string, path: string, text: string): void {
  ctx.steps?.created.set(keyOf(vaultId, path), text);
}
