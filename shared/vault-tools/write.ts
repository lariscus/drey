/**
 * `vault_edit`, `vault_write`, `vault_move` and `vault_delete` (ADR-0071):
 * everything that changes the vault. One path for all of them — resolve
 * the vault inside the call's scope, refuse the app's own folders, ask
 * the user where the write rule says so, then apply and announce.
 *
 * A file that is open in the editor is changed through its tab: the
 * change is made to what the tab shows (unsaved text included), lands in
 * the buffer and is saved from there. Only a file that is not open is
 * written through the vault manager (history, own-write ledger).
 */
import { applyTextEdits, type AnyEdit } from '../text-edit';
import { currentText } from './current-text';
import type { ScopedVault } from './scope';
import { appendElsewhere } from './namesakes';
import { fail, ok, plural, refuse, type McpToolResult } from './types';
import { draftOf } from './suggest';
import { noteLeft } from './steps';
import { commit, ruleFor } from './write-commit';
import { refuseCommentFile, refuseProtected, refuseReadOnly, refuseUngranted, WRITES_OFF, type WriteContext } from './write-context';

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value.replace(/\r\n/g, '\n') : undefined);

/** One edit as the model wrote it: exact text, a table cell, or a passage by its first and last words; null: none of them. */
function parseEdit(entry: Record<string, unknown> | null): AnyEdit | null {
  if (entry === null || typeof entry !== 'object') {
    return null;
  }
  const [newText, oldText, row, column] = [text(entry['new_text']), text(entry['old_text']), text(entry['row']), text(entry['column'])];
  const [startsWith, endsWith] = [text(entry['starts_with']), text(entry['ends_with'])];
  if (newText === undefined) {
    return null;
  }
  if (oldText !== undefined && oldText !== '') {
    return { oldText, newText, replaceAll: entry['replace_all'] === true };
  }
  if (row && column) {
    return { passage: { kind: 'cell', row, column }, newText };
  }
  if (startsWith && endsWith) {
    return { passage: { kind: 'words', startsWith, endsWith }, newText };
  }
  return oldText === undefined ? null : { oldText, newText };
}

function parseEdits(raw: unknown): AnyEdit[] | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return {
      error:
        'Error: vault_edit needs `edits`: a non-empty array of {"old_text": "…", "new_text": "…"}.',
    };
  }
  const edits: AnyEdit[] = [];
  for (let i = 0; i < raw.length; i++) {
    const edit = parseEdit(raw[i] as Record<string, unknown> | null);
    if (edit === null) {
      return {
        error: `Error: edit ${i + 1} needs the strings "old_text" and "new_text" — e.g. {"old_text": "Fee: 10", "new_text": "Fee: 12"} — or, instead of "old_text", "row" and "column" for a table cell, or "starts_with" and "ends_with" for a passage.`,
      };
    }
    edits.push(edit);
  }
  return edits;
}

export async function vaultEdit(
  ctx: WriteContext,
  args: Record<string, unknown>,
): Promise<McpToolResult> {
  const located = ctx.scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  const { vault, path } = located;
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
  const comments = await refuseCommentFile(ctx, vault, path);
  if (comments !== null) {
    return comments;
  }
  const edits = parseEdits(args['edits']);
  if ('error' in edits) {
    return fail(edits.error);
  }
  const file = await currentText(ctx.deps, vault.id, path);
  if (file === null) {
    return fail(
      `Error: there is no file "${path}" in ${vault.name} to edit. Check the path with vault_list, or create the file with vault_write (mode "create").`,
    );
  }
  const result = applyTextEdits(draftOf(ctx, vault.id, path, file.text) ?? file.text, edits, ctx.given?.text(vault.id, path));
  if (!result.ok) {
    await ctx.scope.noteRead(vault.id, path); // the refusal quotes the file's nearest line
    return fail(result.error);
  }
  // req-829: the reason a suggestion carries beside it.
  const why = typeof args['why'] === 'string' ? args['why'] : undefined;
  const done = await commit(ctx, vault, path, file, result.text, 'overwrite', false, why);
  if (typeof done !== 'string') {
    return done;
  }
  return ok(
    `Edited ${path}: ${plural(result.replacements, 'replacement')} at line${result.lines.length === 1 ? '' : 's'} ${result.lines.join(', ')}.${
      result.passages.length === 0 ? '' : ` Replaced: ${result.passages.join('; ')}.`
    }${done}`,
  );
}

/** The same edits as {@link vaultEdit}, but the change waits for the owner, in a call that writes what he asks for. */
export function vaultPropose(ctx: WriteContext, args: Record<string, unknown>): Promise<McpToolResult> {
  if (ctx.steps === undefined || ctx.suggest === undefined) {
    return Promise.resolve(fail('Error: there is no tool "vault_propose".'));
  }
  const { steps: _steps, ...waiting } = ctx;
  return vaultEdit({ ...waiting, onlyProposes: true }, args);
}

export async function vaultWrite(
  ctx: WriteContext,
  args: Record<string, unknown>,
): Promise<McpToolResult> {
  const located = ctx.scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  const { vault, path } = located;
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
  const comments = await refuseCommentFile(ctx, vault, path);
  if (comments !== null) {
    return comments;
  }
  const mode = args['mode'];
  if (mode !== 'create' && mode !== 'append' && mode !== 'overwrite') {
    return fail(
      'Error: vault_write needs `mode`: "create" (a new file), "append" (add to the end) or "overwrite" (replace the whole file).',
    );
  }
  if (typeof args['content'] !== 'string') {
    return fail('Error: vault_write needs `content` as a string.');
  }
  const content = args['content'].replace(/\r\n/g, '\n');
  const file = await currentText(ctx.deps, vault.id, path);
  if (mode === 'create' && file !== null) {
    return fail(
      `Error: ${path} already exists — nothing was written. Change it with vault_edit, add to it with mode "append", or pick another path.`,
    );
  }
  const elsewhere = mode === 'append' && file === null ? await appendElsewhere(ctx.deps.vault, ctx.scope, vault, path) : null;
  if (elsewhere !== null) {
    return elsewhere;
  }
  const before = (file === null ? undefined : draftOf(ctx, vault.id, path, file.text)) ?? file?.text ?? '';
  const after =
    mode === 'append' && before !== ''
      ? `${before}${before.endsWith('\n') ? '' : '\n'}${content}`
      : content;
  if (file !== null && after === before) {
    return ok(`No change — ${path} already has this content.`);
  }
  // req-830: a write to an existing note waits as one change too — with the reason the model gives, as vault_edit's.
  const why = typeof args['why'] === 'string' ? args['why'] : undefined;
  const done = await commit(
    ctx,
    vault,
    path,
    file,
    after,
    mode === 'append' ? 'append' : 'overwrite',
    mode === 'overwrite',
    why,
  );
  if (typeof done !== 'string') {
    return done;
  }
  if (file === null) {
    noteLeft(ctx, vault.id, path, after);
  }
  const lines = after.split('\n').length;
  return ok(
    (file === null
      ? `Created ${path} (${plural(lines, 'line')}).`
      : mode === 'append'
        ? `Appended to ${path} (now ${plural(lines, 'line')}).`
        : `Replaced the content of ${path} (${plural(lines, 'line')}).`) + done,
  );
}

export type { WriteContext } from './write-context';
