import { Injectable, inject } from '@angular/core';
import { LogService } from '../services/log.service';
import type { WidgetId } from './widget-registry';
import { WidgetRegistryService } from './widget-registry.service';

interface KeptBody {
  readonly el: HTMLElement;
  readonly contrib: object;
  readonly dispose: (() => void) | undefined;
  /** Where each scrolled part inside stood, written as it scrolls: a move out of the page resets them. */
  readonly scrolls: Map<Element, { readonly top: number; readonly left: number }>;
}

/**
 * The body of a plugin panel that can stand as a tab (req-853, SDK 1.151 `tabView`): mounted once and kept,
 * so the element moves between the dock and the tab instead of the plugin mounting it twice. A host (the
 * dock's frame or the tab) attaches it while it shows the panel and lets go on destroy; letting go only takes
 * the element out of the page. The plugin's cleanup runs when the panel is unregistered, or when it was
 * registered again in the meantime (a plugin switched off and on: the new contribution mounts afresh).
 * An element taken out of the page loses the scroll of everything inside it, so the keeper writes each part's
 * position down as it scrolls and puts it back after a move (the transcript stays where he read).
 */
@Injectable({ providedIn: 'root' })
export class PanelBodyKeeper {
  private readonly registry = inject(WidgetRegistryService);
  private readonly log = inject(LogService);
  private readonly bodies = new Map<WidgetId, KeptBody>();

  constructor() {
    this.registry.onUnregister((id) => this.release(id));
  }

  /** Puts panel `id`'s kept body into `host` (mounting it the first time); the returned function lets go. */
  attach(id: WidgetId, host: HTMLElement): () => void {
    const body = this.bodyFor(id);
    if (body === null) {
      return () => undefined;
    }
    host.append(body.el);
    restoreScrolls(body);
    requestAnimationFrame(() => restoreScrolls(body));
    return () => {
      if (body.el.parentElement === host) {
        body.el.remove();
      }
    };
  }

  /** Whether a body for `id` is kept now. */
  holds(id: WidgetId): boolean {
    return this.bodies.has(id);
  }

  private bodyFor(id: WidgetId): KeptBody | null {
    const contrib = this.registry.contribFor(id);
    if (contrib === undefined) {
      this.log.record('error', `plugin widget "${id}" is not registered`);
      return null;
    }
    const kept = this.bodies.get(id);
    if (kept !== undefined && kept.contrib === contrib) {
      return kept;
    }
    this.release(id);
    const el = document.createElement('div');
    el.className = 'panel-kept-body';
    // Created outside Angular, so the host's scoped styles do not reach it: it fills and scrolls as the host's own body did.
    el.style.height = '100%';
    el.style.overflow = 'auto';
    let dispose: (() => void) | undefined;
    try {
      dispose = contrib.mount(el) ?? undefined;
    } catch (error) {
      this.log.record('error', `plugin widget "${id}" mount failed: ${String(error)}`);
    }
    const body: KeptBody = { el, contrib, dispose, scrolls: new Map() };
    el.addEventListener(
      'scroll',
      (event) => {
        const target = event.target;
        if (target instanceof Element && target.isConnected) {
          body.scrolls.set(target, { top: target.scrollTop, left: target.scrollLeft });
        }
      },
      { capture: true, passive: true },
    );
    this.bodies.set(id, body);
    return body;
  }

  private release(id: WidgetId): void {
    const kept = this.bodies.get(id);
    if (kept === undefined) {
      return;
    }
    this.bodies.delete(id);
    kept.el.remove();
    try {
      kept.dispose?.();
    } catch (error) {
      this.log.record('error', `plugin widget "${id}" dispose failed: ${String(error)}`);
    }
  }
}

/** Puts every scrolled part of `body` back where it stood; a part no longer inside is forgotten. */
function restoreScrolls(body: KeptBody): void {
  for (const [part, at] of body.scrolls) {
    if (!body.el.contains(part)) {
      body.scrolls.delete(part);
      continue;
    }
    part.scrollTop = at.top;
    part.scrollLeft = at.left;
  }
}
