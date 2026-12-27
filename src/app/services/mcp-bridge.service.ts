import { Injectable, inject } from '@angular/core';
import { McpWriteRequest } from '../../../shared/ipc-api';
import { pickPreviewStyle } from '../../../shared/text-diff';
import { visibleLine } from '../../../shared/visible-text';
import { I18nService } from '../i18n';
import { ConfirmationService, foreignReason } from '../llm';
import { VaultService } from '../vault';

/**
 * Renderer side of the vault MCP server (ADR-0021):
 *
 *  - a `vault_write` an MCP client asked for is pushed here as a
 *    `McpWriteRequest`; it goes through the shared confirmation diff and
 *    the decision is sent back (`resolveMcpWrite`). YOLO mode skips this
 *    entirely -- the main process never sends the request.
 *
 * The tree refresh after a write used to live here too; since ADR-0045
 * the `vault:changed` push is subscribed by `VaultService` for every
 * change source (watcher, manual refresh, MCP write), so this service
 * only handles the confirmation flow.
 *
 * Instantiated once from `App`; the subscriptions live for the app's
 * lifetime, so there is no teardown.
 */
@Injectable({ providedIn: 'root' })
export class McpBridgeService {
  private readonly confirmation = inject(ConfirmationService);
  private readonly i18n = inject(I18nService);

  private started = false;
  /** The questions main still waits for, each with what takes it back. */
  private readonly open = new Map<number, AbortController>();

  start(): void {
    if (this.started || typeof window === 'undefined' || !window.dreyApi) {
      return;
    }
    this.started = true;

    window.dreyApi.onMcpWriteRequest?.((request) => void this.confirm(request));
    window.dreyApi.onMcpWriteWithdrawn?.((id) => this.open.get(id)?.abort());
  }

  private async confirm(request: McpWriteRequest): Promise<void> {
    let approved = false;
    const withdrawn = new AbortController();
    this.open.set(request.id, withdrawn);
    try {
      // A cross-vault write names its vault in the summary; the default
      // active-vault case keeps the bare path (old payloads too).
      const target =
        request.vaultId !== undefined
          ? `${request.path} in folder ${request.vaultName ?? request.vaultId}`
          : request.path;
      approved = await this.confirmation.request({
        title:
          request.mode === 'reply'
            ? this.i18n.t('confirm.reply_title')
            : request.origin === 'assistant'
            ? 'Apply a change from the Assistant'
            : request.program
            ? this.i18n.t('confirm.program_title', { program: visibleLine(request.program) })
            : this.i18n.t('confirm.program_unnamed_title'),
        summary:
          request.mode === 'reply'
            ? this.i18n.t('confirm.reply_summary', { note: target })
            : request.mode === 'create'
            ? `Create ${target}`
            : request.after === ''
              ? `Delete ${target}`
              : `${request.mode === 'append' ? 'Append to' : 'Overwrite'} ${target}`,
        // ADR-0141 rule 3: a change asked because the conversation read Private says so.
        ...(request.reason === 'private-read' ? { tag: this.i18n.t('confirm.private_read') } : {}),
        ...(request.foreign === undefined ? {} : { reason: foreignReason(this.i18n, request.foreign) ?? '' }),
        previewStyle: pickPreviewStyle(request.before, request.after),
        before: request.before,
        after: request.after,
      }, withdrawn.signal, () => void window.dreyApi?.mcpWriteShown?.(request.id));
    } finally {
      this.open.delete(request.id);
      await window.dreyApi?.resolveMcpWrite?.(request.id, approved);
    }
  }
}
