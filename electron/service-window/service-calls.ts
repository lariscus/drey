/**
 * Every call the service window makes (req-165/166), by name: the service's
 * control port and the sessions of its parts, each reached through the
 * endpoints of `service.lock` as it stands now. The window owns no state:
 * this class only asks.
 */
import type {
  ActionReply,
  ComponentAction,
  RunAction,
} from '../../shared/service-window/contract';
import type { ServicePartView } from '../../shared/plugin-api/service-view';
import { i18n } from '../../shared/i18n';
import type { JsonHttp } from './json-http';
import type { Endpoint, ServiceEndpoints } from './service-endpoints';
import { partRunsOf, type PartRun, type SessionName } from './snapshot-map';

const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const NO_SERVICE = (): ActionReply => ({ ok: false, error: i18n.t('service_tray.error.not_running') });
const NO_SESSIONS = (): ActionReply => ({ ok: false, error: i18n.t('service_tray.error.no_sessions') });

/** Above what the service gives a part for it (`PART_LIMITS_MS`: `view` and `choose`; `control`; `preferences`). */
const LIMITS_MS = { choose: 70_000, component: 130_000, settings: 30_000 } as const;

const RUN_ROUTES: Readonly<Record<RunAction, string>> = { send: '/send', interrupt: '/interrupt', resume: '/resume', stop: '/stop' };

export class ServiceCalls {
  constructor(
    private readonly endpoints: ServiceEndpoints,
    private readonly http: JsonHttp,
  ) {}

  private async control(): Promise<Endpoint | null> {
    return (await this.endpoints.read())?.control ?? null;
  }

  private async sessions({ part }: SessionName): Promise<Endpoint | null> {
    return (await this.endpoints.read())?.sessions[part] ?? null;
  }

  /** A service holds the home: `service.lock` names one (req-276 tells it from one that does not answer). */
  async locked(): Promise<boolean> {
    return (await this.endpoints.read()) !== null;
  }

  async status(): Promise<Record<string, unknown> | null> {
    const ep = await this.control();
    return ep === null ? null : this.http.get<Record<string, unknown>>(ep, '/status');
  }

  /** What each part shows of itself, by its id; null when the service does not answer. */
  async views(): Promise<Readonly<Record<string, ServicePartView>> | null> {
    const ep = await this.control();
    return ep === null ? null : ((await this.http.get<{ parts?: Readonly<Record<string, ServicePartView>> }>(ep, '/view'))?.parts ?? null);
  }

  /** The owner chose an entry of a part's menu; `confirmed`: it asks, and he said yes. */
  async choose(part: string, entry: string, confirmed: boolean): Promise<ActionReply> {
    const ep = await this.control();
    return ep === null ? NO_SERVICE() : this.http.post(ep, `/parts/${encodeURIComponent(part)}/choose`, { entry, confirmed }, LIMITS_MS.choose);
  }

  async logTail(count = 500): Promise<string> {
    const ep = await this.control();
    return ep === null ? '' : ((await this.http.text(ep, `/log?tail=${count}`)) ?? '');
  }

  async component(id: string, action: ComponentAction): Promise<ActionReply> {
    const ep = await this.control();
    return ep === null ? NO_SERVICE() : this.http.post(ep, `/components/${id}/${action}`, {}, LIMITS_MS.component);
  }

  async shutdown(): Promise<ActionReply> {
    const ep = await this.control();
    return ep === null ? NO_SERVICE() : this.http.post(ep, '/shutdown');
  }

  async setAutostart(on: boolean): Promise<ActionReply> {
    const ep = await this.control();
    return ep === null ? NO_SERVICE() : this.http.post(ep, '/settings', { autostart: on }, LIMITS_MS.settings);
  }

  /** The records of every part's sessions; empty while none can run. */
  async runs(): Promise<readonly PartRun[]> {
    const parts = Object.entries((await this.endpoints.read())?.sessions ?? {});
    return (await Promise.all(parts.map(async ([part, ep]) => partRunsOf(part, await this.http.get(ep, '/status?view=window'))))).flat();
  }

  async stream(run: SessionName): Promise<string> {
    const ep = await this.sessions(run);
    return ep === null ? '' : ((await this.http.text(ep, `/stream/${encodeURIComponent(run.id)}`)) ?? '');
  }

  async instruction(run: SessionName): Promise<string | null> {
    const ep = await this.sessions(run);
    return ep === null ? null : textOf((await this.http.get<{ instruction?: unknown }>(ep, `/instruction/${encodeURIComponent(run.id)}`))?.instruction);
  }

  async attachCommand(run: SessionName): Promise<string | null> {
    const ep = await this.sessions(run);
    return ep === null ? null : textOf((await this.http.get<{ command?: unknown }>(ep, `/attach/${encodeURIComponent(run.id)}`))?.command);
  }

  /** The part's own routes: it writes down what the owner did. */
  async runAction(run: SessionName, action: RunAction, text?: string): Promise<ActionReply> {
    const ep = await this.sessions(run);
    if (ep === null) {
      return NO_SESSIONS();
    }
    const reply = await this.http.post(ep, RUN_ROUTES[action], { runId: run.id, ...(text === undefined ? {} : { text }), ...(action === 'stop' ? { reason: i18n.t('service_tray.stop_reason') } : {}) });
    return reply.ok ? { ok: true } : reply;
  }
}
