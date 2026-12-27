/**
 * What every changing tool shares (ADR-0071): the call's write context, the
 * race of a user wait against the call's cancellation, and the refusals —
 * writes switched off, the app's own folders, and a vault the caller's
 * grant leaves read-only (req-167, ADR-0094).
 */
import { cancelledError } from '../abort';
import type { TravelTest } from '../link-rewrite/rewriter';
import { isCommentFile, reviewSidecarPathFor } from '../review';
import { protectedRefusal, readOnlyRefusal } from './access-refusals';
import type { ErrandCall } from './errand';
import type { GivenTexts } from './given';
import type { ScopedVault, ToolScope } from './scope';
import { fail, refuse, type McpToolResult, type StepSession, type SuggestSession, type VaultCallOptions, type VaultToolDeps, type VaultWriteGrant, type VaultWriteRule } from './types';
import { landingOf } from './write-place';
import { ruleFor } from './write-rule';

export interface WriteContext {
  deps: VaultToolDeps;
  scope: ToolScope;
  /** Which attachments go along with a note this call moves. */
  mayTravel: TravelTest;
  rule: VaultWriteRule;
  origin: NonNullable<VaultCallOptions['origin']>;
  /** Who signs what this call writes beside a file. */
  author: string;
  onChange?: VaultCallOptions['onChange'];
  /** The call's cancellation signal: the user-dialog waits race against it. */
  signal?: AbortSignal;
  /** Per-vault write rights (req-167): absent = the rule alone decides. */
  grant?: VaultWriteGrant;
  /** Present: changes to existing Markdown notes become suggestions (req-404). */
  suggest?: SuggestSession;
  /** Present: changes to existing Markdown notes are written at once, as one step of this request. */
  steps?: StepSession;
  /** `vault_propose`: a file that cannot carry a proposal is not written instead. */
  onlyProposes?: true;
  /** What the owner reads when he is asked, in place of a text nobody can read (a drawing's file). */
  shown?: { readonly before: string; readonly after: string; /** How many places of a drawing it changes. */ readonly places?: number };
  /** The texts this request gave its model. */
  given?: GivenTexts;
  /** The owner saw this very change and pressed for it (ADR-0190): text from others and the write rule ask no second time. */
  agreed?: true;
  /** Present: the call is the run of one errand, and everything but its place waits for the owner. */
  errand?: ErrandCall;
  /** This change is the one at the errand's place, which the owner's press allowed. */
  atErrand?: true;
}

/**
 * Races one wait on the user against the call's cancellation signal: an
 * abort rejects with the `AbortError` shape (the dialog itself stays
 * open until answered — it has no dismiss seam; the raced answer is
 * discarded).
 */
export function raceSignal<T>(wait: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) {
    return wait;
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(cancelledError());
    const detach = (): void => signal.removeEventListener('abort', onAbort);
    if (signal.aborted) {
      onAbort();
      // The raced wait's eventual outcome is discarded; swallow it so it
      // does not surface as an unhandled rejection.
      void wait.catch(() => undefined);
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    void wait.then(
      (value) => {
        detach();
        resolve(value);
      },
      (err) => {
        detach();
        reject(err);
      },
    );
  });
}

export const WRITES_OFF =
  'Error: changing files is switched off for the assistant (Settings → Assistant). Tell the user what you would have changed instead.';

export function refuseProtected(path: string): McpToolResult {
  return refuse(protectedRefusal(path));
}

export function refuseReadOnly(path: string): McpToolResult {
  return refuse(readOnlyRefusal(path));
}

/** The refusal of a change to a vault the caller's grant leaves read-only; null when it may write there. */
export function refuseUngranted(ctx: WriteContext, vault: ScopedVault): McpToolResult | null {
  const { grant } = ctx;
  if (grant === undefined || grant.vaults.includes(vault.id)) {
    return null;
  }
  return refuse(`Error: ${grant.who} may not write vault "${vault.id}" (allowed: read)`);
}

/**
 * ADR-0113: a file of comments changes only through the comment tools, which sign what they write: with a write of
 * its text a caller could speak as the owner or settle his decisions. Judged by the name and by where a link leads.
 */
export async function refuseCommentFile(ctx: WriteContext, vault: ScopedVault, ...paths: readonly string[]): Promise<McpToolResult | null> {
  for (const path of paths) {
    const landing = await landingOf(ctx.deps.vault, vault.id, path).catch(() => path);
    if (isCommentFile(path) || isCommentFile(landing)) {
      return refuse(
        `Error: ${path} holds the comments of another file and cannot be changed, moved or deleted with this tool. Use vault_comments, vault_comment_add, vault_comment_reply and vault_comment_resolve on the note itself. Nothing was changed.`,
      );
    }
  }
  return null;
}

/** D-274: the refusal of writing the review sidecar of `path` (a suggestion, a diagram's change record) where it would land; null: it may. */
export async function refuseSidecar(ctx: WriteContext, vault: ScopedVault, path: string): Promise<McpToolResult | null> {
  const refused = await ctx.scope.writeRefusal(vault.id, reviewSidecarPathFor(path));
  return refused === null ? null : refuse(refused);
}

/** Why a file may not be changed by this call, whatever the change is; null: it may. */
export async function refuseWrite(ctx: WriteContext, vault: ScopedVault, path: string): Promise<McpToolResult | null> {
  const ungranted = refuseUngranted(ctx, vault);
  if (ungranted !== null) {
    return ungranted;
  }
  // req-817: nothing of hers changes a folder she may not read.
  const gated = await ctx.scope.writeRefusal(vault.id, path);
  if (gated !== null) {
    return refuse(gated);
  }
  if (ruleFor(ctx, vault, path) === 'off') {
    return fail(WRITES_OFF);
  }
  if (ctx.scope.isProtected(path, vault.id)) {
    return refuseProtected(path);
  }
  if (ctx.scope.isReadOnly(path)) {
    return refuseReadOnly(path);
  }
  return refuseCommentFile(ctx, vault, path);
}
