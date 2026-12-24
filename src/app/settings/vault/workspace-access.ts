// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { WorkspaceSourceView, WorkspaceView } from '../../../../shared/ipc-api';
import type { MessageKey } from '../../../../shared/i18n';
import {
  PIA_ACCESS_DEFAULT,
  piaFolderRules,
  piaSourceRule,
  piaUnreadable,
  type PiaAccess,
  type PiaAccessState,
  type PiaChange,
} from '../../../../packages/workspace/src/pia-access';
import { I18nPipe, I18nService } from '../../i18n';
// eslint-disable-next-line drey/module-barrel -- through the barrel this import closes a runtime ring (check-cycles)
import { piaSourceKey } from '../../workspace/pia-rule-key';
import { SettingsCard, SettingsRow } from '../settings-card/settings-card';

/** One row of a list (req-820): a source — its root — or a folder inside one. */
export interface PiaListEntry {
  /** The key of its rule: a source's, or `<source>/<folder>`, as the definition holds it. */
  readonly key: string;
  readonly name: string;
  /** The row's second line: what a source is and where it lies, or the source a folder lies in. */
  readonly line: string;
  readonly source: boolean;
}

/** One list of the card (req-820): the rows whose rule is `state`. */
export interface PiaList {
  readonly id: 'allow' | 'local' | 'deny';
  readonly state: PiaAccessState;
  readonly label: string;
  readonly description: string;
  readonly entries: readonly PiaListEntry[];
  /** *Add folder…* stands under the list. */
  readonly add: boolean;
}

/**
 * *Pia's access* of one workspace (req-814): what Pia may read, in its second shape since
 * req-820. One sentence and the lists — *Allow*, what she reads without asking, *Local only* (req-819), what
 * only a model on this computer reads, and *Deny*, what she never reads and may not ask for (owner, 2026-12-11) —
 * each a row per folder with *Remove* and *Add folder…*; a folder on no list is the default. Every rule of the right stands on exactly one list. When the default is not *ask* (the workspace file
 * says so: set by hand, or with the card's first shape) a quiet row says what
 * the rest is, with the way back. There is no *On request* list (one read point, 2026-12-21).
 *
 * The card only shows and reports: every change leaves as one rule change (`changed`), and the page writes it
 * into the workspace's definition (`pia:`); *Add folder…* is reported with the state of its list, the page picks
 * the folder. Nothing reads the right yet — that is the gate, the concept's row 2.
 *
 * It is a leaf on purpose: the card imports no service of the workspace module. That module's barrel
 * leads back to this page through the Settings screen, a ring of `src/app` that the test build only
 * bears while nothing adds a second way into it.
 */
@Component({
  selector: 'app-workspace-access',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, SettingsCard, SettingsRow],
  templateUrl: './workspace-access.html',
  styles: `
    .wa-problem { color: var(--status-modified); }
    button:disabled { opacity: 0.5; }
    :host { display: contents; }
  `,
})
export class WorkspaceAccess {
  readonly workspace = input.required<WorkspaceView>();
  /** The right the rows show. */
  readonly right = input.required<PiaAccess>();
  /** Why *Add folder…* placed nothing; null when there is nothing to say. */
  readonly notice = input<string | null>(null);
  /** A change on the card. */
  readonly changed = output<PiaChange>();
  /** *Add folder…* under one list, with the state that list gives: `open` under *Allow*, `local` under *Local only*, `none` under *Deny*. */
  readonly addFolder = output<PiaAccessState>();

  private readonly i18n = inject(I18nService);

  /** The lists in the workspace file cannot be read whole: a change here would not be written. */
  protected readonly unreadable = computed(() => piaUnreadable(this.workspace().problems));

  /** The names of the three states a list stands for; a stored `ask` is a folder on no list and has none. */
  protected readonly labels = computed<Partial<Record<PiaAccessState, string>>>(() => ({
    open: this.i18n.t('workspace.pia.state.open'),
    none: this.i18n.t('workspace.pia.state.none'),
    local: this.i18n.t('workspace.pia.state.local'),
  }));

  /** The default of the workspace file is not *ask*: the lists alone do not say what counts for the rest. */
  protected readonly defaultElsewhere = computed(() => this.right().default !== PIA_ACCESS_DEFAULT);

  /** The lists, from the most open to the closed. A rule stored `ask` stands on none: its folder reads as one on no list. */
  protected readonly lists = computed<readonly PiaList[]>(() => {
    const list = (id: PiaList['id'], state: PiaAccessState, label: MessageKey, description: MessageKey, add: boolean): PiaList => ({
      id,
      state,
      label: this.i18n.t(label),
      description: this.i18n.t(description),
      entries: this.entries(state),
      add,
    });
    return [
      list('allow', 'open', 'workspace.pia.allow', 'workspace.pia.allow_desc', true),
      list('local', 'local', 'workspace.pia.local', 'workspace.pia.local_desc', true),
      list('deny', 'none', 'workspace.pia.deny', 'workspace.pia.deny_desc', true),
    ];
  });

  /**
   * The rows of one list, and every rule of the right on one of them: the sources of the workspace whose rule is
   * `state`, in the workspace's order (found as the gate finds a rule, whatever its case); then a rule on a source
   * the workspace no longer has; then the single folders, by key.
   */
  private entries(state: PiaAccessState): readonly PiaListEntry[] {
    const right = this.right();
    const listed = new Set<string>();
    const known: PiaListEntry[] = [];
    for (const source of this.workspace().sources) {
      const rule = piaSourceRule(right, piaSourceKey(source));
      if (rule !== undefined && rule.state === state) {
        listed.add(rule.key);
        known.push({ key: rule.key, name: source.name, line: this.sourceLine(source), source: true });
      }
    }
    const gone = Object.entries(right.sources ?? {})
      .filter(([key, own]) => own === state && !listed.has(key))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key]): PiaListEntry => ({ key, name: key, line: this.i18n.t('workspace.pia.gone_source'), source: true }));
    const folders = piaFolderRules(right)
      .filter((rule) => rule.state === state)
      .map((rule): PiaListEntry => ({ key: rule.key, name: rule.folder, line: this.folderLine(rule.key, rule.source), source: false }));
    return [...known, ...gone, ...folders];
  }

  /** A source's second line: what Drey found, and where it is on this device. */
  private sourceLine(source: WorkspaceSourceView): string {
    const what = this.i18n.t(source.kind === 'main' ? 'workspace.settings.what.main' : source.git === true ? 'workspace.settings.what.git' : 'workspace.settings.what.folder');
    const where = source.exists ? source.path : this.i18n.t('workspace.missing');
    return `${what} · ${where}`;
  }

  /** A folder's second line: the source it lies in, or that it is not there. Its rule counts for the path all the same. */
  private folderLine(key: string, source: string): string {
    const missing = this.workspace().piaMissing?.includes(key) === true;
    return this.i18n.t(missing ? 'workspace.pia.gone_folder' : 'workspace.pia.in_source', { name: this.sourceName(source) });
  }

  /** The name a folder's source is shown under: the main folder is the workspace's name there. */
  private sourceName(key: string): string {
    return this.workspace().sources.find((source) => piaSourceKey(source) === key)?.name ?? key;
  }

  protected remove(entry: PiaListEntry): void {
    this.changed.emit({ op: 'remove', list: entry.source ? 'sources' : 'folders', key: entry.key });
  }

  protected add(state: PiaAccessState): void {
    this.addFolder.emit(state);
  }

  /** The way back to the lists' premise: the default is dropped, every folder on no list reads as one. */
  protected resetDefault(): void {
    this.changed.emit({ op: 'default', state: PIA_ACCESS_DEFAULT });
  }
}
