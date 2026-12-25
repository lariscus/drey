import type { RouteContext, RouteGroup } from './route-context';
import type { ShutdownReply } from '../service-status';
import { parseHandoverReason, type HandoverReason } from '../../../../shared/plugin-api/service-part';

/** What the lifecycle routes ask of the host. */
export interface ServiceLifecycle {
  /** Leaves; `handover` keeps the live runs for a successor (refused while a run gates). */
  shutdown(request: { readonly handover: boolean; readonly reason?: HandoverReason | null }): Promise<ShutdownReply>;
  /** Hands the live runs over to a fresh service of the same build and leaves (refused while a run gates). */
  restart(): Promise<ShutdownReply>;
  /** An update of Drey is about to be installed: the service goes on without a Drey until one comes back. `installer`: its process, when it is the one that says so. */
  updateComes(installer: number | null): void;
  log(message: string): void;
}

/**
 * `POST /shutdown` (the owner's quit: live runs stopped first; `{handover:
 * true}` from a newer build) and `POST /restart` (req-165: the atomic
 * restart: the parts hand their sessions over, the service starts its
 * successor and leaves; 409 while a part refuses). `POST /update`: a service that runs from its own folder stays while
 * Drey is replaced.
 */
export class LifecycleRoutes implements RouteGroup {
  constructor(private readonly host: ServiceLifecycle) {}

  async handle(ctx: RouteContext): Promise<boolean> {
    if (ctx.method !== 'POST') {
      return false;
    }
    if (ctx.pathname === '/shutdown') {
      await this.shutdown(ctx);
      return true;
    }
    if (ctx.pathname === '/restart') {
      this.host.log('restart requested');
      const reply = await this.host.restart();
      ctx.respond(reply.ok ? 200 : 409, reply);
      return true;
    }
    if (ctx.pathname === '/update') {
      const { installer } = (await ctx.body().catch(() => ({}))) as { installer?: unknown };
      this.host.updateComes(typeof installer === 'number' && Number.isInteger(installer) && installer > 0 ? installer : null);
      ctx.respond(200, { ok: true });
      return true;
    }
    return false;
  }

  private async shutdown(ctx: RouteContext): Promise<void> {
    const body = (await ctx.body().catch(() => ({}))) as { handover?: unknown; reason?: unknown };
    const handover = body.handover === true;
    const reason = parseHandoverReason(body.reason);
    this.host.log(handover ? `the handover is asked for (${reason ?? 'no reason given'})` : 'shutdown requested');
    if (handover) {
      const reply = await this.host.shutdown({ handover: true, reason });
      ctx.respond(reply.ok ? 200 : 409, reply);
      return;
    }
    ctx.respond(200, { ok: true });
    void this.host.shutdown({ handover: false });
  }
}
