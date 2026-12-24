import type { RunningServicePart, ServiceComponentRow, ServicePart, ServicePartContext } from '../../../shared/plugin-api/service-part';
import { withinLimit, type PartCalls } from './part-calls';

/** A part the service runs without, and why. */
export interface FailedPart {
  readonly id: string;
  readonly reason: string;
}

/** A failed part as its row: named by its id. */
export const failedRow = ({ id, reason }: FailedPart): Record<string, ServiceComponentRow> => ({ [id]: { state: 'failed', detail: reason } });

/** Starts one part within the limit. */
export class PartStart {
  constructor(private readonly calls: PartCalls) {}

  /** The running part; rejects with the reason, also when the limit is over. */
  async start(part: ServicePart, contextOf: (part: ServicePart) => Promise<ServicePartContext>): Promise<RunningServicePart> {
    const ms = this.calls.limits.start;
    let late = false;
    const starting = (async () => part.start(await contextOf(part)))();
    void starting.then(
      (running) => (late ? this.letGo(part.id, running) : undefined),
      () => undefined,
    );
    return withinLimit(starting, ms, () => {
      late = true;
      return `it did not start within ${ms / 1000} s`;
    });
  }

  /** A part that came up too late is not used: its work is left to the next start, never ended. */
  private async letGo(id: string, running: RunningServicePart): Promise<void> {
    await this.calls.ask(id, 'handOver', () => running.handOver('restart'));
    await this.calls.ask(id, 'stop', () => running.stop());
  }
}
