import type { DreyPluginApi, ViewHandle } from '../../../shared/plugin-api/renderer';
import type { Taken } from '../shared/messages';
import type { Requests } from './requests';
import { ArchitectureView } from './view';

export const SHOW_KEY = 'show';
const VIEW = 'architecture';
/** So many places of a text that keeps no form are named; the first ones often bring the others about. */
const FAULTS_NAMED = 4;

/**
 * Whether the plugin is awake. Asleep it has no view, no icon and asks its main side for nothing. It is awake while its
 * setting is on, and while a change is shown that another plugin handed over.
 */
export class Waking {
  private view: ArchitectureView | null = null;
  private handle: ViewHandle | null = null;
  private isSwitchedOn = false;
  private hasChange = false;

  constructor(
    private readonly api: DreyPluginApi,
    private readonly requests: Requests,
  ) {
    api.ui.onActiveViewChange(() => this.isActive() && this.view?.open());
  }

  async start(): Promise<void> {
    this.switchTo((await this.api.settings.get<boolean>(SHOW_KEY)) === true);
  }

  switchTo(isOn: boolean): void {
    this.isSwitchedOn = isOn;
    this.settle();
  }

  /** Shows a change; answers null, or a sentence that says why not. */
  async show(payload: unknown): Promise<string | null> {
    const { text, root, vaultId, path } = (typeof payload === 'object' && payload !== null ? payload : {}) as { readonly text?: unknown; readonly root?: unknown; readonly vaultId?: unknown; readonly path?: unknown };
    const taken = await this.requests.take({ text, root, vaultId });
    if ('refused' in taken) {
      return this.refusal(taken);
    }
    this.hasChange = true;
    this.settle();
    const folder = taken.project.folders.find((one) => one.vaultId === vaultId);
    const file = typeof path !== 'string' || folder === undefined ? null : folder.path === '' ? path : `${folder.path}/${path}`;
    await this.view!.showChange(taken.project, String(text), file);
    this.api.ui.switchView(VIEW);
    return null;
  }

  private refusal({ refused, faults = [] }: Extract<Taken, { readonly refused: unknown }>): string {
    const { t } = this.api.i18n;
    const more = faults.length - FAULTS_NAMED;
    return [t(`architecture.take.${refused}`), ...faults.slice(0, FAULTS_NAMED).map((one) => t('architecture.take.fault', { ...one })), ...(more > 0 ? [t('architecture.take.faults_more', { n: more })] : [])].join('\n');
  }

  private isActive(): boolean {
    return this.view !== null && this.api.ui.activeViewId() === VIEW;
  }

  private settle(): void {
    if (this.isSwitchedOn || this.hasChange) {
      this.wake();
    } else if (this.view !== null) {
      this.handle?.dispose();
      this.view.dispose();
      [this.view, this.handle] = [null, null];
      void this.requests.sleep();
    }
  }

  private wake(): void {
    if (this.view !== null) {
      return;
    }
    const view = new ArchitectureView(this.api, this.requests, () => {
      this.hasChange = false;
      this.settle();
    });
    this.view = view;
    this.handle = this.api.ui.registerView({
      id: VIEW,
      label: this.api.i18n.t('architecture.title'),
      icon: 'shapes',
      order: 60,
      mount: (host, size) => {
        host.append(view.element);
        view.resize(size);
        view.open();
        return { resize: (now) => view.resize(now), dispose: () => view.element.remove() };
      },
    });
  }
}
