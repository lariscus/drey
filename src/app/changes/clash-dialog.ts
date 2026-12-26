import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import type { ClashAnswer } from '../../../shared/change-steps';
import { I18nPipe } from '../i18n';
import { ModalFocusDirective } from '../services/modal-focus.directive';
import { OverlayGuardDirective } from '../services/overlay-guard.directive';
import { ChangesService } from './changes.service';

/**
 * An Undo meets places he wrote in himself: both texts of each, and which one stays. What he has now is chosen until
 * he says otherwise, so a quick Undo never takes his words.
 */
@Component({
  selector: 'app-clash-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, ModalFocusDirective, OverlayGuardDirective],
  templateUrl: './clash-dialog.html',
  styleUrl: './clash-dialog.css',
  host: { '(document:keydown.escape)': 'cancel()' },
})
export class ClashDialog {
  private readonly changes = inject(ChangesService);
  protected readonly question = this.changes.question;
  protected readonly count = computed(() => this.question()?.clashes.length ?? 0);
  protected readonly answers = linkedSignal<readonly ClashAnswer[]>(() => this.question()?.clashes.map(() => 'now' as const) ?? []);
  protected readonly choices: readonly { readonly answer: ClashAnswer; readonly label: 'changes.clash.mine' | 'changes.clash.before' }[] = [
    { answer: 'now', label: 'changes.clash.mine' },
    { answer: 'before', label: 'changes.clash.before' },
  ];

  protected choose(index: number, answer: ClashAnswer): void {
    this.answers.update((answers) => answers.map((one, i) => (i === index ? answer : one)));
  }

  protected apply(): void {
    this.question()?.answer(this.answers());
  }

  protected cancel(): void {
    this.question()?.answer(null);
  }
}
