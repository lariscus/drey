import type { ServiceComponentStatus, ServiceControlRequest, ServiceStatusReply } from '../../shared/service-settings';
import { SERVICE_COMPONENT_STATES, SERVICE_STOPPED } from '../../shared/service-settings';
import type { ServicePartView } from '../../shared/plugin-api';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import { setTimeout as pause } from 'node:timers/promises';
import { COMPONENT_CALL_MS, HANDOVER_CALL_MS, callService, readService } from './service-calls';
import { NO_WORK, type PartWork } from './part-words';
import type { ServiceHome } from './service-home';
import { messageOf, type Reply } from './service-types';

const NOT_RUNNING: Reply = { ok: false, error: 'the service is not running' };
/** How long the successor of a restart may take. */
const RESTART_MS = 120_000;
/** Above what a part has to say what it shows (`PART_LIMITS_MS.view`). */
const VIEW_MS = 7_000;

/** The components in the order their parts draw them, each with the row its part wants. */
function componentsOf(service: ServiceLock, views: Readonly<Record<string, ServicePartView>>): readonly ServiceComponentStatus[] {
  const rows = new Map(Object.values(views).flatMap((view) => Object.entries(view.rows)));
  const names = [...[...rows.keys()].filter((name) => Object.hasOwn(service.components, name)), ...Object.keys(service.components).filter((name) => !rows.has(name))];
  return names.map((name) => {
    const { state, detail } = service.components[name]!;
    const view = rows.get(name);
    return {
      name,
      state: SERVICE_COMPONENT_STATES.includes(state) ? state : 'stopped',
      detail: detail ?? null,
      ...(view === undefined ? {} : { row: view.settings === null ? null : { ...view.settings, label: view.label } }),
    };
  });
}

export interface ServiceControlDeps {
  readonly home: ServiceHome;
  /** The work of the parts that ends with the service. */
  readonly work: () => Promise<PartWork>;
  /** What keeps the service running, in the parts' words; null when none says it. */
  readonly stays: () => string | null;
  readonly hasParts: () => boolean;
  /** Why a part is not connected; null when all are, or nobody asked for it. */
  readonly unconnected: () => string | null;
  /** Starts or uses the service and connects the parts; `nothing` when none of them needs it yet. */
  readonly start: () => Promise<'ready' | 'nothing'>;
  /** What the owner reads then. */
  readonly nothing: () => string;
  /** The owner stops the service: nothing brings it back before the next start. */
  readonly stopping: () => void;
}

/** Drey's side of the service's loopback control port (ADR-0092): its state for the settings page, and the owner's actions. */
export class ServiceControl {
  constructor(private readonly deps: ServiceControlDeps) {}

  async status(): Promise<ServiceStatusReply> {
    const { home, hasParts, stays, unconnected, work } = this.deps;
    const base = { ...SERVICE_STOPPED, home: home.folder, logFolder: home.logFolder, hasParts: hasParts(), unconnected: unconnected(), stays: stays() };
    const service = await home.live();
    if (service === null) {
      return base;
    }
    const [{ count }, shown] = await Promise.all([work().catch(() => NO_WORK), readService<{ readonly parts?: Readonly<Record<string, ServicePartView>> }>(service, '/view', VIEW_MS)]);
    return { ...base, running: true, startedAt: service.startedAt, liveRuns: count, deferred: home.deferred, components: componentsOf(service, shown?.parts ?? {}) };
  }

  async control(request: ServiceControlRequest): Promise<Reply> {
    try {
      if (request.target === 'service') {
        return await this.service(request.action);
      }
      const service = await this.deps.home.live();
      if (service === null) {
        return NOT_RUNNING;
      }
      return await this.ask(service, request.target === 'window' ? '/window/open' : `/components/${request.name}/${request.action}`, COMPONENT_CALL_MS);
    } catch (error) {
      return { ok: false, error: messageOf(error) };
    }
  }

  private async service(action: 'restart' | 'stop' | 'start'): Promise<Reply> {
    if (action === 'stop') {
      this.deps.stopping();
      return this.stop();
    }
    if (action === 'restart') {
      const restarted = await this.restart();
      if (!restarted.ok) {
        return restarted;
      }
    }
    const came = await this.deps.start();
    return came === 'nothing' && action === 'start' ? { ok: false, error: this.deps.nothing() } : { ok: true };
  }

  /** The service ends its work and leaves. */
  private async stop(): Promise<Reply> {
    const service = await this.deps.home.live();
    if (service === null) {
      return { ok: true };
    }
    await callService(service, '/shutdown');
    return (await this.deps.home.gone(service)) ? { ok: true } : { ok: false, error: 'the service did not stop in time' };
  }

  /** The service's own restart (req-165): it hands over, starts its successor and leaves; or it says why it cannot. */
  private async restart(): Promise<Reply> {
    const service = await this.deps.home.live();
    if (service === null) {
      return NOT_RUNNING;
    }
    const reply = await this.ask(service, '/restart', HANDOVER_CALL_MS);
    if (!reply.ok) {
      return reply;
    }
    const deadline = Date.now() + RESTART_MS;
    while (Date.now() < deadline) {
      const next = await this.deps.home.live(500);
      if (next !== null && next.pid !== service.pid) {
        return { ok: true };
      }
      await pause(200);
    }
    return { ok: false, error: 'the restarted service did not come up in time' };
  }

  private async ask(service: ServiceLock, route: string, limitMs: number): Promise<Reply> {
    const reply = await callService(service, route, {}, limitMs);
    return reply.ok ? { ok: true } : { ok: false, error: reply.error };
  }
}
