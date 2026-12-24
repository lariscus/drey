import type { RouteContext, RouteGroup } from './route-context';

export interface SettingsTarget {
  /** Stores a wished change of the preferences and applies all of them now; answers the mode, whether start with Windows is on, and why it is not as wished. */
  change(raw: unknown): Promise<{ readonly mode: string; readonly autostart: boolean; readonly error?: string }>;
}

/**
 * `POST /settings`, the owner's preferences for the service, any of `ServicePrefs`: from Settings, `--autostart` and
 * the tray's *Start with Windows*. The running service is the only writer of its settings file.
 */
export class SettingsRoutes implements RouteGroup {
  constructor(private readonly target: SettingsTarget) {}

  async handle(ctx: RouteContext): Promise<boolean> {
    if (ctx.method !== 'POST' || ctx.pathname !== '/settings') {
      return false;
    }
    ctx.respond(200, { ok: true, ...(await this.target.change(await ctx.body().catch(() => ({})))) });
    return true;
  }
}
