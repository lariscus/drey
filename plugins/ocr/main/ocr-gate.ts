/**
 * An image OCR sends to the active provider is a file of a folder like any other — the read point holds for it
 * (`shared/vault-tools/access.ts`, ADR-0141). The reader is the OCR request itself: the active
 * connection and its model. A closed folder — *Deny*, or *Private* for a connection without the owner's flag —
 * refuses the run before the image is read. Outside a workspace there is no gate. When the workspaces cannot be read,
 * or no vault is active, the run is refused.
 *
 * The image is judged by its name and, through the host's read point (`ctx.vault.judgeRead`, SDK 1.189), where it
 * really lies: a link from an open folder to an image of a closed one, or to a key file, is refused like that image.
 */
import type { MainPluginContext } from '../../../shared/plugin-api';
import { decideAccess, isClosed, readsPrivate, vaultAccessOf, type VaultAccess } from '../../../shared/vault-tools';

/** What the gate reads of the host. */
export type OcrGateContext = Pick<MainPluginContext, 'vault' | 'appConfig' | 'i18n'>;

/** The vault the request's image lies in: the one it names, else the active one; undefined without either. */
export async function vaultOfRequest(ctx: OcrGateContext, request: { readonly vaultId?: string }): Promise<string | undefined> {
  return request.vaultId ?? (await ctx.vault.listVaults().catch(() => [])).find((vault) => vault.active === true)?.id;
}

/** The refusal the owner reads (a catalog text), or null when the image of that vault may go to the model. */
export async function ocrRefusal(ctx: OcrGateContext, imageVaultPath: string, vaultId: string | undefined): Promise<string | null> {
  const mayReadPrivate = readsPrivate(ctx.appConfig.get().llm);
  let access: VaultAccess | undefined;
  try {
    access = vaultAccessOf(await ctx.vault.listWorkspaces(), mayReadPrivate);
  } catch {
    return ctx.i18n.t('ocr.main.access_unreadable');
  }
  if (access !== undefined && vaultId === undefined) {
    return ctx.i18n.t('ocr.main.access_unreadable');
  }
  const decision = vaultId === undefined ? null : decideAccess(access, vaultId, imageVaultPath);
  if (isClosed(decision)) {
    return ctx.i18n.t(decision === 'local' ? 'ocr.main.local_only' : 'ocr.main.denied', { path: imageVaultPath });
  }
  return realRefusal(ctx, imageVaultPath, { mayReadPrivate, ...(vaultId === undefined ? {} : { vaultId }) });
}

/** The read point's verdict where the image really lies; a host without `judgeRead` judges by name only. */
async function realRefusal(ctx: OcrGateContext, path: string, opts: { readonly vaultId?: string; readonly mayReadPrivate: boolean }): Promise<string | null> {
  if (ctx.vault.judgeRead === undefined) {
    return null;
  }
  const verdict = await ctx.vault.judgeRead(path, opts);
  return verdict.closed === null ? null : ctx.i18n.t('ocr.main.not_readable', { path });
}
