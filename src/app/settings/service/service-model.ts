import type { MessageKey, MessageParams } from '../../../../shared/i18n';
import type { McpStatus } from '../../../../shared/ipc-api';
import {
  SERVICE_LOG_LEVELS,
  type ServiceAction,
  type StatusAction,
  type ServiceComponentStatus,
  type ServiceLogLevel,
  type ServiceStatusReply,
} from '../../../../shared/service-settings';

/**
 * The pure half of Settings → Background service (req-165, board 8c): what
 * the service's status says on the page. No DOM, no Angular -- the page and
 * its specs share it. Every word is a catalog key with its params, so the
 * page reads it through the `t` pipe (ADR-0091).
 */

/** A value as the board writes it: `running · 2 live`. */
export interface StateWords {
  readonly key: MessageKey;
  readonly params?: MessageParams;
}

/** The page's own words, or those of a part as they are. */
export type RowText = StateWords | string;

/** Which control carries a component's buttons: the service's own API, or the setting of Drey's MCP server. */
export type ServiceControlRoute = 'service' | 'mcp';

export interface ComponentRow {
  readonly id: string;
  readonly name: RowText;
  /** What it is; for a failed one why it failed, in the service's own words. */
  readonly description: string | null;
  readonly state: RowText;
  /** The buttons right of the state, in the board's order (Restart, Stop, or Start). */
  readonly actions: readonly ServiceAction[];
  readonly route: ServiceControlRoute;
}

/** The status item's line (`Running since 08:12 · 4 components · 2 runs live`), or `null` when the service is not running. */
export interface StatusLine {
  readonly since: Date;
  readonly components: number;
  readonly runs: number;
}

export function statusLineOf(status: ServiceStatusReply): StatusLine | null {
  const since = status.startedAt === null ? null : new Date(status.startedAt);
  return status.running && since !== null && !Number.isNaN(since.getTime())
    ? { since, components: status.components.length, runs: status.liveRuns }
    : null;
}

/** The status item's buttons: a running service restarts or stops, a stopped one starts when there is something to start it for. */
export function statusActionsOf(status: ServiceStatusReply): readonly StatusAction[] {
  return status.running ? ['open', 'restart', 'stop'] : status.hasParts ? ['start'] : [];
}

/** What stands in the status item while the service does not run. */
export const stoppedKeyOf = (status: ServiceStatusReply): MessageKey => (status.hasParts ? 'settings.service.status.stopped' : 'settings.service.status.nothing');

const words = (key: MessageKey, params?: MessageParams): StateWords => (params === undefined ? { key } : { key, params });
const OFF = words('settings.service.state.off');
const STATE = {
  starting: words('settings.service.state.starting'),
  running: words('settings.service.state.running'),
  external: words('settings.service.state.running'),
  sleeping: words('settings.service.state.sleeping'),
  stopped: words('settings.service.state.stopped'),
  failed: words('settings.service.state.failed'),
} as const satisfies Record<ServiceComponentStatus['state'], StateWords>;

/** The row of a component: its part's words and buttons. One that nobody describes, a part that did not start for one, goes by its name. */
function componentRow({ name, state, detail, row }: ServiceComponentStatus): ComponentRow {
  return {
    id: name,
    name: row?.label ?? name,
    description: state === 'failed' && detail !== null ? detail : (row?.about ?? null),
    state: row?.state ?? STATE[state],
    actions: row?.actions ?? [],
    route: 'service',
  };
}

/** Drey's own MCP server for other programs: running while the HTTP endpoint listens. */
function mcpRow(mcp: McpStatus | null): ComponentRow {
  const base = { id: 'mcp', name: words('settings.service.mcp.name'), description: null, route: 'mcp' } as const;
  return mcp !== null && mcp.enabled && mcp.httpListening && mcp.httpPort !== null
    ? { ...base, state: words('settings.service.state.running_address', { address: `127.0.0.1:${mcp.httpPort}` }), actions: ['restart', 'stop'] }
    : { ...base, state: OFF, actions: mcp === null ? [] : ['start'] };
}

/**
 * The Components group: what the running service has, in the order of its parts, and Drey's MCP server. A part may have
 * an MCP server of its own, for its own use: it gives that no row, and Drey's stands in its place.
 */
export function componentRowsOf(status: ServiceStatusReply, mcp: McpStatus | null): readonly ComponentRow[] {
  const own = mcpRow(mcp);
  const place = status.components.findIndex(({ name, row }) => name === own.id && row === null);
  const rows = status.components.flatMap((component, index) => (index === place ? [own] : component.row === null ? [] : [componentRow(component)]));
  return place === -1 ? [...rows, own] : rows;
}

export const SERVICE_ACTION_KEYS: Readonly<Record<StatusAction, MessageKey>> = {
  open: 'settings.service.action.open',
  restart: 'settings.service.action.restart',
  stop: 'settings.service.action.stop',
  start: 'settings.service.action.start',
};

export const LOG_LEVEL_KEYS: Readonly<Record<ServiceLogLevel, MessageKey>> = {
  quiet: 'settings.service.logs.level.quiet',
  normal: 'settings.service.logs.level.normal',
  detailed: 'settings.service.logs.level.detailed',
};

export const LOG_LEVEL_CHOICES = SERVICE_LOG_LEVELS;
