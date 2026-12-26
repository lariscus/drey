/** A change the owner asked for is written at once; the text before it is kept as the step of that request. */
import { canCarryReview } from '../review';
import type { ScopedVault } from './scope';
import { NO_VAULT, type StepSession, type VaultToolDeps } from './types';
import type { WriteContext } from './write-context';

/** Programs connected from outside have no requests: what one writes shortly after another write is one step. */
const PROGRAM_REQUEST = 'mcp';

/** A new session for one request of the owner's. */
export function stepSession(): StepSession {
  return { request: globalThis.crypto.randomUUID(), created: new Set() };
}

const keyOf = (vaultId: string, path: string): string => `${vaultId}\n${path}`;

/** The step a change belongs to: the request it is kept under, and whether it is written only when the text before is kept. */
export interface StepFor {
  readonly keeper: NonNullable<VaultToolDeps['steps']>;
  readonly request: string;
  readonly required: boolean;
}

/** Which step a change of this existing file belongs to; null: none (another kind of file, or a note the request made itself). */
export function stepFor(ctx: WriteContext, vault: ScopedVault, path: string): StepFor | null {
  const keeper = ctx.deps.steps;
  if (keeper === undefined || vault.id === NO_VAULT || !canCarryReview(path)) {
    return null;
  }
  if (ctx.steps !== undefined) {
    return ctx.steps.created.has(keyOf(vault.id, path)) ? null : { keeper, request: ctx.steps.request, required: true };
  }
  return ctx.origin === 'mcp' ? { keeper, request: PROGRAM_REQUEST, required: false } : null;
}

/** The request made this note: its later changes to it are no change to him. */
export function noteCreated(ctx: WriteContext, vaultId: string, path: string): void {
  ctx.steps?.created.add(keyOf(vaultId, path));
}
