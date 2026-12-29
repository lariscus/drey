import type { PluginDescriptorForRenderer } from '../../../shared/plugin-api/renderer';
import { PIA_PLUGIN } from '../../../shared/pia-switch';
import { CONVERSATION_HOST_ID } from './builtin-conversation-host';

/** What the window does when Pia is switched; `PluginHostService` has the parts. */
export interface PiaSwitchPorts {
  readonly runs: (id: string) => boolean;
  /** Every plugin as main has it, once main has followed the switch. */
  readonly listed: () => Promise<readonly PluginDescriptorForRenderer[]>;
  readonly start: (descriptor: PluginDescriptorForRenderer) => Promise<void>;
  readonly startPanel: () => Promise<void>;
  readonly end: (id: string) => Promise<void>;
  readonly failed: (error: unknown) => void;
}

/**
 * Pia's window part and the panel follow her switch at once (ADR-0219): off, both leave with all they registered; on,
 * they come back. One switch comes after the other, and the last one counts.
 */
export class PiaSwitch {
  private last: Promise<void> = Promise.resolve();
  private wanted = true;

  constructor(private readonly ports: PiaSwitchPorts) {}

  follow(on: boolean): void {
    this.wanted = on;
    this.last = this.last.then(() => this.settle()).catch(this.ports.failed);
  }

  settled(): Promise<void> {
    return this.last;
  }

  private async settle(): Promise<void> {
    if (!this.wanted) {
      // The panel first: it draws what her part answers.
      await this.ports.end(CONVERSATION_HOST_ID);
      await this.ports.end(PIA_PLUGIN);
      await this.ports.listed();
      return;
    }
    const pia = this.ports.runs(PIA_PLUGIN) ? undefined : (await this.ports.listed()).find(({ id }) => id === PIA_PLUGIN);
    if (pia?.status === 'active') {
      await this.ports.start(pia);
    }
    if (!this.ports.runs(CONVERSATION_HOST_ID)) {
      await this.ports.startPanel();
    }
  }
}
