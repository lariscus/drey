// i18n: catalog
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { BudgetRingsService } from '../budget';
import { I18nPipe } from '../i18n';
import { Icon } from '../icons/icon';
import { DocKindRegistry, StatusItemsService } from '../plugin-host';
import { KeybindingService } from '../keybindings';
import { EditorService } from '../services/editor.service';
import { UpdateService } from '../services/update.service';
import { SettingsTabService } from '../settings/settings-tab.service';
import type { MessageKey } from '../../../shared/i18n';
import { ringShapeOf, type RingShape } from '../../../shared/usage-ring';

/**
 * The 26px status bar pinned to the bottom of the shell: word / character
 * count for the active document (or the pixel size + zoom for an image
 * tab) and the transient green update note (req-45). Settings
 * opens from the menu and `Ctrl+,` (owner, 2026-11-20).
 */
@Component({
  selector: 'app-status-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon],
  templateUrl: './status-bar.html',
  styleUrl: './status-bar.css',
})
export class StatusBar {
  protected readonly editor = inject(EditorService);
  protected readonly update = inject(UpdateService);
  private readonly docKinds = inject(DocKindRegistry);
  protected readonly statusItems = inject(StatusItemsService).items;
  private readonly keys = inject(KeybindingService);
  private readonly settingsTab = inject(SettingsTabService);

  constructor() {
    // req-871: one ring per API key that has a month budget.
    inject(BudgetRingsService).start();
  }

  /**
   * The download shown where it is always in view (req-420): "Update 42 %" with a small ring while
   * it runs, "Restart to update" once it is done, nothing otherwise.
   */
  protected readonly updateItem = computed<
    | { readonly kind: 'progress'; readonly percent: number; readonly version: string; readonly tip: MessageKey }
    | { readonly kind: 'restart'; readonly version: string; readonly tip: MessageKey }
    | null
  >(() => {
    const status = this.update.status();
    if (status === null) {
      return null;
    }
    const version = status.availableVersion ?? status.currentVersion;
    const own = status.channel === 'own'; // named as it is called, and only copied
    if (status.phase === 'downloading') {
      return own ? null : { kind: 'progress', percent: status.progressPercent ?? 0, version, tip: 'status.update.progress_tip' };
    }
    return status.phase === 'downloaded' ? { kind: 'restart', version, tip: own ? 'status.update.restart_tip_own' : 'status.update.restart_tip' } : null;
  });

  protected onUpdateClick(kind: 'progress' | 'restart'): void {
    if (kind === 'progress') {
      this.settingsTab.open('updates');
    } else {
      this.update.install();
    }
  }

  /** The usage ring's drawing (SDK 1.119): the board's 14 px ring. */
  protected ringShape(ring: { readonly percent: number | null }): RingShape {
    return ringShapeOf(14, ring.percent);
  }

  /** The pips of an item (SDK 1.148): one flag per pip, filled while in use; at most 12. */
  protected pipsOf(pips: { readonly used: number; readonly total: number }): readonly boolean[] {
    const total = Math.max(0, Math.min(12, Math.floor(pips.total)));
    return Array.from({ length: total }, (_, index) => index < pips.used);
  }

  protected runItem(commandId: string | undefined): void {
    if (commandId !== undefined) {
      this.keys.run(commandId);
    }
  }

  /** `"<W> × <H> · <zoom>%"` for the active image tab; `…` before it loads. */
  protected readonly imageInfo = computed(() => {
    const v = this.editor.imageViewport();
    if (!v) {
      return '…';
    }
    const dims = v.naturalWidth && v.naturalHeight ? `${v.naturalWidth} × ${v.naturalHeight}` : '…';
    return `${dims} · ${Math.round(v.scale * 100)}%`;
  });

  /**
   * The active tab's status line when its kind is a registered doc kind
   * (the browser's URL, ADR-0044 -- was the hardcoded
   * `kind === 'browser'` branch); null for the base kinds, which fall
   * through to the word/char count.
   */
  protected readonly docKindStatus = computed<string | null>(() => {
    const doc = this.editor.docFor(this.editor.activePath());
    if (doc === null || doc.kind === 'text' || doc.kind === 'image' || doc.kind === 'pdf') {
      return null;
    }
    return this.docKinds.statusTextFor(doc.kind, doc.path);
  });
}
