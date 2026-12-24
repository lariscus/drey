import type { RunningServicePart, ServicePart } from '../../../shared/plugin-api/service-part';
import type { ServiceMenuEntry, ServicePartView } from '../../../shared/plugin-api/service-view';
import { withinLimit, type PartCalls } from './part-calls';
import { checkedView } from './part-view-parser';

/** How long a part whose answer hangs is left alone before it is asked again. */
const AGAIN_MS = 60_000;

/** A part that runs. */
export interface StartedPart {
  readonly part: ServicePart;
  readonly running: RunningServicePart;
}

/** A question to a part that has no answer yet. */
interface Flight {
  readonly since: number;
  readonly answer: Promise<void>;
  /** It took longer than its limit. */
  late: boolean;
}

/** What the parts show, checked. Who asks while a part is slow or fails gets what it showed last, and never waits for one that hangs. */
export class PartViews {
  private readonly last = new Map<string, ServicePartView>();
  private readonly flights = new Map<string, Flight>();
  /** What was left out of a part's view: each is said once. */
  private readonly said = new Set<string>();

  constructor(
    private readonly calls: PartCalls,
    private readonly log: (message: string, level: 'warn' | 'error') => void,
  ) {}

  /** Undefined for a part that shows nothing. */
  async of(one: StartedPart): Promise<ServicePartView | undefined> {
    const { id } = one.part;
    const flight = this.flightOf(one);
    if (flight !== null) {
      const ms = this.calls.limits.view;
      const failure = await withinLimit(flight.answer, ms, () => {
        flight.late = true;
        return `no answer within ${ms / 1000} s`;
      }).then(() => null, (error: unknown) => error);
      this.calls.look(id, 'view', () => {
        if (failure !== null) {
          throw failure;
        }
      }, () => undefined);
    }
    return this.last.get(id);
  }

  /** The question on its way, or a new one; null while the part hangs. */
  private flightOf(one: StartedPart): Flight | null {
    const { id } = one.part;
    const open = this.flights.get(id);
    if (open !== undefined && (!open.late || Date.now() - open.since < AGAIN_MS)) {
      return open.late ? null : open;
    }
    const flight: Flight = { since: Date.now(), late: false, answer: this.ask(one, () => this.flights.get(id) === flight) };
    this.flights.set(id, flight);
    void flight.answer.catch(() => undefined).then(() => this.flights.get(id) === flight && this.flights.delete(id));
    return flight;
  }

  /** An answer that comes after the part was asked anew no longer counts. */
  private async ask({ part, running }: StartedPart, counts: () => boolean): Promise<void> {
    const raw: unknown = await (async () => running.view?.())();
    if (!counts()) {
      return;
    }
    if (raw === undefined) {
      this.last.delete(part.id);
      return;
    }
    const { view, problems } = checkedView(raw, part.componentNames);
    this.last.set(part.id, view);
    const fresh = problems.filter((problem) => !this.said.has(`${part.id} ${problem}`));
    if (fresh.length > 0) {
      fresh.forEach((problem) => this.said.add(`${part.id} ${problem}`));
      this.log(`${part.id}: what it shows was left out or cut at ${fresh.join(', ')}`, 'warn');
    }
  }

  /**
   * Why the owner's choice is not taken to the part, or null: it must be in the menu, and confirmed where it asks. Whether it
   * is possible now the part says: what it showed may be behind, or a count it could not take in time.
   */
  async refusal(one: StartedPart, chosen: string, confirmed: boolean): Promise<string | null> {
    const entry = entryOf((await this.of(one))?.menu ?? [], chosen);
    if (entry === undefined) {
      return 'its menu has no such entry';
    }
    return entry.confirm !== undefined && !confirmed ? `"${entry.label}" was not confirmed` : null;
  }
}

/** The entry a choice belongs to: itself, or the one whose submenu holds it. */
function entryOf(menu: readonly ServiceMenuEntry[], chosen: string): ServiceMenuEntry | undefined {
  return menu.find(({ id, choices }) => (choices === undefined ? id === chosen : choices.some((choice) => choice.id === chosen)));
}
