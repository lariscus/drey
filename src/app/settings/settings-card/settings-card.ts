import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * A Settings card (req-491, board `settings-cards.html`): the section head and
 * one card of rows. Writes the same DOM as `createSettingsCard` in
 * `settings-builder.ts`, the builder plugins get as `api.ui.settings` --
 * `settings-card.spec.ts` holds the two to one structure.
 *
 * Project `<app-set-row>`s and, where a page truly needs free content, a
 * `<div class="sc-block">`; a button at the head's right takes the
 * `sc-head` attribute.
 */
@Component({
  selector: 'app-set-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'sc-group',
    '[attr.data-settings-section]': 'section() || null',
  },
  template: `
    @if (title()) {
      <h3 class="sc-head"><span>{{ title() }}</span><ng-content select="[sc-head]" /></h3>
    }
    <div class="sc-card"><ng-content /></div>
  `,
})
export class SettingsCard {
  /** The section head above the card; none for a page's only card. */
  readonly title = input<string>('');
  /** The page section this group is (`data-settings-section`). */
  readonly section = input<string>('');
}

/**
 * One row of a card: the name, one quiet line of description (only where the
 * label does not say what happens), the projected control on the right. A
 * switch is `<input type="checkbox" role="switch" class="sc-switch">`. Pass
 * `for` with the control's id so the name labels it; a description that
 * changes at runtime is projected with the `sc-desc` attribute.
 */
@Component({
  selector: 'app-set-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'sc-row',
    '[class.sc-sub]': 'sub()',
    '[class.sc-danger]': 'danger()',
    '[attr.data-setting-key]': 'key() || null',
  },
  template: `
    <div class="sc-text">
      <label class="sc-name" [attr.for]="for() || null">{{ label() }}</label>
      @if (description()) {
        <p class="sc-desc">{{ description() }}</p>
      }
      <ng-content select="[sc-desc]" />
    </div>
    <div class="sc-ctl"><ng-content /></div>
  `,
})
export class SettingsRow {
  readonly label = input.required<string>();
  readonly description = input<string>('');
  /** The search key (`data-setting-key`). */
  readonly key = input<string>('');
  /** The id of the control the name labels. */
  readonly for = input<string>('');
  /** A dependent option, indented under the row above. */
  readonly sub = input<boolean>(false);
  readonly danger = input<boolean>(false);
}
