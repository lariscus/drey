/**
 * `vault_move` and `vault_delete` (ADR-0071): the changes a diff cannot
 * show — asked as an action where the write rule says so (a delete every
 * time), carried out through the host's rename (links kept, ADR-0059) or
 * delete, then announced.
 */
import { isLinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import type { RenameLinksResult } from '../ipc-api';
import { LINKS_UNREAD } from '../link-rewrite/rewriter';
import { NOTE_FILE } from '../wikilinks';
import { locateMove } from './move-check';
import { nobodyToAsk } from './foreign';
import { isOpenPlace } from './search-gaps';
import { fail, failBy, ok, plural, refuse, type McpToolResult } from './types';
import { raceSignal, refuseCommentFile, refuseProtected, refuseReadOnly, refuseUngranted, WRITES_OFF, type WriteContext } from './write-context';

/**
 * What the move left undone; a note this caller may not read is counted, never named, and one that could not be read
 * is not even counted: with nothing to change in it that would only tell that it is there.
 */
function notUpdated(failed: RenameLinksResult['failed'], open: (path: string) => boolean): string[] {
  const named = failed.filter(({ path }) => open(path));
  const hidden = failed.filter(({ path, reason }) => !open(path) && reason !== LINKS_UNREAD).length;
  return [
    ...(named.length > 0 ? [`Could not update: ${named.map(({ path, reason }) => `${path}: ${reason}`).join('; ')}.`] : []),
    ...(hidden > 0 ? [`${plural(hidden, 'other file')} could not be updated.`] : []),
  ];
}

/** The refusal of a change that text from others makes a question, where nobody can be asked; null: it may be asked. */
function unaskable(ctx: WriteContext, foreign: readonly string[]): McpToolResult | null {
  return foreign.length > 0 && ctx.deps.mayAsk?.() === false ? refuse(nobodyToAsk(foreign)) : null;
}

export async function vaultMove(
  ctx: WriteContext,
  args: Record<string, unknown>,
): Promise<McpToolResult> {
  if (ctx.rule === 'off') {
    return fail(WRITES_OFF);
  }
  const located = await locateMove(ctx, args);
  if ('content' in located) {
    return located;
  }
  const { vault, from, to } = located;
  const takes = located.private.length === 0 ? {} : { private: located.private.join(', ') };
  // ADR-0141 rule 3: a conversation that read *Private* asks every move — wherever it lands, a move rewrites the links
  // in other notes (ADR-0059), and the new name may come from *Private*. And a move out of *Private* is always asked.
  // So is a folder that holds a *Private* one, and the question names that one.
  const asked = located.private.length > 0 || (await ctx.scope.moveAsks(vault.id, from, to));
  // ADR-0152: and every move of a conversation that read text from others.
  const foreign = ctx.scope.foreignSources;
  if (ctx.rule === 'confirm' || asked || foreign.length > 0) {
    const unasked = unaskable(ctx, foreign);
    if (unasked !== null) {
      return unasked;
    }
    const reason = { ...(asked ? { reason: 'private-read' as const } : {}), ...(foreign.length > 0 ? { foreign } : {}) };
    const approved = await raceSignal(ctx.deps.approve({ tool: 'vault_move', args: { from, to, vault: vault.name, ...takes }, ...reason }, ctx.signal), ctx.signal);
    if (!approved) {
      return fail(
        'Error: the user declined the move — nothing was changed. Do not try again unless they ask.',
      );
    }
  }
  const { openDocs } = ctx.deps;
  // Notes with unsaved changes get their links rewritten in the buffer,
  // not in the file: the next save would undo a rewrite on disk (ADR-0059).
  const unsaved: { path: string; content: string }[] = [];
  for (const doc of (await openDocs?.dirty()) ?? []) {
    // A tab a plugin closes to tools takes no rewritten links: it goes the way of its file, which refuses.
    if (doc.vaultId === vault.id && NOTE_FILE.test(doc.path) && (await ctx.scope.closedRefusal(vault.id, doc.path)) === null) {
      unsaved.push({ path: doc.path, content: doc.content });
    }
  }
  let result;
  try {
    const request = { fromRel: from, toRel: to, fromVaultId: vault.id, toVaultId: vault.id, buffers: unsaved };
    result = await ctx.deps.rename(request, ctx.mayTravel);
  } catch (err) {
    return failBy(
      err,
      `Error: could not move ${from} — ${err instanceof Error ? err.message : String(err)}. Check both paths with vault_list.`,
    );
  }
  if (openDocs !== undefined) {
    await openDocs.moved(vault.id, result.from ?? from, result.path);
    for (const asset of result.assets) {
      if (asset.kind === 'move') {
        await openDocs.moved(vault.id, asset.from, asset.to);
      }
    }
  }
  // The links go into the text the tab holds now: the owner may have typed since.
  const failed = [...result.failed];
  const relinked: string[] = [];
  for (const buffer of result.buffers) {
    const taken = await openDocs?.relink(vault.id, buffer.path, buffer.replacements);
    if (taken === true) {
      relinked.push(buffer.path);
    } else {
      const reason = taken === null ? 'its open tab gave no answer, so it is not known whether it took the change' : 'its open tab did not take the change';
      failed.push({ path: buffer.path, reason });
    }
  }
  if (foreign.length > 0) {
    await ctx.deps.wroteAfterForeign?.({ vaultId: vault.id, path: result.path }, foreign);
  }
  ctx.deps.announceRefresh(vault.id, { from: result.from ?? from, to: result.path });
  if (result.written.length > 0) {
    // The notes whose links were rewritten: open tabs of them reload.
    ctx.deps.announce({ vaultId: vault.id, changedPaths: result.written, deletedPaths: [] });
  }
  // A note closed to the caller keeps its links too, but it is not told so.
  const open = (path: string): boolean => isOpenPlace(ctx.scope, vault.id, path);
  const linked = [...result.written, ...relinked].filter(open).length;
  const told = ok(
    [
      `Moved ${from} → ${result.path}.`,
      ...(linked > 0 ? [`Links updated in ${plural(linked, 'note')}.`] : []),
      ...(result.assets.length > 0 ? [`${plural(result.assets.length, 'attachment')} moved with it.`] : []),
      ...notUpdated(failed, open),
    ].join(' '),
  );
  return { ...told, movedTo: result.path };
}

export async function vaultDelete(
  ctx: WriteContext,
  args: Record<string, unknown>,
): Promise<McpToolResult> {
  if (ctx.rule === 'off') {
    return fail(WRITES_OFF);
  }
  const located = ctx.scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  const { vault, path } = located;
  const ungranted = refuseUngranted(ctx, vault);
  if (ungranted !== null) {
    return ungranted;
  }
  const gated = await ctx.scope.writeRefusal(vault.id, path);
  if (gated !== null) {
    return refuse(gated);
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
  const before = await binnedText(ctx, vault, path);
  if (before === null) {
    return noSuchFile(vault, path);
  }
  const foreign = ctx.scope.foreignSources;
  const unasked = unaskable(ctx, foreign);
  if (unasked !== null) {
    return unasked;
  }
  const refused = await askDeletion(ctx, vault, path, before);
  if (refused !== null) {
    return refused;
  }
  const { trashed } = await ctx.deps.vault.deleteEntry(path, vault.id);
  // Its tab goes with it, as after a delete in the Files panel.
  await ctx.deps.openDocs?.closed(vault.id, path);
  ctx.deps.announce({ vaultId: vault.id, changedPaths: [], deletedPaths: [path] });
  return ok(trashed ? `Moved ${path} to the recycle bin.` : `Deleted ${path}.`);
}

interface NamedVault {
  readonly id: string;
  readonly name: string;
}

const noSuchFile = (vault: NamedVault, path: string): McpToolResult =>
  fail(`Error: there is no file "${path}" in ${vault.name}. vault_delete removes single files — check the path with vault_list.`);

/** What the bin would get: the text on disk, '' for a file refused only for its second name there (D-337); null: no such file (a folder cannot be read, and deleting one is not offered). */
async function binnedText(ctx: WriteContext, vault: NamedVault, path: string): Promise<string | null> {
  try {
    return (await ctx.deps.vault.readFile(path, vault.id)).content;
  } catch (error) {
    return isLinkedFileRefusal(error) ? '' : null;
  }
}

/**
 * Asked every time, whatever the write rule: a diff cannot show it. The bin gets the file, not what its tab holds. His
 * yes may come hours later and is for the file he was asked about: one that changed meanwhile is asked anew.
 */
async function askDeletion(ctx: WriteContext, vault: NamedVault, path: string, first: string): Promise<McpToolResult | null> {
  const foreign = ctx.scope.foreignSources;
  let asked = first;
  let changed = {};
  for (;;) {
    const unsaved = (await ctx.deps.openDocs?.peek(vault.id, path))?.dirty === true ? { unsaved_changes: 'The open tab has changes that are not saved. The recycle bin gets the last saved text only.' } : {};
    const approved = await raceSignal(
      ctx.deps.approve({ tool: 'vault_delete', args: { path, vault: vault.name, ...unsaved, ...changed }, ...(ctx.scope.bound ? { reason: 'private-read' as const } : {}), ...(foreign.length > 0 ? { foreign } : {}) }, ctx.signal),
      ctx.signal,
    );
    if (!approved) {
      return fail('Error: the user declined the deletion — nothing was changed. Do not try again unless they ask.');
    }
    const now = await binnedText(ctx, vault, path);
    if (now === null) {
      return noSuchFile(vault, path);
    }
    if (now === asked) {
      return null;
    }
    asked = now;
    changed = { changed: 'The file was changed while you were asked, so it is asked again.' };
  }
}
