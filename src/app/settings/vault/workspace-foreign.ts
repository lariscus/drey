// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { WorkspaceView } from '../../../../shared/ipc-api';
import { foreignUnreadable, type ForeignChange } from '../../../../packages/workspace/src/foreign-marks';
import { I18nPipe, I18nService } from '../../i18n';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { piaSourceKey } from '../../workspace/pia-rule-key';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/** A marked folder: its key in the workspace file, its name, and where it lies. */
interface ForeignRow {
  readonly key: string;
  readonly name: string;
  readonly line: string;
}

/**
 * *Text from others* of one workspace (ADR-0152): the folders whose text he did not write, a row each, with *Remove* and
 * *Add folder…*. The card shows and reports; the page writes the change and picks the folder.
 */
@Component({
  selector: 'app-workspace-foreign',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  templateUrl: './workspace-foreign.html',
  styles: `
    .wf-problem { color: var(--status-modified); }
    button:disabled { opacity: 0.5; }
    :host { display: contents; }
  `,
})
export class WorkspaceForeign {
  readonly workspace = input.required<WorkspaceView>();
  /** Why *Add folder…* placed nothing; null when there is nothing to say. */
  readonly notice = input<string | null>(null);
  readonly changed = output<ForeignChange>();
  readonly addFolder = output<void>();

  private readonly i18n = inject(I18nService);

  /** The marks in the workspace file cannot be read whole: a change here would not be written. */
  protected readonly unreadable = computed(() => foreignUnreadable(this.workspace().problems));

  protected readonly rows = computed<readonly ForeignRow[]>(() => (this.workspace().foreign ?? []).map((key) => this.row(key)));

  private row(key: string): ForeignRow {
    const at = key.indexOf('/');
    const sourceKey = at < 0 ? key : key.slice(0, at);
    const source = this.workspace().sources.find((one) => piaSourceKey(one).toLowerCase() === sourceKey.toLowerCase());
    if (at < 0) {
      return { key, name: source?.name ?? key, line: source?.path ?? this.i18n.t('workspace.pia.gone_source') };
    }
    const missing = this.workspace().foreignMissing?.includes(key) === true;
    return { key, name: key.slice(at + 1), line: this.i18n.t(missing ? 'workspace.pia.gone_folder' : 'workspace.pia.in_source', { name: source?.name ?? sourceKey }) };
  }

  protected remove(key: string): void {
    this.changed.emit({ key, on: false });
  }
}
