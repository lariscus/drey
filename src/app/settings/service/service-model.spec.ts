import type { McpStatus } from '../../../../shared/ipc-api';
import { SERVICE_STOPPED, type ServiceComponentState, type ServiceComponentStatus, type ServiceStatusReply } from '../../../../shared/service-settings';
import { componentRowsOf, statusActionsOf, statusLineOf, stoppedKeyOf } from './service-model';

const part = (name: string, state: ServiceComponentState, more: Partial<ServiceComponentStatus> = {}): ServiceComponentStatus => ({ name, state, detail: null, ...more });
const PARTS = [
  part('index', 'running', { row: { label: 'Index', about: 'Always on.', actions: [] } }),
  part('sync', 'running', { row: { label: 'Folder sync', state: 'running · 2 folders', actions: ['restart', 'stop'] } }),
  part('mcp', 'running', { row: null }),
  part('mail', 'stopped', { row: { label: 'Mail', actions: ['start'] } }),
];

const running = (patch: Partial<ServiceStatusReply> = {}): ServiceStatusReply => ({
  running: true,
  hasParts: true,
  home: 'C:\\Users\\x\\.drey-engine',
  logFolder: 'C:\\Users\\x\\.drey-engine\\logs',
  startedAt: '2026-11-08T08:12:00',
  liveRuns: 2,
  deferred: null,
  unconnected: null,
  stays: null,
  components: PARTS,
  ...patch,
});

const mcp = (patch: Partial<McpStatus> = {}): McpStatus => ({
  enabled: true,
  httpListening: true,
  httpPort: 4319,
  stdioBridgePath: '',
  canStoreKey: true,
  ...patch,
});

describe('the status item (board 8c)', () => {
  it('names the start time, the four components and the live runs of a running service', () => {
    const line = statusLineOf(running());
    expect(line).not.toBeNull();
    expect(line?.since.getHours()).toBe(8);
    expect(line?.components).toBe(4);
    expect(line?.runs).toBe(2);
  });

  it('has no line while the service is not running, or the start time is unreadable', () => {
    expect(statusLineOf(SERVICE_STOPPED)).toBeNull();
    expect(statusLineOf(running({ startedAt: 'yesterday-ish' }))).toBeNull();
    expect(statusLineOf(running({ startedAt: null }))).toBeNull();
  });

  it('offers Restart and Stop to a running service, Start to a stopped one, nothing where nothing needs it', () => {
    expect(statusActionsOf(running())).toEqual(['open', 'restart', 'stop']);
    expect(statusActionsOf({ ...SERVICE_STOPPED, hasParts: true })).toEqual(['start']);
    expect(statusActionsOf(SERVICE_STOPPED)).toEqual([]);
    expect(stoppedKeyOf({ ...SERVICE_STOPPED, hasParts: true })).toBe('settings.service.status.stopped');
    expect(stoppedKeyOf(SERVICE_STOPPED)).toBe('settings.service.status.nothing');
  });
});

describe('the Components group (board 8c)', () => {
  const row = (rows: ReturnType<typeof componentRowsOf>, id: string) => rows.find((r) => r.id === id)!;

  it("lists the components in the order of their parts, Drey's MCP server where a part has one without a row", () => {
    expect(componentRowsOf(running(), mcp()).map((r) => r.id)).toEqual(['index', 'sync', 'mcp', 'mail']);
    const others = PARTS.filter(({ name }) => name !== 'mcp');
    expect(componentRowsOf(running({ components: others }), mcp()).map((r) => r.id)).toEqual(['index', 'sync', 'mail', 'mcp']);
  });

  it("draws a component in its part's words, its state in the page's where the part has none", () => {
    const rows = componentRowsOf(running(), mcp());
    expect(row(rows, 'index')).toEqual({ id: 'index', name: 'Index', description: 'Always on.', state: { key: 'settings.service.state.running' }, actions: [], route: 'service' });
    expect(row(rows, 'sync')).toMatchObject({ name: 'Folder sync', description: null, state: 'running · 2 folders', actions: ['restart', 'stop'] });
    expect(row(rows, 'mail')).toMatchObject({ state: { key: 'settings.service.state.stopped' }, actions: ['start'] });
  });

  it('a failed one says why instead of what it is', () => {
    const failed = running({ components: [part('mail', 'failed', { detail: 'port in use', row: { label: 'Mail', about: 'Two accounts.', actions: ['restart'] } })] });
    expect(row(componentRowsOf(failed, null), 'mail')).toMatchObject({ state: { key: 'settings.service.state.failed' }, description: 'port in use', actions: ['restart'] });
  });

  it('reads the MCP server from Drey: the address while its endpoint listens, off otherwise', () => {
    expect(row(componentRowsOf(running(), mcp()), 'mcp')).toMatchObject({
      state: { key: 'settings.service.state.running_address', params: { address: '127.0.0.1:4319' } },
      actions: ['restart', 'stop'],
      route: 'mcp',
    });
    expect(row(componentRowsOf(running(), mcp({ httpListening: false })), 'mcp')).toMatchObject({
      state: { key: 'settings.service.state.off' },
      actions: ['start'],
    });
    expect(row(componentRowsOf(running(), null), 'mcp').actions).toEqual([]);
  });

  it("with no service running only Drey's own MCP server is there", () => {
    const rows = componentRowsOf(SERVICE_STOPPED, mcp());
    expect(rows.map((r) => r.id)).toEqual(['mcp']);
    expect(row(rows, 'mcp').actions).toEqual(['restart', 'stop']);
  });

  it('one that no part describes goes by its name without buttons, a part that did not start with its reason', () => {
    const rows = componentRowsOf(running({ components: [part('clock', 'running'), part('notes', 'failed', { detail: 'its file is damaged' })] }), null);
    expect(rows.map((r) => r.id)).toEqual(['clock', 'notes', 'mcp']);
    expect(row(rows, 'clock')).toMatchObject({ name: 'clock', actions: [] });
    expect(row(rows, 'notes')).toMatchObject({ state: { key: 'settings.service.state.failed' }, description: 'its file is damaged', actions: [] });
  });
});
