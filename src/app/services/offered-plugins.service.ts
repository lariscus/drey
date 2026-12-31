import { Injectable, signal } from '@angular/core';
import type { OfferedPluginsView } from '../../../shared/ipc-api';

/** The publisher's own plugins as the main process knows them (ADR-0233). The window only shows them and names one by its id. */
@Injectable({ providedIn: 'root' })
export class OfferedPluginsService {
  readonly view = signal<OfferedPluginsView>({ plugins: [], run: null, failed: null });

  constructor() {
    window.dreyApi?.onOfferedPluginsChanged?.((view) => this.view.set(view));
    void this.refresh();
  }

  /** What main knows now, without a look at the list. */
  async refresh(): Promise<void> {
    const view = await window.dreyApi?.getOfferedPlugins?.();
    if (view !== undefined) {
      this.view.set(view);
    }
  }

  look(): void {
    void window.dreyApi?.lookForOfferedPlugins?.();
  }

  install(id: string): void {
    void window.dreyApi.installOfferedPlugin(id);
  }

  cancel(): void {
    void window.dreyApi.cancelOfferedPlugin();
  }
}
