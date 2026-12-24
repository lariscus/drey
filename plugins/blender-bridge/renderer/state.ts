// i18n: catalog
/**
 * What both panels and the conversation target share: the connection's
 * status, the newest picture and the scene's properties, fed by the plugin's
 * events and by the panels' own refreshes.
 */
import type { PictureView, PropsView, StatusView } from '../shared/ipc';
import type { Bridge } from './dom';

type Listener = () => void;

export class BridgeState {
  status: StatusView | null = null;
  picture: PictureView | null = null;
  props: PropsView | null = null;
  private readonly statusListeners = new Set<Listener>();
  private readonly pictureListeners = new Set<Listener>();
  private readonly propsListeners = new Set<Listener>();
  private readonly offs: (() => void)[] = [];

  constructor(private readonly bridge: Bridge) {}

  start(): void {
    this.offs.push(
      this.bridge.on('status', (status) => this.setStatus(status)),
      this.bridge.on('picture', (picture) => this.setPicture(picture)),
    );
  }

  dispose(): void {
    this.offs.splice(0).forEach((off) => off());
  }

  get connected(): boolean {
    return this.status?.state === 'connected';
  }

  onStatus(listener: Listener): () => void {
    return subscribe(this.statusListeners, listener);
  }

  onPicture(listener: Listener): () => void {
    return subscribe(this.pictureListeners, listener);
  }

  onProps(listener: Listener): () => void {
    return subscribe(this.propsListeners, listener);
  }

  setStatus(status: StatusView): void {
    const wasConnected = this.connected;
    this.status = status;
    this.statusListeners.forEach((l) => l());
    if (this.connected && !wasConnected) {
      void this.refreshProps().catch(() => undefined);
    }
  }

  setPicture(picture: PictureView | null): void {
    this.picture = picture;
    this.pictureListeners.forEach((l) => l());
  }

  setProps(props: PropsView): void {
    this.props = props;
    this.propsListeners.forEach((l) => l());
  }

  async refreshStatus(): Promise<StatusView> {
    const status = await this.bridge.call('status');
    this.setStatus(status);
    return status;
  }

  async refreshPicture(): Promise<void> {
    this.setPicture(await this.bridge.call('picture'));
  }

  async look(): Promise<void> {
    this.setPicture(await this.bridge.call('look', {}));
  }

  async refreshProps(): Promise<void> {
    this.setProps(await this.bridge.call('props', {}));
  }

  async setScene(scene: string): Promise<void> {
    this.setProps(await this.bridge.call('setScene', { scene }));
  }

  async setProp(name: string, value: boolean | number | string): Promise<void> {
    this.setProps(await this.bridge.call('setProp', { name, value, scene: this.props?.scene ?? null }));
  }

  async proofRender(): Promise<void> {
    this.setPicture(await this.bridge.call('proofRender'));
  }
}

function subscribe(set: Set<Listener>, listener: Listener): () => void {
  set.add(listener);
  return () => set.delete(listener);
}
