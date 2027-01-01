import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type {
  SettingsButtonOptions,
  SettingsNumberOptions,
  SettingsRowOptions,
  SettingsSelectOptions,
  SettingsTextOptions,
  SettingsToggleOptions,
} from '../../../../shared/plugin-api/renderer';
import { Icon, type IconName } from '../../icons/icon';

/** A control of the plugin builder, with the reason it is greyed; its field comes along, to be put back when a change does not hold. */
type Control<Options, Value, Field = HTMLInputElement> = Omit<Options, 'onChange' | 'value'> & {
  readonly value: Value;
  readonly title?: string;
  onChange(value: Value, field: Field): void;
};

export type SettingsRowText = Control<SettingsTextOptions, string> & {
  /** Every key is a change (the draft waits for the field to be left). */
  readonly live?: boolean;
  readonly placeholder?: string;
  readonly invalid?: boolean;
  /** Invalid, with the red border: no line says why. */
  readonly marked?: boolean;
  /** 72 px, for a whole number. */
  readonly short?: boolean;
};

export interface SettingsRowButton extends Omit<SettingsButtonOptions, 'kind' | 'onClick'> {
  /** An icon button: the label is its tooltip and its name. */
  readonly icon?: IconName;
  readonly kind?: 'ghost' | 'primary' | 'link';
  readonly id?: string;
  /** `data-action`. */
  readonly action?: string;
  /** Its name for a screen reader, where the label alone does not say of what. */
  readonly name?: string;
  readonly title?: string;
  readonly pressed?: boolean;
  readonly expanded?: boolean;
  onClick(event: Event): void;
}

/** One more line under the description. */
export interface SettingsRowLine {
  readonly text: string;
  readonly status?: 'ok' | 'error';
  readonly role?: 'status' | 'alert';
}

/** A plain row as data: what `api.ui.settings` takes, drawn by Angular. */
export interface SettingsRowData extends SettingsRowOptions {
  /** The id of the row's control, which the name labels. */
  readonly id?: string;
  readonly lines?: readonly SettingsRowLine[];
  readonly toggle?: Control<SettingsToggleOptions, boolean>;
  readonly select?: Control<Omit<SettingsSelectOptions, 'options'>, string, HTMLSelectElement> & {
    readonly options: readonly { readonly value: string; readonly label: string; readonly disabled?: boolean }[];
  };
  readonly text?: SettingsRowText;
  readonly number?: Omit<Control<SettingsNumberOptions, number>, 'value'> & { readonly value: number | null; readonly live?: boolean };
  readonly value?: string;
  readonly buttons?: readonly SettingsRowButton[];
}

/**
 * One row of a card: the name, one quiet line of description (only where the
 * label does not say what happens), the control on the right. A plain row is
 * data (`[row]`); a control of its own is projected, with `for` its id so the
 * name labels it, and lines of its own with the `sc-desc` attribute.
 */
@Component({
  selector: 'app-set-row',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: {
    class: 'sc-row',
    '[class.sc-sub]': 'view().sub',
    '[class.sc-danger]': 'view().danger',
    '[attr.data-setting-key]': 'view().key || null',
  },
  templateUrl: './settings-row.html',
})
export class SettingsRow {
  readonly row = input<SettingsRowData | null>(null);
  readonly label = input<string>('');
  readonly description = input<string>('');
  /** The search key (`data-setting-key`). */
  readonly key = input<string>('');
  /** The id of the control the name labels. */
  readonly for = input<string>('');
  /** A dependent option, indented under the row above. */
  readonly sub = input<boolean>(false);

  protected readonly view = computed<SettingsRowData>(
    () => this.row() ?? { label: this.label(), description: this.description(), key: this.key(), id: this.for(), sub: this.sub() },
  );
}

/**
 * A Settings card (req-491, board `settings-cards.html`): the section head and
 * one card of rows. Writes the same DOM as `createSettingsCard` in
 * `settings-builder.ts`, the builder plugins get as `api.ui.settings` --
 * `settings-card.spec.ts` holds the two to one structure.
 *
 * Plain rows are data (`[rows]`, drawn first); a row with a control of its own is
 * projected as `<app-set-row>`, free content as `<div class="sc-block">`, and a
 * button at the head's right takes the `sc-head` attribute.
 */
@Component({
  selector: 'app-set-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsRow],
  host: {
    class: 'sc-group',
    '[attr.data-settings-section]': 'section() || null',
  },
  template: `
    @if (title()) {
      <h3 class="sc-head"><span>{{ title() }}</span><ng-content select="[sc-head]" /></h3>
    }
    <div class="sc-card">
      @for (row of rows(); track row.key ?? row.id ?? row.label) {
        <app-set-row [row]="row" />
      }
      <ng-content />
    </div>
  `,
})
export class SettingsCard {
  /** The section head above the card; none for a page's only card. */
  readonly title = input<string>('');
  /** The page section this group is (`data-settings-section`). */
  readonly section = input<string>('');
  readonly rows = input<readonly SettingsRowData[]>([]);
}
