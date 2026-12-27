import { computed, inject, Injectable, signal } from '@angular/core';
import type { NewPluginLook, NewPluginProgress } from '../../../shared/ipc-api';
import { ipcErrorMessage } from '../../../shared/ipc-error';
import { WorkspaceService } from './workspace.service';

/** *New plugin…*: what the name would become, and the project while it is made (ADR-0197). */
@Injectable({ providedIn: 'root' })
export class NewPluginService {
  private readonly ws = inject(WorkspaceService);

  readonly open = signal(false);
  readonly name = signal('');
  /** The folder the workspace folder is made in; null: the one for new workspaces. */
  readonly parent = signal<string | null>(null);
  /** The answer for the name as it stands; null until it is in. */
  readonly look = signal<NewPluginLook | null>(null);
  readonly progress = signal<NewPluginProgress | null>(null);
  readonly stopping = signal(false);
  readonly error = signal<string | null>(null);
  readonly making = computed(() => this.progress() !== null);
  readonly canCreate = computed(() => !this.making() && this.name().trim() !== '' && this.look()?.problem === null);

  private asked = 0;

  /** Asks main about the name and the folder as they stand; an answer that a later question overtook is dropped. Without one the dialog says why. */
  async refresh(): Promise<void> {
    const mine = ++this.asked;
    try {
      const look = await window.dreyApi.lookAtNewPlugin(this.name(), this.parent());
      if (mine === this.asked) {
        this.look.set(look);
      }
    } catch (error) {
      if (mine === this.asked) {
        this.error.set(ipcErrorMessage(error));
      }
    }
  }

  setName(name: string): void {
    this.name.set(name);
    this.outdated();
  }

  setParent(parent: string): void {
    this.parent.set(parent);
    this.outdated();
  }

  /** Makes the project and opens its workspace. */
  async create(): Promise<void> {
    if (!this.canCreate()) {
      return;
    }
    this.error.set(null);
    this.progress.set({ loaded: 0, total: this.look()!.download });
    const off = window.dreyApi.onNewPluginProgress((progress) => this.progress.set(progress));
    try {
      const result = await window.dreyApi.createPlugin(this.name(), this.parent());
      if (result.status === 'made') {
        const stopped = this.stopping(); // pressed when the answer was on its way
        this.close();
        if (!stopped) {
          await this.ws.switchTo(result.workspaceId, true);
        }
      } else if (result.status === 'stopped') {
        this.close();
      } else {
        this.error.set(result.message);
        await this.refresh();
      }
    } catch (error) {
      this.error.set(ipcErrorMessage(error));
    } finally {
      off();
      this.progress.set(null);
      this.stopping.set(false);
    }
  }

  /** Cancel: ends what runs, and closes the dialog once nothing of it is left. */
  async cancel(): Promise<void> {
    if (!this.making()) {
      this.close();
    } else if (!this.stopping()) {
      this.stopping.set(true);
      await window.dreyApi.stopNewPlugin();
    }
  }

  private outdated(): void {
    this.asked++;
    this.look.set(null);
    this.error.set(null);
  }

  private close(): void {
    this.open.set(false);
    this.name.set('');
    this.parent.set(null);
    this.outdated();
  }
}
