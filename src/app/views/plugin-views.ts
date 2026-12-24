import { Injectable, computed, signal } from '@angular/core';
import type { ViewSpaceMount, ViewSpaceSize } from '../../../shared/plugin-api/renderer';
import type { IconName } from '../icons/icon';
import type { FileOpener, TabOpener } from './view-layout';

/** What a whole-space view hands the host to draw it (SDK 1.124, `WholeSpaceViewSpec.mount`). */
export type ViewSpaceMounter = (el: HTMLElement, size: ViewSpaceSize) => ViewSpaceMount | (() => void) | void;

/**
 * One plugin view (SDK 1.124, req-745), as the host keeps it: on the frame --
 * `layout`, the description the resolver validates when the view is laid out
 * -- or in the whole space -- `mount`.
 */
export interface PluginViewEntry {
  readonly id: string;
  readonly pluginId: string;
  readonly label: string;
  /** The view's icon when the host's set has it, else `kanban` (req-741). */
  readonly icon: IconName;
  readonly order?: number;
  readonly seq: number;
  readonly place:
    | { readonly kind: 'frame'; readonly layout: unknown; readonly opener: TabOpener; readonly files: FileOpener }
    | { readonly kind: 'space'; readonly mount: ViewSpaceMounter };
}

/**
 * The plugin views registered now (SDK 1.124, req-745): a plain store, in
 * their order -- lower `order` first, then by registration. `ViewService`
 * lists them as views; the whole-space host draws those of the whole space;
 * the plugin host (`plugin-view-host.service.ts`) registers and removes them,
 * with their tabs and switchers.
 */
@Injectable({ providedIn: 'root' })
export class PluginViewRegistry {
  private seq = 0;
  private readonly entries = signal<readonly PluginViewEntry[]>([]);
  readonly views = computed<readonly PluginViewEntry[]>(() =>
    [...this.entries()].sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER) || a.seq - b.seq),
  );

  /** Adds a view; the caller has made sure the id is free. Returns what removes it again. */
  add(entry: Omit<PluginViewEntry, 'seq'>): () => void {
    const added: PluginViewEntry = { ...entry, seq: this.seq++ };
    this.entries.update((list) => [...list, added]);
    return () => this.entries.update((list) => list.filter((e) => e !== added));
  }

  get(id: string): PluginViewEntry | undefined {
    return this.entries().find((e) => e.id === id);
  }
}
