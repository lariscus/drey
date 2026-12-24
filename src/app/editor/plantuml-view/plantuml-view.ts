// i18n: catalog
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import type { PlantUmlJob, PlantUmlOutcome } from '@markdown-surface/live-preview';
import { svgToDataUrl } from '@markdown-surface/live-preview/mermaid-widget';
import { I18nPipe } from '../../i18n';
import { Icon } from '../../icons/icon';
import { ImageLightboxService } from '../../image-viewer';
import { PlantUmlService } from '../../services/plantuml.service';

/** What the view shows: rendering, the diagram, or the source (with why). */
type Shown =
  | { readonly state: 'rendering' }
  | { readonly state: 'diagram'; readonly src: string }
  | { readonly state: 'source'; readonly note: 'needs' | 'failed' | null; readonly message: string };

/**
 * The diagram of a `.puml` / `.plantuml` tab in View mode (req-654c): the
 * main process renders the source with the installed `plantuml.jar`; the
 * SVG is shown as an image. Without a renderer, or on a failure, the source
 * shows with one quiet line. A render still running when the source changes
 * or the tab closes is cancelled; the stop button cancels it by hand.
 * `compact` (the diagram card's Before / After) drops the stop and lens
 * buttons and the quiet line — the card shows two sides, the line would repeat.
 */
@Component({
  selector: 'app-plantuml-view',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [I18nPipe, Icon],
  templateUrl: './plantuml-view.html',
  styleUrl: './plantuml-view.css',
})
export class PlantUmlView {
  readonly source = input.required<string>();
  readonly compact = input(false);

  private readonly plantUml = inject(PlantUmlService);
  private readonly lightbox = inject(ImageLightboxService);
  protected readonly shown = signal<Shown>({ state: 'rendering' });
  private job: PlantUmlJob | null = null;

  constructor() {
    effect(() => {
      const source = this.source();
      untracked(() => this.start(source));
    });
    inject(DestroyRef).onDestroy(() => this.cancelRunning());
  }

  /** Resolves when the current render has been shown (specs). */
  idle(): Promise<void> {
    return this.job?.outcome.then(() => undefined) ?? Promise.resolve();
  }

  protected stop(): void {
    this.cancelRunning();
  }

  private cancelRunning(): void {
    if (this.shown().state === 'rendering') {
      this.job?.cancel();
    }
  }

  protected zoom(src: string): void {
    this.lightbox.open(src);
  }

  private start(source: string): void {
    this.cancelRunning();
    this.shown.set({ state: 'rendering' });
    const job = this.plantUml.render(source);
    this.job = job;
    void job.outcome.then((outcome) => {
      if (this.job === job) {
        this.shown.set(shownOf(outcome));
      }
    });
  }
}

function shownOf(outcome: PlantUmlOutcome): Shown {
  if ('svg' in outcome) {
    return { state: 'diagram', src: svgToDataUrl(outcome.svg) };
  }
  if ('error' in outcome) {
    return { state: 'source', note: 'failed', message: outcome.error };
  }
  return { state: 'source', note: 'unavailable' in outcome ? 'needs' : null, message: '' };
}
