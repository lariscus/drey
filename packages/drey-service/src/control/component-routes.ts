import { COMPONENT_ACTIONS, type ComponentAction, type ComponentReply } from '../../../../shared/plugin-api/service-part';
import type { RouteContext, RouteGroup } from './route-context';

/** Takes an action to the part that has the component; null when none has it. */
export type ComponentControl = (component: string, action: ComponentAction) => Promise<ComponentReply | null>;

/**
 * `POST /components/<name>/<start|stop|restart>` (req-164, req-165): an action on a component of a part. The part does
 * it or refuses with the reason (409); a component or an action nobody has is a 404.
 */
export class ComponentRoutes implements RouteGroup {
  constructor(private readonly control: ComponentControl) {}

  async handle(ctx: RouteContext): Promise<boolean> {
    if (ctx.method !== 'POST' || ctx.parts[0] !== 'components' || ctx.parts.length !== 3) {
      return false;
    }
    const action = ctx.parts[2] as ComponentAction;
    const reply = COMPONENT_ACTIONS.includes(action) ? await this.control(ctx.parts[1]!, action) : null;
    if (reply === null) {
      ctx.respond(404, { ok: false, error: 'not found' });
      return true;
    }
    ctx.respond(reply.ok ? 200 : 409, reply);
    return true;
  }
}
