import type { ServiceReply } from '../../../../shared/plugin-api/service-part';
import type { ServicePartView } from '../../../../shared/plugin-api/service-view';
import type { RouteContext, RouteGroup } from './route-context';

/** What the parts show of themselves, and who takes a choice to one of them. */
export interface PartDesk {
  views(): Promise<Readonly<Record<string, ServicePartView>>>;
  /** Null for a part that is not there. */
  choose(id: string, entry: string, confirmed: boolean): Promise<ServiceReply | null>;
  /** Null for a part that is not there. */
  end(id: string): Promise<ServiceReply | null>;
}

/**
 * `GET /view`: `{ parts }`, what each part shows of itself in the window, the icon's menu and the settings.
 * `POST /parts/<id>/choose` with `{ entry, confirmed }`: the owner chose an entry of the part's menu; it is done or
 * refused (409), so is one that asks (`ServiceMenuEntry.confirm`) without `confirmed: true`.
 * `POST /parts/<id>/end`: the part ends its work and leaves, the service goes on without it. Who asks has made sure that
 * nobody needs it.
 */
export class PartRoutes implements RouteGroup {
  constructor(private readonly desk: PartDesk) {}

  async handle(ctx: RouteContext): Promise<boolean> {
    if (ctx.method === 'GET' && ctx.pathname === '/view') {
      ctx.respond(200, { ok: true, parts: await this.desk.views() });
      return true;
    }
    if (ctx.method !== 'POST' || ctx.parts[0] !== 'parts' || !['choose', 'end'].includes(ctx.parts[2] ?? '') || ctx.parts.length !== 3) {
      return false;
    }
    const id = ctx.parts[1]!;
    const reply = ctx.parts[2] === 'end' ? await this.desk.end(id) : await this.choose(id, await ctx.body());
    if (reply === null) {
      ctx.respond(404, { ok: false, error: 'not found' });
      return true;
    }
    ctx.respond(reply.ok ? 200 : 409, reply);
    return true;
  }

  private async choose(id: string, body: unknown): Promise<ServiceReply | null> {
    const { entry, confirmed } = body as { readonly entry?: unknown; readonly confirmed?: unknown };
    return typeof entry === 'string' ? this.desk.choose(id, entry, confirmed === true) : null;
  }
}
