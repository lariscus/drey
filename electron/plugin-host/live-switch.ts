/**
 * The one plugin whose switch holds at once, off and on, in main and in the window: Pia (ADR-0219). Every other plugin
 * waits for the next start. One switch comes after the other, and who asks for plugins waits for it.
 */
import { piaOn, PIA_PLUGIN } from '../../shared/pia-switch';
import type { AppConfig } from '../../shared/app-config';

export interface LiveSwitchPorts {
  /** The settings as they are saved now. */
  readonly config: () => Pick<AppConfig, 'plugins'>;
  /** Whether her main part runs; null: nothing can be switched (she is missing, or failed). */
  readonly runs: (id: string) => boolean | null;
  readonly turnOn: (id: string) => Promise<void>;
  readonly turnOff: (id: string) => Promise<void>;
  readonly failed: (error: unknown) => void;
}

export class LiveSwitch {
  private last: Promise<void> = Promise.resolve();

  constructor(private readonly ports: LiveSwitchPorts) {}

  /** The settings were saved, or the plugins have started: she follows. */
  look(): void {
    this.last = this.last.then(() => this.settle()).catch(this.ports.failed);
  }

  /** Resolves once she is as her switch says. */
  settled(): Promise<void> {
    return this.last;
  }

  private async settle(): Promise<void> {
    const runs = this.ports.runs(PIA_PLUGIN);
    const wanted = piaOn(this.ports.config());
    if (runs !== null && runs !== wanted) {
      await (wanted ? this.ports.turnOn(PIA_PLUGIN) : this.ports.turnOff(PIA_PLUGIN));
    }
  }
}
