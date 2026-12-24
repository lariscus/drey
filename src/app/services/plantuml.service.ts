import { Injectable, inject } from '@angular/core';
import type { PlantUmlJob, PlantUmlOutcome, PlantUmlSurface } from '@markdown-surface/live-preview';
import type { PlantUmlRender, PlantUmlStatus } from '../../../shared/ipc-api';
import { I18nService } from '../i18n';

let requestSeq = 0;

/** The widget's answer for one IPC answer. */
export function outcomeOf(render: PlantUmlRender): PlantUmlOutcome {
  switch (render.kind) {
    case 'svg':
      return { svg: render.svg };
    case 'unavailable':
      return { unavailable: true };
    case 'error':
      return { error: render.message };
    case 'cancelled':
      return { cancelled: true };
  }
}

/**
 * PlantUML in the renderer (req-654c): one render through the main process
 * (`renderPlantUml`), cancellable — the Live Preview fence, the `.puml`
 * view and the diagram card's *Before* / *After* all draw through it. The
 * main process finds Java and the jar and caches the SVG; this side only
 * mints request ids and translates the answer.
 */
@Injectable({ providedIn: 'root' })
export class PlantUmlService {
  private readonly i18n = inject(I18nService);

  /** One stable object, so the Live Preview widgets compare equal across rebuilds. */
  readonly surface: PlantUmlSurface = {
    render: (source) => this.render(source),
    messages: {
      rendering: this.i18n.t('plantuml.rendering'),
      needsRenderer: this.i18n.t('plantuml.needs_renderer'),
      failed: (message) => this.i18n.t('plantuml.failed', { message }),
      stop: this.i18n.t('plantuml.stop'),
    },
  };

  private get api() {
    return typeof window !== 'undefined' ? window.dreyApi : undefined;
  }

  render(source: string): PlantUmlJob {
    const api = this.api;
    if (api === undefined || typeof api.renderPlantUml !== 'function') {
      return { outcome: Promise.resolve({ unavailable: true }), cancel: () => undefined };
    }
    const requestId = `puml-${++requestSeq}`;
    let settled = false;
    const outcome = api.renderPlantUml(requestId, source).then(
      (render) => outcomeOf(render),
      (error: unknown): PlantUmlOutcome => ({ error: error instanceof Error ? error.message : String(error) }),
    );
    void outcome.finally(() => (settled = true));
    return {
      outcome,
      cancel: () => {
        if (!settled) {
          void api.cancelPlantUml(requestId);
        }
      },
    };
  }

  status(): Promise<PlantUmlStatus> {
    return this.api?.plantUmlStatus() ?? Promise.resolve({ java: null, jar: null });
  }

  pick(which: 'jar' | 'java'): Promise<string | null> {
    return this.api?.pickPlantUmlFile(which) ?? Promise.resolve(null);
  }
}
