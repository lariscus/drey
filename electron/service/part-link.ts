import type { HandoverReason, ServiceLink, ServiceStanding, ServiceView } from '../../shared/plugin-api';
import type { ServiceConnection } from './service-connection';

/** What a link asks of Drey's side of the service. */
export interface LinkHost {
  readonly home: string;
  start(id: string): Promise<'ready' | 'nothing'>;
  live(): Promise<ServiceView | null>;
  adoptable(id: string, service: ServiceView): Promise<boolean>;
  adopted(service: ServiceView): void;
  handOver(reason: HandoverReason, why: string): Promise<boolean>;
  lost(): void;
  takePreferences(values: Readonly<Record<string, unknown>>): Promise<boolean>;
}

/** A plugin's hold on the service (`ctx.service`). After the plugin's end it starts nothing any more. */
export class PartLink implements ServiceLink {
  private over = false;

  constructor(
    private readonly id: string,
    private readonly host: LinkHost,
    private readonly connection: ServiceConnection,
  ) {}

  get home(): string {
    return this.host.home;
  }

  get standing(): ServiceStanding {
    return this.connection.standing;
  }

  onChanged(listener: () => void): () => void {
    return this.connection.onChanged(listener);
  }

  start(): Promise<'ready' | 'nothing'> {
    return this.over ? Promise.reject(new Error('the plugin has ended')) : this.host.start(this.id);
  }

  live(): Promise<ServiceView | null> {
    return this.host.live();
  }

  adoptable(service: ServiceView): Promise<boolean> {
    return this.host.adoptable(this.id, service);
  }

  adopted(service: ServiceView): void {
    if (!this.over) {
      this.connection.adopted();
      this.host.adopted(service);
    }
  }

  handOver(reason: HandoverReason, why: string): Promise<boolean> {
    return this.host.handOver(reason, why);
  }

  settled(): Promise<void> {
    return this.connection.settled();
  }

  lost(): void {
    if (!this.over) {
      this.host.lost();
    }
  }

  takePreferences(values: Readonly<Record<string, unknown>>): Promise<boolean> {
    return this.host.takePreferences(values);
  }

  end(): void {
    this.over = true;
    this.connection.close();
  }
}
