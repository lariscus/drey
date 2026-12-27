import { refuseTaken } from '../../../shared/taken-id';
import { Injectable, inject, signal } from '@angular/core';
import type { PluginDocKindContrib, Unsubscribe } from '../../../shared/plugin-api/renderer';
import { LogService } from '../services/log.service';
import { UnsavedTabsService } from '../services/unsaved-tabs.service';

export type DocTabSign = NonNullable<ReturnType<NonNullable<PluginDocKindContrib['tabSign']>>>;

/**
 * The doc-kind seam (ADR-0044): every open tab that is neither a
 * text buffer nor an image viewer resolves through this registry — every
 * kind is plugin-contributed (the browser since stage 8B, the sample
 * clock, …). The pane body (`PaneLeaf`), the tab strip's favicon and the
 * status-bar line all read the contribution instead of switching on a
 * hardcoded kind.
 *
 * The map is a signal so consumers' `computed`s re-run when a kind (un-)
 * registers. `favicon`/`statusText` calls are guarded: a throwing plugin
 * callback must not break the tab strip or the status bar.
 */
@Injectable({ providedIn: 'root' })
export class DocKindRegistry {
  private readonly log = inject(LogService);
  private readonly unsavedTabs = inject(UnsavedTabsService);

  private readonly contribs = signal<ReadonlyMap<string, PluginDocKindContrib>>(new Map());

  /**
   * Bumped on (un)registration — and, from `PluginHostService`, whenever a
   * document/visibility event lands. Plugin kinds answer `favicon`/
   * `statusText` from plain plugin state (nothing the shell could track),
   * so the tab strip / status bar re-read them on this tick (the widget
   * `statusTick` pattern).
   */
  private readonly revision = signal(0);
  bump(): void {
    this.revision.update((v) => v + 1);
  }

  register(contrib: PluginDocKindContrib): Unsubscribe {
    if (this.contribs().has(contrib.kind)) {
      return refuseTaken((message) => this.log.record('warn', message), 'document kind', contrib.kind); // i18n-ignore: a log line's noun
    }
    this.contribs.update((map) => new Map(map).set(contrib.kind, contrib));
    this.revision.update((v) => v + 1);
    const dropFlush = contrib.flush === undefined ? undefined : this.unsavedTabs.register(async () => contrib.flush!());
    return () => {
      dropFlush?.();
      this.contribs.update((map) => {
        const next = new Map(map);
        if (next.get(contrib.kind) === contrib) {
          next.delete(contrib.kind);
        }
        return next;
      });
      this.revision.update((v) => v + 1);
    };
  }

  /** Every kind writes what waits of this file; whether the file then holds all of it. */
  async settle(file: { readonly vaultId: string; readonly path: string }): Promise<boolean> {
    const said = [...this.contribs().values()].map(async (contrib) => (await contrib.settle?.(file)) ?? true);
    return (await Promise.allSettled(said)).every((one) => one.status === 'fulfilled' && one.value);
  }

  /** The kinds registered now, in the order they came (req-746: what a proposed view may name). */
  kinds(): readonly string[] {
    return [...this.contribs().keys()];
  }

  get(kind: string): PluginDocKindContrib | undefined {
    this.revision(); // tracked: consumers re-run when kinds (un)register or plugin state ticks
    return this.contribs().get(kind);
  }

  /**
   * The tab strip's fallback glyph for one doc: a base kind may name it per doc (req-853: a panel's tab carries
   * that panel's glyph, through a base-only `glyph(path)` beside the contribution); otherwise the kind's `icon`.
   */
  glyphFor(kind: string, path: string): string | null {
    const contrib = this.get(kind) as (PluginDocKindContrib & { glyph?: (path: string) => string | null }) | undefined;
    if (contrib === undefined) {
      return null;
    }
    try {
      return contrib.glyph?.(path) ?? contrib.icon ?? null;
    } catch (error) {
      this.log.record('error', `doc kind "${kind}" glyph failed: ${String(error)}`);
      return contrib.icon ?? null;
    }
  }

  /** The sign one tab carries instead of its favicon (SDK 1.246); null when it has none or the call fails. */
  signFor(kind: string, path: string): DocTabSign | null {
    try {
      return this.get(kind)?.tabSign?.(path) ?? null;
    } catch (error) {
      this.log.record('error', `doc kind "${kind}" tab sign failed: ${String(error)}`);
      return null;
    }
  }

  /** Guarded tab-strip favicon; null when the kind has none or the call fails. */
  faviconFor(kind: string, path: string): string | null {
    const favicon = this.get(kind)?.favicon;
    if (favicon === undefined) {
      return null;
    }
    try {
      return favicon(path) ?? null;
    } catch (error) {
      this.log.record('error', `doc kind "${kind}" favicon failed: ${String(error)}`);
      return null;
    }
  }

  /** Guarded status-bar text; null when the kind has none or the call fails. */
  statusTextFor(kind: string, path: string): string | null {
    const statusText = this.get(kind)?.statusText;
    if (statusText === undefined) {
      return null;
    }
    try {
      return statusText(path) ?? null;
    } catch (error) {
      this.log.record('error', `doc kind "${kind}" statusText failed: ${String(error)}`);
      return null;
    }
  }
}
