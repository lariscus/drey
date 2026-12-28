import { ChangeDetectionStrategy, Component, HostListener, computed, inject } from '@angular/core';
import { visibleArgs, visibleLine } from '../../../shared/visible-text';
import { I18nPipe, I18nService } from '../i18n';
import { foreignReason } from '../llm';
import { VaultService } from '../vault';
import { ToolApprovalService } from './tool-approval.service';
import { vaultQuestion } from './vault-question';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { ModalFocusDirective } from '../services/modal-focus.directive';

/**
 * Asks before one external tool call runs (ADR-0063): which service, which
 * tool, and exactly what would be sent. Escape denies.
 */
@Component({
  selector: 'app-tool-approval-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, ModalFocusDirective, OverlayGuardDirective],
  templateUrl: './tool-approval-dialog.html',
  styleUrl: './tool-approval-dialog.css',
})
export class ToolApprovalDialog {
  protected readonly approvals = inject(ToolApprovalService);
  private readonly i18n = inject(I18nService);
  private readonly vaults = inject(VaultService).vaults;

  protected readonly request = computed(() => this.approvals.pending());
  protected readonly waiting = computed(() => this.approvals.waiting());
  /** The question in his words, for Drey's own vault tools; null: the call is shown as it is. */
  protected readonly plain = computed(() => {
    const request = this.request();
    const [only, ...more] = this.vaults();
    return request === null ? null : vaultQuestion(this.i18n, request, more.length === 0 ? (only?.name ?? null) : null);
  });
  /** The address a page named, whole; null for every other question. */
  protected readonly opens = computed(() => {
    const opens = this.request()?.opens;
    return opens === undefined ? null : visibleLine(opens);
  });
  protected readonly argsText = computed(() => {
    const opens = this.opens();
    if (opens !== null) {
      return opens;
    }
    const args = this.request()?.args ?? {};
    return Object.keys(args).length === 0 ? '(no arguments)' : visibleArgs(args);
  });

  /** Names come from a connected server or a plugin: characters that make them look like others are written out. */
  protected readonly toolName = computed(() => visibleLine(this.request()?.tool ?? ''));
  protected readonly sourceName = computed(() => visibleLine(this.request()?.sourceName ?? ''));

  protected readonly asker = computed(() => {
    const program = this.request()?.program;
    return program === undefined ? 'The assistant' : program === null ? this.i18n.t('confirm.program_unnamed') : visibleLine(program);
  });

  /** What the conversation read from others, when that is why he is asked. */
  protected readonly foreignText = computed(() => foreignReason(this.i18n, this.request()?.foreign));

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.request() !== null) {
      void this.approvals.answer('deny');
    }
  }

  protected allow(): void {
    void this.approvals.answer('allow');
  }

  protected always(): void {
    void this.approvals.answer('always');
  }

  protected deny(): void {
    void this.approvals.answer('deny');
  }
}
