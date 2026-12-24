/**
 * What a rename or move must pass before anything is moved (ADR-0071; req-812): the vault and both paths
 * located in the call's scope, the caller's grant, the gate of Pia's access on the folder it leaves and the one
 * it enters (req-817), the app's own folders and the read-only paths. `vault_move` runs it before it asks;
 * {@link checkMove} adds that the file is there and the target is free — Pia's *Rename note* card is drawn
 * and confirmed only when it holds, and the desk then runs `vault_move` itself.
 */
import { isLinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import type { ScopedVault } from './scope';
import { fail, refuse, type McpToolResult } from './types';
import { moveHolds } from './move-holds';
import { refuseCommentFile, refuseProtected, refuseReadOnly, refuseUngranted, type WriteContext } from './write-context';

/** A move located and allowed: the vault, the path it leaves, the full new path. */
export interface LocatedMove {
  readonly vault: ScopedVault;
  readonly from: string;
  readonly to: string;
  /** The *Private* folders the moved folder holds (`move-holds.ts`): the owner is asked, by their names. */
  readonly private: readonly string[];
}

/** What {@link checkMove} answers: the move as it would run, or the refusal the caller reads. */
export type MoveCheck =
  | { readonly ok: true; readonly vaultId: string; readonly vault: string; readonly from: string; readonly to: string }
  | { readonly ok: false; readonly error: string };

/** The located move, or the refusal of the first rule it breaks. The write rule is the caller's question. */
export async function locateMove(ctx: WriteContext, args: Record<string, unknown>): Promise<LocatedMove | McpToolResult> {
  const located = ctx.scope.locate(args['from'], args['vault']);
  if ('error' in located) {
    return fail(located.error.replace('"path"', '"from"'));
  }
  const { vault, path: from } = located;
  const ungranted = refuseUngranted(ctx, vault);
  if (ungranted !== null) {
    return ungranted;
  }
  const { vaultId: toVault, path: to } = ctx.scope.unlabelled(args['to']);
  if (to === '') {
    return fail('Error: vault_move needs `to` — the full new path, including the file name.');
  }
  if (toVault !== null && toVault !== vault.id) {
    return fail(`Error: vault_move moves inside one vault: \`from\` lies in "${vault.id}" and \`to\` names "${toVault}". Nothing was moved.`);
  }
  // req-817: a move leaves and enters a folder — both must be released.
  const gated = (await ctx.scope.writeRefusal(vault.id, from)) ?? (await ctx.scope.writeRefusal(vault.id, to));
  if (gated !== null) {
    return refuse(gated);
  }
  if (to === from) {
    return fail('Error: `from` and `to` are the same path — nothing to move.');
  }
  if (ctx.scope.isProtected(from, vault.id) || ctx.scope.isProtected(to, vault.id)) {
    return refuseProtected(ctx.scope.isProtected(from, vault.id) ? from : to);
  }
  if (ctx.scope.isReadOnly(from) || ctx.scope.isReadOnly(to)) {
    return refuseReadOnly(ctx.scope.isReadOnly(from) ? from : to);
  }
  const comments = await refuseCommentFile(ctx, vault, from, to);
  if (comments !== null) {
    return comments;
  }
  const holds = await moveHolds({ vault: ctx.deps.vault, scope: ctx.scope }, vault, from);
  return holds.refusal === null ? { vault, from, to, private: holds.private } : refuse(holds.refusal);
}

const textOf = (result: McpToolResult): string => result.content.map((block) => block.text).join('\n');

/** Whether `path` reads as a file in `vaultId`. */
async function exists(ctx: WriteContext, path: string, vaultId: string): Promise<boolean> {
  return ctx.deps.vault.readFile(path, vaultId).then(
    () => true,
    // A file refused only for its second name on disk is there (D-337).
    (error: unknown) => isLinkedFileRefusal(error),
  );
}

/**
 * req-812: the rules of {@link locateMove}, then the deny list of a call that carries it on the file it moves,
 * that the file is there, and that nothing is at the new path. Moves nothing.
 */
export async function checkMove(ctx: WriteContext, args: Record<string, unknown>): Promise<MoveCheck> {
  const located = await locateMove(ctx, args);
  if ('content' in located) {
    return { ok: false, error: textOf(located) };
  }
  const { vault, from, to } = located;
  const denied = await ctx.scope.readRefusal(vault.id, from, false);
  if (denied !== null) {
    return { ok: false, error: denied };
  }
  if (!(await exists(ctx, from, vault.id))) {
    return { ok: false, error: `Error: there is no file "${from}" in ${vault.name} — check the path with vault_list.` };
  }
  const taken = await ctx.deps.vault.entryExists(to, vault.id).catch(() => null);
  if (taken === null) {
    return { ok: false, error: `Error: whether "${to}" is free in ${vault.name} could not be checked. Nothing was moved.` };
  }
  if (taken) {
    return { ok: false, error: `Error: "${to}" already exists in ${vault.name} — pick another name.` };
  }
  return { ok: true, vaultId: vault.id, vault: vault.name, from, to };
}
