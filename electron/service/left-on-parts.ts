// i18n: catalog
import type { ServicePartStanding } from '../../packages/drey-service/src/service-status';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import type { AskOptions } from '../../shared/plugin-api';
import type { MessageKey } from '../../shared/i18n';
import type { PluginInService } from '../../shared/ipc/plugins';
import { HANDOVER_CALL_MS, callService, readService } from './service-calls';
import type { PluginOfPart } from './plugin-of-part';
import type { ServiceHome } from './service-home';
import type { Log } from './service-types';

const LOOK_MS = 5_000;
/** A session that has not ended, by its `ServiceSession.state`. */
const LIVE: readonly unknown[] = ['starting', 'running', 'stopping'];

export interface LeftOnPartsDeps {
  readonly home: ServiceHome;
  /** Whether this Drey brings the part itself. */
  readonly has: (id: string) => boolean;
  /** Whether the service counts this Drey among those connected. */
  readonly counted: () => boolean;
  /** Runs it between two starts of the service, so that no handover crosses it. */
  readonly inTurn: <T>(step: () => Promise<T>) => Promise<T>;
  readonly closed: () => boolean;
  readonly log: Log;
}

/** What this Drey knows once its plugins have had their turn. */
export interface PluginsNow {
  /** None of those that are switched on failed. */
  readonly pluginsUp: () => boolean;
  readonly pluginOf: (entry: string) => PluginOfPart;
  readonly ask: (options: AskOptions) => Promise<number>;
  readonly t: (key: MessageKey, params?: Record<string, string | number>) => string;
}

/** `unknown`: an older service does not say where the part comes from. */
type Whose = Exclude<PluginOfPart, { readonly kind: 'on' | 'foreign' }> | { readonly kind: 'unknown' };

/** A part of the running service whose plugin is switched off or removed here. */
interface LeftOn {
  readonly service: ServiceLock;
  readonly id: string;
  readonly whose: Whose;
  /** Another Drey is connected: it may use the part. */
  readonly used: boolean;
  /** Its sessions; null when they could not be counted. */
  readonly sessions: number | null;
  readonly holds: boolean;
}

interface StatusReply {
  readonly dreyClients?: number;
  readonly sleep?: { readonly sleep?: boolean };
  readonly parts?: readonly ServicePartStanding[];
}

const [END, CANCEL] = [0, 1];

/**
 * A plugin that is switched off or removed stops working in Drey Service too: at the start of Drey its part ends, and with
 * the last part the service. What works or waits is never ended without the owner's yes, and nothing ends while another
 * Drey is connected (ADR-0145).
 */
export class LeftOnParts {
  private now: PluginsNow | null = null;
  /** The parts the owner kept when he was asked. */
  private readonly kept = new Set<string>();

  constructor(private readonly deps: LeftOnPartsDeps) {}

  /** Ends what is left on. False when some of it stays in the service. */
  async end(now: PluginsNow, waitMs: number): Promise<boolean> {
    this.now = now;
    const service = await this.deps.home.standing(waitMs);
    const parts = service === null ? [] : await this.leftOnIn(service);
    if (parts === null) {
      this.deps.log('Drey Service did not say what it runs: a part of a plugin that is switched off may go on', 'warn');
      return false;
    }
    let clear = true;
    for (const { id } of parts) {
      clear = (await this.endOne(id, now)) && clear;
    }
    return clear;
  }

  /** The plugins that are switched off and still run in the service, and why. */
  async list(): Promise<readonly PluginInService[]> {
    const service = this.now === null ? null : await this.deps.home.live();
    const parts = service === null ? [] : ((await this.leftOnIn(service)) ?? []);
    return parts.flatMap(({ id, whose, used }) => (whose.kind === 'off' ? [{ pluginId: whose.id, state: used ? 'used' : this.kept.has(id) ? 'kept' : 'left' } as const] : []));
  }

  private async endOne(id: string, now: PluginsNow): Promise<boolean> {
    for (let agreed = false; ; agreed = true) {
      const outcome = await this.deps.inTurn(() => this.tryEnd(id, agreed));
      if (typeof outcome === 'boolean') {
        return outcome;
      }
      if ((await now.ask(question(outcome, now.t))) !== END) {
        this.kept.add(id);
        this.deps.log(`the part "${id}" of Drey Service goes on: the owner kept it`);
        return false;
      }
    }
  }

  /** Looks again, for a start or an answer may have taken long. Whether the part is gone, or what the owner is to be asked about. */
  private async tryEnd(id: string, agreed: boolean): Promise<boolean | LeftOn> {
    const service = await this.deps.home.live();
    const parts = service === null ? [] : await this.leftOnIn(service);
    const part = parts?.find((one) => one.id === id);
    if (parts === null || this.deps.closed()) {
      return false;
    }
    if (part === undefined) {
      return true;
    }
    if (part.used) {
      this.deps.log(`the part "${id}" of Drey Service goes on: another Drey is connected`);
      return false;
    }
    const asks = part.sessions !== 0 || part.holds || part.whose.kind === 'unknown';
    return asks && !agreed ? part : this.letGo(part);
  }

  private async letGo({ service, id }: LeftOn): Promise<boolean> {
    const alone = (service.parts ?? []).length === 1;
    const reply = await callService(service, alone ? '/shutdown' : `/parts/${id}/end`, {}, HANDOVER_CALL_MS);
    const over = reply.ok && (!alone || (await this.deps.home.gone(service)));
    const why = reply.ok ? 'it takes its time' : reply.status === 404 ? 'an older service ends its parts only together' : reply.error;
    this.deps.log(over ? `the part "${id}" of Drey Service has ended: its plugin is switched off or removed` : `the part "${id}" of Drey Service has not ended: ${why}`, over ? 'info' : 'warn');
    return over;
  }

  /** Null when the service does not say. */
  private async leftOnIn(service: ServiceLock): Promise<readonly LeftOn[] | null> {
    const strange = (service.parts ?? []).filter((id) => !this.deps.has(id));
    if (strange.length === 0) {
      return [];
    }
    const counted = this.deps.counted(); // before the question: a Drey too many keeps the part, one too few would end it
    const status = await readService<StatusReply>(service, '/status', LOOK_MS);
    if (status === null) {
      return null;
    }
    const used = (status.dreyClients ?? 0) > (counted ? 1 : 0);
    const found = strange.flatMap((id) => {
      const whose = this.whoseIs(id, status);
      return whose === null ? [] : [{ service, id, whose, used, holds: holdsOf(id, status) }];
    });
    return Promise.all(found.map(async (one) => ({ ...one, sessions: await sessionsOf(service, one.id) })));
  }

  /** Null for a part that is none of this Drey's business. */
  private whoseIs(id: string, { parts }: StatusReply): Whose | null {
    if (parts === undefined) {
      return this.now?.pluginsUp() === true ? { kind: 'unknown' } : null;
    }
    const entry = parts.find((part) => part.id === id)?.entry ?? null;
    const plugin = entry === null ? null : (this.now?.pluginOf(entry) ?? null);
    return plugin === null || plugin.kind === 'on' || plugin.kind === 'foreign' ? null : plugin;
  }
}

/** Whether the part has a reason to stay; an older service says it for all its parts together. */
function holdsOf(id: string, { parts, sleep }: StatusReply): boolean {
  return parts === undefined ? sleep?.sleep !== true : (parts.find((part) => part.id === id)?.holds ?? null) !== null;
}

async function sessionsOf(service: ServiceLock, id: string): Promise<number | null> {
  const endpoint = service.partSessions?.[id];
  if (endpoint === undefined) {
    return 0;
  }
  const { runs } = (await readService<{ readonly runs?: unknown }>(endpoint, '/status?view=window', LOOK_MS)) ?? {};
  return Array.isArray(runs) ? runs.filter((run: { readonly state?: unknown } | null) => LIVE.includes(run?.state)).length : null;
}

function question({ id, whose, sessions }: LeftOn, t: PluginsNow['t']): AskOptions {
  const name = whose.kind === 'off' ? whose.name : id;
  const about = { off: 'service_off.off', removed: 'service_off.removed', unknown: 'service_off.unknown' } as const;
  return {
    kind: 'question',
    message: sessions !== null && sessions > 0 ? t('service_quit.message', { count: sessions }) : t('service_off.stays', { name }),
    detail: t(about[whose.kind], { name }),
    buttons: [t('service_off.end'), t('service_quit.cancel')],
    cancel: CANCEL,
  };
}
