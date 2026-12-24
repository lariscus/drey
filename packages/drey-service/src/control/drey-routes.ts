import type { EventChannel, RouteContext, RouteGroup } from './route-context';

/** The stream a Drey keeps open while it uses the service. */
export const DREY_ROUTE = '/drey';

/** Drey's side gives a connection up after five minutes without a byte. */
const PING_MS = 25_000;

/**
 * `GET /drey`: held open by each Drey that is connected, so the shell knows how many there are whatever the parts
 * serve. Only a ping is sent; the connection ends with either side.
 */
export class DreyRoutes implements RouteGroup {
  private readonly open = new Set<EventChannel>();
  private pinging: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly came: () => void = () => undefined,
    private readonly pingMs = PING_MS,
  ) {}

  get count(): number {
    return this.open.size;
  }

  async handle(ctx: RouteContext): Promise<boolean> {
    if (ctx.method !== 'GET' || ctx.pathname !== DREY_ROUTE) {
      return false;
    }
    const channel = ctx.stream();
    this.open.add(channel);
    this.came();
    channel.onClose(() => this.closed(channel));
    channel.write(': here\n\n');
    this.pinging ??= setInterval(() => this.open.forEach((one) => one.write(': ping\n\n')), this.pingMs).unref();
    return true;
  }

  private closed(channel: EventChannel): void {
    this.open.delete(channel);
    if (this.open.size === 0 && this.pinging !== null) {
      clearInterval(this.pinging);
      this.pinging = null;
    }
  }

  closeAll(): void {
    [...this.open].forEach((channel) => channel.end());
  }
}
