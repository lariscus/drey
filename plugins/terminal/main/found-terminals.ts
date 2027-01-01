import { KEPT_NOTHING, parseLayout, type KeptLayout } from '../shared/protocol';
import type { KeptTerminals, PlacedLayout } from './kept-terminals';
import { NO_WINDOW } from './leaving-page';
import type { FoundTerminals } from './service-host/wire';
import type { SessionRegistry } from './session-registry';

export interface FoundTerminalsDeps {
  readonly registry: Pick<SessionRegistry, 'add' | 'started'>;
  readonly kept: Pick<KeptTerminals, 'park' | 'printed'>;
}

/** The terminals of an earlier Drey wait for the first window, each in the place it had; one without a place gets its own tab. */
export function putBack({ sessions, states }: FoundTerminals, { registry, kept }: FoundTerminalsDeps): void {
  const waiting = new Map(sessions.map((session) => [session.sessionId, session]));
  for (const { sessionId, folder, pid, exitCode } of sessions) {
    if (exitCode === undefined) {
      registry.add(sessionId, NO_WINDOW, '', folder);
      registry.started(sessionId, pid);
    }
  }
  for (const { workspace, layout } of [...states.flatMap(placesIn), { workspace: null, layout: KEPT_NOTHING }]) {
    const named = JSON.stringify(layout);
    const here = [...waiting.keys()].filter((id) => layout === KEPT_NOTHING || named.includes(JSON.stringify(id)));
    kept.park(NO_WINDOW, workspace, layout, here);
    here.forEach((id) => waiting.delete(id));
  }
  sessions.forEach(({ sessionId, replay, exitCode }) => kept.printed(sessionId, replay, exitCode));
}

/** What an earlier Drey asked to keep; a place that cannot be read is left out, and its terminals get tabs of their own. */
function placesIn(state: unknown): readonly PlacedLayout[] {
  return (Array.isArray(state) ? state : []).flatMap((one: unknown): PlacedLayout[] => {
    const { workspace, layout } = (one ?? {}) as { readonly workspace?: unknown; readonly layout?: unknown };
    try {
      const read: KeptLayout = parseLayout(layout);
      return [{ workspace: typeof workspace === 'string' ? workspace : null, layout: read }];
    } catch {
      return [];
    }
  });
}
