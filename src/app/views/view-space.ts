import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, effect, inject, untracked } from '@angular/core';
import type { ViewSpaceMount, ViewSpaceSize } from '../../../shared/plugin-api/renderer';
import { LogService } from '../services/log.service';
import { PluginViewRegistry, type PluginViewEntry } from './plugin-views';
import { ViewService } from './view.service';

/** One whole-space view the host has mounted: the element it handed the plugin, and what the plugin handed back. */
interface Mounted {
  readonly entry: PluginViewEntry;
  readonly el: HTMLElement;
  readonly mount: ViewSpaceMount;
}

/**
 * The whole space (SDK 1.124, req-745):
 * everything between the rail and the window's right edge, under the title
 * bar, above the status bar -- shown while a plugin view in the whole space
 * is open, the docks and the document area hidden behind it.
 *
 * A view is mounted the first time it shows, into an element of its own, with
 * the size this host measures; it stays mounted, hidden, while another view
 * shows, and hears every new size while it shows. It is disposed with its
 * view (the handle's `dispose`, the plugin switched off) and with the shell.
 */
@Component({
  selector: 'app-view-space',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  styleUrl: './view-space.css',
  encapsulation: ViewEncapsulation.None,
})
export class ViewSpace {
  private readonly views = inject(ViewService);
  private readonly registry = inject(PluginViewRegistry);
  private readonly log = inject(LogService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly mounted = new Map<string, Mounted>();
  private showing: string | null = null;

  constructor() {
    this.host.hidden = true;
    effect(() => {
      const active = this.views.activeId();
      const entries = this.registry.views();
      untracked(() => this.sync(active, entries));
    });
    const destroy = inject(DestroyRef);
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => this.remeasure());
      observer.observe(this.host);
      destroy.onDestroy(() => observer.disconnect());
    }
    destroy.onDestroy(() => {
      for (const id of [...this.mounted.keys()]) {
        this.unmount(id);
      }
    });
  }

  /** Tells the view that shows the size the host has now: the ResizeObserver's step, and a spec's. */
  remeasure(): void {
    const shown = this.showing === null ? undefined : this.mounted.get(this.showing);
    if (shown !== undefined) {
      this.call(shown.entry, () => shown.mount.resize?.(this.size()));
    }
  }

  private sync(active: string, entries: readonly PluginViewEntry[]): void {
    // A view that left the registry is disposed, whether it shows or not.
    for (const [id, mounted] of [...this.mounted]) {
      if (!entries.includes(mounted.entry)) {
        this.unmount(id);
      }
    }
    const entry = entries.find((e) => e.id === active && e.place.kind === 'space');
    this.host.hidden = entry === undefined;
    this.showing = entry?.id ?? null;
    for (const [id, mounted] of this.mounted) {
      mounted.el.hidden = id !== this.showing;
    }
    if (entry !== undefined && !this.mounted.has(entry.id)) {
      this.mountView(entry);
    } else {
      this.remeasure();
    }
  }

  private mountView(entry: PluginViewEntry): void {
    if (entry.place.kind !== 'space') {
      return;
    }
    const el = document.createElement('div');
    el.className = 'view-space-body';
    el.dataset['view'] = entry.id;
    this.host.appendChild(el);
    const mounter = entry.place.mount;
    let handed: ReturnType<typeof mounter> = undefined;
    this.call(entry, () => {
      handed = mounter(el, this.size());
    });
    this.mounted.set(entry.id, { entry, el, mount: asMount(handed) });
  }

  private unmount(id: string): void {
    const mounted = this.mounted.get(id);
    if (mounted === undefined) {
      return;
    }
    this.mounted.delete(id);
    this.call(mounted.entry, () => mounted.mount.dispose());
    mounted.el.remove();
    if (this.showing === id) {
      this.showing = null;
    }
  }

  private size(): ViewSpaceSize {
    return { width: this.host.clientWidth, height: this.host.clientHeight };
  }

  /** A plugin's code that throws costs a log line, never the shell. */
  private call(entry: PluginViewEntry, run: () => void): void {
    try {
      run();
    } catch (error) {
      this.log.record('error', `view "${entry.id}" of plugin "${entry.pluginId}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

function asMount(handed: ViewSpaceMount | (() => void) | void): ViewSpaceMount {
  if (typeof handed === 'function') {
    return { dispose: handed };
  }
  if (handed !== undefined && handed !== null && typeof handed.dispose === 'function') {
    return handed;
  }
  return { dispose: () => undefined };
}
