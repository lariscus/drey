import type {
  ChatAttachment,
  MainPluginContext,
  MainPluginModule,
} from '../../../shared/plugin-api';
import { DEFAULT_MAX_OUTPUT_TOKENS } from '../../../shared/app-config';
import { connectionKey } from '../../../shared/config/connection-key';
import { isPicturePath } from '../../../shared/pictures';
import {
  parseOcrPayload,
  stripCutFence,
  stripOuterFence,
  type OcrOutcome,
  type OcrRequest,
} from '../shared/ocr';
import { OCR_SYSTEM, OCR_USER } from '../shared/ocr-prompt';
import { ocrRefusal, vaultOfRequest } from './ocr-gate';

/**
 * The ocr plugin's main entry: one backend method, `ocr`, that
 * resolves a vault image, has it drawn anew (`ctx.llm.picturesFor`), and asks the ACTIVE provider to
 * transcribe it (`ctx.llm.chat` with `attachments` — the renderer-side LLM
 * facade cannot carry images, so this side owns the call).
 *
 * Cancellation rides the base `LlmTaskRegistry`: `taskId` is minted in the
 * renderer and Cancel calls `api.llm.cancelTask(taskId)`, which aborts the
 * in-flight chat here (ADR-0014: no timeout, the user decides).
 *
 * NOTE: never name the top-level export `module` — shadowing the CJS
 * `module` binding makes Node's module detection load the compiled file as
 * a broken ES module (the e2e suite caught exactly that).
 */

/** `electron/llm` is not importable from a plugin — the local copy. */
function isAbortError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError');
}

/** The image as every picture goes to a model: drawn anew, and only to one that sees (ADR-0186). */
async function pictureOf(ctx: MainPluginContext, file: string, { imageVaultPath, taskId }: OcrRequest): Promise<ChatAttachment> {
  const made = await ctx.llm.picturesFor([file], taskId === undefined ? {} : { taskId });
  if (made === null) {
    throw new Error(ctx.i18n.t('ocr.main.blind'));
  }
  const picture = made[0];
  if (picture === null || picture === undefined) {
    throw new Error(ctx.i18n.t('ocr.main.no_picture', { path: imageVaultPath }));
  }
  return picture;
}

/** One OCR run; throws user-facing Errors, resolves `{kind:'cancelled'}` on abort. */
export async function runOcr(ctx: MainPluginContext, request: OcrRequest): Promise<OcrOutcome> {
  const { imageVaultPath, taskId } = request;
  if (!ctx.llm.enabled()) {
    throw new Error('LLM features are disabled (Settings → Assistant).');
  }
  if (!ctx.llm.capabilities().imageAttachments) {
    throw new Error('The active LLM provider cannot read images.');
  }

  // The image is judged for this connection: it goes there or nowhere.
  const judged = connectionKey(ctx.appConfig.get().llm);
  // Decided once: the image that is judged is the image that is read.
  const vaultId = await vaultOfRequest(ctx, request);
  // The workspace's access lists decide before the image is read.
  const refusal = await ocrRefusal(ctx, imageVaultPath, vaultId);
  if (refusal !== null) {
    throw new Error(refusal);
  }
  const absolute = ctx.vault.resolveAssetPath(imageVaultPath, vaultId === undefined ? undefined : { vaultId });
  if (absolute === null) {
    throw new Error(`Image not found in the vault: ${imageVaultPath}`);
  }
  if (!isPicturePath(imageVaultPath)) {
    throw new Error(`Unsupported image type: ${imageVaultPath.slice(imageVaultPath.lastIndexOf('.'))}`);
  }
  try {
    const attachment = await pictureOf(ctx, absolute, request);
    if (connectionKey(ctx.appConfig.get().llm) !== judged) {
      throw new Error(ctx.i18n.t('ocr.main.connection_changed'));
    }
    const result = await ctx.llm.chat(
      [
        { role: 'system', content: OCR_SYSTEM },
        { role: 'user', content: OCR_USER },
      ],
      {
        ...(taskId !== undefined ? { taskId } : {}),
        // A full page needs more than a provider's own fallback; the owner's limit is the chat's.
        maxOutputTokens: ctx.appConfig.get().llm.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        temperature: 0.2, // D-223: the provider sends none of its own
        attachments: [attachment],
        onDelta: (delta) => ctx.ipc.emit('ocr:delta', { taskId, text: delta }),
      },
    );
    const text = result.text.trim();
    return result.truncated === true ? { kind: 'ok', text: stripCutFence(text), cut: true } : { kind: 'ok', text: stripOuterFence(text) };
  } catch (err) {
    if (isAbortError(err)) {
      return { kind: 'cancelled' };
    }
    if (err instanceof TypeError && /^fetch failed/i.test(err.message)) {
      // undici's opaque transport failure — the endpoint is unreachable.
      throw new Error(
        `Could not reach the LLM endpoint — is the provider server running? ` +
          `(Settings → Assistant; ${String(err)})`,
      );
    }
    throw err;
  }
}

const plugin: MainPluginModule = {
  async activate(ctx: MainPluginContext) {
    ctx.ipc.handle('ocr', (payload) => runOcr(ctx, parseOcrPayload(payload)));
    ctx.log('activated');
  },
};

export default plugin;
